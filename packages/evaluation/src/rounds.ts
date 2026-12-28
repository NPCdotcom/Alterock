import { readFileSync } from "node:fs";
import { z } from "zod";
import { similarityScore, tokenizeForSimilarity } from "@alterock/domain";
import { chanceOf } from "./compare.js";
import type { Product } from "./products.js";
import type { FindDocuments } from "./run.js";
import { MAX_SUGGESTED } from "./roles.js";
import { LABEL_LIMIT, type SearchSet } from "./search.js";
import { cosine, type Embed } from "./vectors.js";

/**
 * Rounds of operation: inquiries come, a person decides, and what was decided is
 * learned before the next round. See label-vector-loop.md.
 */

const RoundSetSchema = z.object({
  productId: z.string().min(1),
  questions: z.array(
    z.object({
      id: z.string().min(1),
      /**
       * A number is learned from in that round. The others only check: the topic
       * was learned, or not. A check is good once; then it is "used", and left out.
       */
      round: z.union([z.literal(2), z.literal(3), z.enum(["seen", "unseen", "used"])]),
      /** Chosen first, and often wrong. */
      labels: z.array(z.string().min(1)).min(1),
      title: z.string().min(1),
      body: z.string().min(1),
      right: z.array(z.string().min(1)).min(1),
    }),
  ),
});

export type Inquiry = {
  id: string;
  round: 1 | 2 | 3 | "seen" | "unseen";
  labels: string[];
  text: string;
  right: string[];
};

export type World = {
  product: Product;
  documents: Product["documents"];
  inquiries: Inquiry[];
};

export function loadWorlds(
  products: Product[],
  sets: SearchSet[],
  directory = new URL("../rounds/", import.meta.url),
): World[] {
  return products.map((product, index) => {
    const set = sets[index]!;
    const { questions } = RoundSetSchema.parse(
      JSON.parse(readFileSync(new URL(`${product.productId}.json`, directory), "utf8")),
    );
    const textOf = ({ title, body }: { title: string; body: string }) => `${title}\n${body}`;
    let spread = 0;
    return {
      product,
      documents: [...product.documents, ...set.documents].filter(
        ({ labels }) => labels.length > 0,
      ),
      inquiries: [
        // The missed ones start the learning; ordinary ones come in every round.
        ...set.questions.map((question) => ({
          id: question.id,
          round: (question.kind === "plain" || question.kind === "none"
            ? (spread++ % 3) + 1
            : 1) as 1 | 2 | 3,
          labels: question.labels,
          text: textOf(question),
          right: question.right,
        })),
        ...questions.flatMap((question) =>
          question.round === "used"
            ? []
            : [
                {
                  id: question.id,
                  round: question.round,
                  labels: question.labels,
                  text: textOf(question),
                  right: question.right,
                },
              ],
        ),
      ],
    };
  });
}

export type Closeness = {
  /** Called with every text before `of` is asked about it. */
  prepare(texts: string[]): Promise<void>;
  of(a: string, b: string): number;
  /** Used until the product has decisions of its own. */
  cutoff: number;
};

export function wordCloseness(): Closeness {
  const known = new Map<string, Set<string>>();
  const tokens = (text: string) => {
    let found = known.get(text);
    if (!found) known.set(text, (found = tokenizeForSimilarity(text)));
    return found;
  };
  return {
    prepare: async () => {},
    of: (a, b) => similarityScore(tokens(a), tokens(b)),
    cutoff: 0.28,
  };
}

export function vectorCloseness(embed: Embed): Closeness {
  const known = new Map<string, number[]>();
  return {
    prepare: async (texts) => {
      const missing = [...new Set(texts)].filter((text) => !known.has(text));
      const vectors = missing.length > 0 ? await embed(missing) : [];
      missing.forEach((text, index) => known.set(text, vectors[index]!));
    },
    of: (a, b) => cosine(known.get(a)!, known.get(b)!),
    cutoff: 0.35,
  };
}

/**
 * Knows the right documents, so that the learning can be tried without any AI.
 * Better than any real closeness: never a measure of one.
 */
export function idealCloseness(worlds: World[]): Closeness {
  const right = new Map(
    worlds.flatMap(({ inquiries }) =>
      inquiries.map(({ text, right: ids }) => [text, ids] as const),
    ),
  );
  const documents = worlds.flatMap((world) => world.documents);
  const byText = new Map<string, string | undefined>();
  // Label names may stand before the title.
  const idOf = (text: string) => {
    if (!byText.has(text)) {
      byText.set(
        text,
        documents.find(({ title, body }) => text.endsWith(`${title}\n${body}`))?.id,
      );
    }
    return byText.get(text);
  };
  return {
    prepare: async () => {},
    of: (a, b) => {
      const ids = right.get(a) ?? [];
      const other = right.get(b) ?? [idOf(b)];
      return ids.some((id) => other.includes(id)) ? 1 : 0;
    },
    cutoff: 0.5,
  };
}

export type Learning = {
  /** Other names of labels, documents linked to labels, and past answers. */
  labels: boolean;
  /** Label names in the text of a document. */
  closeness: boolean;
  /** Nobody is asked: whatever is closest is taken as right. */
  unasked?: boolean;
};

/** Asked once per decision; true turns the decision of the person around. */
export type Mistake = () => boolean;

const words = wordCloseness();

export class Rounds {
  readonly aliases = new Map<string, Set<string>>();
  /**
   * Documents that answered inquiries of a label without having it. The label
   * keeps its meaning, so this is not one more label of the document.
   */
  readonly links = new Map<string, Set<string>>();
  readonly accepted: Array<{ inquiry: Inquiry; document: string; suggested?: string }> = [];
  readonly declined: Array<{ inquiry: Inquiry; document: string }> = [];

  constructor(
    private readonly world: World,
    private readonly closeness: Closeness,
    private readonly learning: Learning,
    private readonly mistake: Mistake = () => false,
  ) {}

  private labelsOfDocument(id: string): string[] {
    return this.world.documents.find((one) => one.id === id)!.labels;
  }

  private textOfDocument({ id, title, body }: World["documents"][number]): string {
    if (!this.learning.closeness) return `${title}\n${body}`;
    const names = this.labelsOfDocument(id).flatMap((key) => [
      this.world.product.labels.find((label) => label.key === key)!.displayName,
      ...(this.aliases.get(key) ?? []),
    ]);
    return `${names.join("、")}: ${title}\n${body}`;
  }

  async prepare(): Promise<void> {
    await this.closeness.prepare([
      ...this.world.inquiries.map(({ text }) => text),
      ...this.world.documents.map((document) => this.textOfDocument(document)),
    ]);
  }

  /** Labels whose learned names are in the text. */
  private namedIn(inquiry: Inquiry): string[] {
    return [...this.aliases]
      .filter(([, names]) => [...names].some((name) => inquiry.text.includes(name)))
      .map(([key]) => key);
  }

  /** What the given labels hold, as today, and then a few found by what was learned. */
  find(inquiry: Inquiry, labels: string[], closeness: Closeness): string[] {
    const { held, learned } = this.search(inquiry, labels, closeness);
    return [...held, ...learned];
  }

  search(inquiry: Inquiry, labels: string[], closeness: Closeness) {
    const best = (sharedOf: (id: string) => number, limit: number) =>
      this.world.documents
        .map((document) => ({
          id: document.id,
          title: document.title,
          shared: sharedOf(document.id),
          score: closeness.of(
            inquiry.text,
            closeness === words
              ? `${document.title}\n${document.body}`
              : this.textOfDocument(document),
          ),
        }))
        .filter(({ shared }) => shared > 0)
        .sort(
          (a, b) =>
            b.shared - a.shared ||
            b.score - a.score ||
            a.title.localeCompare(b.title, "ja"),
        )
        .slice(0, limit)
        .map(({ id }) => id);
    const count = (keys: Iterable<string>, among: string[]) =>
      [...keys].filter((key) => among.includes(key)).length;
    const held = best((id) => count(this.labelsOfDocument(id), labels), LABEL_LIMIT);
    // Apart from the others, so that learning never pushes one of them out.
    const named = this.namedIn(inquiry).filter((key) => !labels.includes(key));
    const learned = best(
      (id) =>
        held.includes(id)
          ? 0
          : count(this.labelsOfDocument(id), named) +
            count(this.links.get(id) ?? [], [...labels, ...named]),
      MAX_LEARNED,
    );
    return { held, learned };
  }

  suggest(inquiry: Inquiry): Array<{ label: string; document: string }> {
    const near = [
      ...this.world.documents.map((document) => ({
        document: document.id,
        score: this.closeness.of(inquiry.text, this.textOfDocument(document)),
      })),
      ...(this.learning.labels
        ? this.accepted.map((past) => ({
            document: past.document,
            score: this.closeness.of(inquiry.text, past.inquiry.text),
          }))
        : []),
    ]
      .filter(({ score }) => score >= this.closeness.cutoff)
      .sort((a, b) => b.score - a.score);
    const suggested = new Map<string, string>();
    for (const { document } of near) {
      for (const label of this.labelsOfDocument(document)) {
        if (!inquiry.labels.includes(label) && !suggested.has(label)) suggested.set(label, document);
      }
    }
    return [...suggested]
      .slice(0, MAX_SUGGESTED)
      .map(([label, document]) => ({ label, document }));
  }

  private isRight(inquiry: Inquiry, label: string): boolean {
    return inquiry.right.some((id) => this.labelsOfDocument(id).includes(label));
  }

  /** One inquiry, looked at before anything is learned from it. */
  measure(inquiry: Inquiry) {
    const { labels } = inquiry;
    const isFound = (ids: string[]) => inquiry.right.some((id) => ids.includes(id));
    const alone = isFound(this.find(inquiry, labels, words));
    const ordered = isFound(this.find(inquiry, labels, this.closeness));
    // Asked only when what was found does not answer.
    const suggested = ordered ? [] : this.suggest(inquiry);
    const taken = suggested.filter(({ label }) => this.isRight(inquiry, label));
    return {
      /** Labels, and the order by words: works without any AI. */
      alone,
      helped:
        ordered ||
        (taken.length > 0 &&
          isFound(
            this.find(
              inquiry,
              [...labels, ...taken.map(({ label }) => label)],
              this.closeness,
            ),
          )),
      needless: suggested.length - taken.length,
      /** Documents to read beyond those of the given labels. */
      extra: this.search(inquiry, labels, this.closeness).learned.length,
    };
  }

  private handle(inquiry: Inquiry): void {
    const found = this.find(inquiry, inquiry.labels, this.closeness);
    if (this.learning.unasked) {
      const [closest] = this.suggest(inquiry);
      if (closest) {
        this.accepted.push({ inquiry, document: closest.document, suggested: closest.label });
      } else if (found[0]) {
        this.accepted.push({ inquiry, document: found[0] });
      }
      return;
    }
    const right = inquiry.right.find((id) => found.includes(id));
    if (right) {
      const document = this.mistake() ? found.find((id) => id !== right) : right;
      if (document) this.accepted.push({ inquiry, document });
      return;
    }
    for (const { label, document } of this.suggest(inquiry)) {
      const isRight = this.isRight(inquiry, label);
      if (isRight !== this.mistake()) {
        this.accepted.push({
          inquiry,
          suggested: label,
          document: isRight
            ? inquiry.right.find((id) => this.labelsOfDocument(id).includes(label))!
            : document,
        });
        return;
      }
      this.declined.push({ inquiry, document });
    }
  }

  private approve(isRight: boolean): boolean {
    return this.learning.unasked || isRight !== this.mistake();
  }

  /** Changes a person agrees to after the round. */
  private learn(): void {
    if (this.learning.labels) {
      this.learnNames();
      this.learnLinks();
    }
  }

  private learnNames(): void {
    const learned = this.world.inquiries.filter(
      ({ round, right }) => typeof round === "number" && right.length > 0,
    );
    for (const { key } of this.world.product.labels) {
      const has = ({ document }: { document: string }) =>
        this.labelsOfDocument(document).includes(key);
      const seen = new Map<string, number>();
      for (const past of this.accepted.filter(({ suggested }) => suggested === key)) {
        for (const term of termsOf(past.inquiry.text)) {
          seen.set(term, (seen.get(term) ?? 0) + 1);
        }
      }
      for (const [term, count] of seen) {
        if (count < REPEATED || this.aliases.get(key)?.has(term)) continue;
        // Also said about something else: it does not name this label.
        if (this.accepted.some((past) => !has(past) && past.inquiry.text.includes(term))) {
          continue;
        }
        const isRight = learned
          .filter(({ text }) => text.includes(term))
          .every((inquiry) => this.isRight(inquiry, key));
        if (!this.approve(isRight)) continue;
        this.aliases.set(key, (this.aliases.get(key) ?? new Set()).add(term));
      }
    }
  }

  private learnLinks(): void {
    const counts = new Map<string, { document: string; label: string; right: number; all: number }>();
    for (const { inquiry, document } of this.accepted) {
      for (const label of inquiry.labels) {
        if (this.labelsOfDocument(document).includes(label)) continue;
        if (this.links.get(document)?.has(label)) continue;
        const id = `${document} ${label}`;
        const count = counts.get(id) ?? { document, label, right: 0, all: 0 };
        count.all += 1;
        if (inquiry.right.includes(document)) count.right += 1;
        counts.set(id, count);
      }
    }
    for (const { document, label, right, all } of counts.values()) {
      if (all < REPEATED || !this.approve(right * 2 > all)) continue;
      this.links.set(document, (this.links.get(document) ?? new Set()).add(label));
    }
  }

  /** Labels that hold more than a search returns: a person should split them. */
  crowded(): string[] {
    return this.world.product.labels
      .map(({ key }) => key)
      .filter(
        (key) =>
          this.world.documents.filter(({ labels }) => labels.includes(key)).length >
          LABEL_LIMIT,
      );
  }

  async run(round: 1 | 2 | 3): Promise<void> {
    for (const inquiry of this.world.inquiries) {
      if (inquiry.round === round) this.handle(inquiry);
    }
    this.learn();
    await this.prepare();
  }
}

/** Seen once may be chance. */
const REPEATED = 2;
/** Few: each one is more for the AI to read. */
export const MAX_LEARNED = 5;

/** Kanji, katakana and Latin words; the rest is mostly grammar. */
export function termsOf(text: string): Set<string> {
  return new Set(
    text.match(/[\u30a0-\u30ff]{2,}|[\u3400-\u9fff]{2,}|[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? [],
  );
}

export type Measured = {
  questions: number;
  alone: number;
  helped: number;
  needless: number;
  extra: number;
  /** Ids of the questions answered by labels alone. */
  aloneIds: string[];
};

export function measureAll(rounds: Rounds[], worlds: World[], which: Inquiry["round"]): Measured {
  const seen = worlds.flatMap((world, index) =>
    world.inquiries
      .filter(({ round }) => round === which)
      .map((inquiry) => ({ inquiry, ...rounds[index]!.measure(inquiry) })),
  );
  const answered = seen.filter(({ inquiry }) => inquiry.right.length > 0);
  return {
    questions: answered.length,
    alone: answered.filter(({ alone }) => alone).length,
    helped: answered.filter(({ helped }) => helped).length,
    needless: seen.reduce((sum, { needless }) => sum + needless, 0) / Math.max(1, seen.length),
    extra: seen.reduce((sum, { extra }) => sum + extra, 0) / Math.max(1, seen.length),
    aloneIds: answered.filter(({ alone }) => alone).map(({ inquiry }) => inquiry.id),
  };
}

/** The same mistakes for the same seed. */
export function mistakes(share: number, seed: number): Mistake {
  let state = (seed * 2_654_435_761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 < share;
  };
}

export const LEARNINGS = {
  none: { labels: false, closeness: false },
  labels: { labels: true, closeness: false },
  closeness: { labels: false, closeness: true },
  both: { labels: true, closeness: true },
  unasked: { labels: true, closeness: true, unasked: true },
} as const satisfies Record<string, Learning>;

export type Outcome = {
  /** Each round as it came, before learning from it. */
  asItCame: Measured[];
  /** Undefined unless asked for. */
  checks?: { before: Record<"seen" | "unseen", Measured>; after: Record<"seen" | "unseen", Measured> };
  learned: { aliases: number; links: number };
  /** Learned questions that labels alone found at first, and no longer find. */
  lost: string[];
  /** Labels to split, by product. */
  crowded: string[][];
};

/**
 * The search aimed at: ordered by closeness, and with what the rounds taught.
 * `extra` collects how many documents were learned for each question.
 */
export async function findAsLearned(input: {
  worlds: World[];
  closeness: Closeness;
  /** Texts of the questions to come. */
  questions: string[];
  extra?: number[];
}): Promise<{ find: FindDocuments; outcome: Pick<Outcome["learned"], "aliases" | "links"> }> {
  const { closeness } = input;
  // The check questions of the rounds have no part in this.
  const worlds = input.worlds.map((world) => ({
    ...world,
    inquiries: world.inquiries.filter(({ round }) => typeof round === "number"),
  }));
  const learned = new Map<string, Rounds>();
  for (const world of worlds) {
    const rounds = new Rounds(world, closeness, LEARNINGS.both);
    await rounds.prepare();
    for (const round of [1, 2, 3] as const) await rounds.run(round);
    learned.set(world.product.productId, rounds);
  }
  await closeness.prepare(input.questions);
  const total = (pick: (rounds: Rounds) => Map<string, Set<string>>) =>
    [...learned.values()]
      .flatMap((rounds) => [...pick(rounds).values()])
      .reduce((sum, set) => sum + set.size, 0);
  return {
    outcome: {
      aliases: total((rounds) => rounds.aliases),
      links: total((rounds) => rounds.links),
    },
    find: async ({ title, body, labelKeys }, documents) => {
      const rounds = learned.get(documents[0]!.homeId)!;
      const inquiry: Inquiry = {
        id: "",
        round: "unseen",
        labels: labelKeys,
        text: `${title}\n${body}`,
        right: [],
      };
      const found = rounds.search(inquiry, labelKeys, closeness);
      input.extra?.push(found.learned.length);
      const byId = new Map(documents.map((one) => [one.source.externalId, one]));
      return [...found.held, ...found.learned].map((id) => byId.get(id)!);
    },
  };
}

export async function runRounds(input: {
  worlds: World[];
  closeness: Closeness;
  learning: Learning;
  mistake?: Mistake;
  check?: boolean;
}): Promise<Outcome> {
  const rounds = input.worlds.map(
    (world) => new Rounds(world, input.closeness, input.learning, input.mistake),
  );
  await Promise.all(rounds.map((one) => one.prepare()));
  const checks = () => ({
    seen: measureAll(rounds, input.worlds, "seen"),
    unseen: measureAll(rounds, input.worlds, "unseen"),
  });
  const before = input.check ? checks() : undefined;
  const foundOfRounds = () =>
    ([1, 2, 3] as const).flatMap(
      (round) => measureAll(rounds, input.worlds, round).aloneIds,
    );
  const atFirst = foundOfRounds();
  const asItCame: Measured[] = [];
  for (const round of [1, 2, 3] as const) {
    asItCame.push(measureAll(rounds, input.worlds, round));
    // One after the other: mistakes are drawn in order.
    for (const one of rounds) await one.run(round);
  }
  const size = (sets: Map<string, Set<string>>) =>
    [...sets.values()].reduce((sum, set) => sum + set.size, 0);
  const atLast = new Set(foundOfRounds());
  return {
    asItCame,
    ...(before && { checks: { before, after: checks() } }),
    learned: {
      aliases: rounds.reduce((sum, one) => sum + size(one.aliases), 0),
      links: rounds.reduce((sum, one) => sum + size(one.links), 0),
    },
    lost: atFirst.filter((id) => !atLast.has(id)),
    crowded: rounds.map((one) => one.crowded()),
  };
}

export type Verdict = { name: string; passed: boolean; detail: string };

/** The criteria of label-vector-loop.md, fixed before the check questions were used. */
export function judgeRounds(input: {
  labels: Outcome;
  closeness: Outcome;
  both: Outcome;
  mistaken: Outcome[];
}): Verdict[] {
  const checksOf = ({ checks }: Outcome) => {
    if (!checks) throw new Error("the check questions were not measured");
    return checks;
  };
  const { before, after } = checksOf(input.both);
  const had = new Set(before.seen.aloneIds);
  const has = new Set(after.seen.aloneIds);
  const gained = [...has].filter((id) => !had.has(id)).length;
  const lost = [...had].filter((id) => !has.has(id)).length;
  const chance = chanceOf([
    ...Array<number>(gained).fill(1),
    ...Array<number>(lost).fill(-1),
  ]);

  const helped = (outcome: Outcome) => checksOf(outcome).after.seen.helped;
  const better = Math.max(helped(input.labels), helped(input.closeness));
  const lead = helped(input.both) - better;

  const mean = (pick: (checks: NonNullable<Outcome["checks"]>) => number) =>
    input.mistaken.reduce((sum, one) => sum + pick(checksOf(one)), 0) /
    input.mistaken.length;
  const seenChange = mean((one) => one.after.seen.alone - one.before.seen.alone);
  const unseenChange = mean((one) => one.after.unseen.alone - one.before.unseen.alone);

  const questions = after.seen.questions + after.unseen.questions;
  const needless =
    (after.seen.needless * after.seen.questions +
      after.unseen.needless * after.unseen.questions) /
    questions;
  return [
    {
      name: "学んでいる",
      passed: gained > lost && chance < 0.05,
      detail: `増えた ${gained}、減った ${lost}、偶然の割合 ${chance.toFixed(3)}`,
    },
    {
      name: "互いに効いている",
      passed: lead >= 0,
      detail: `片方だけの良いほうとの差 ${lead}問${lead >= 2 ? "（効いている）" : lead >= 0 ? "（悪くないが、効いているとは言えない）" : ""}`,
    },
    {
      name: "間違いを広げない",
      passed: seenChange > 0 && unseenChange >= -1,
      detail: `学んだ話題 ${seenChange.toFixed(1)}問、学んでいない話題 ${unseenChange.toFixed(1)}問`,
    },
    {
      name: "人の手間",
      passed: needless <= 0.5,
      detail: `要らない案 1問あたり ${needless.toFixed(2)}`,
    },
  ];
}
