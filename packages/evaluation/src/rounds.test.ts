import assert from "node:assert/strict";
import test from "node:test";
import { compare, judgeNoHarm, type Reply } from "./compare.js";
import { loadProducts, type Product } from "./products.js";
import { setUp } from "./run.js";
import {
  findAsLearned,
  idealCloseness,
  judgeRounds,
  LEARNINGS,
  loadWorlds,
  MAX_LEARNED,
  mistakes,
  Rounds,
  runRounds,
  wordCloseness,
  type Closeness,
  type Inquiry,
  type Measured,
  type Outcome,
  type World,
} from "./rounds.js";
import { loadSearchSets } from "./search.js";

const products = loadProducts();

test("the rounds and the checks are complete, and name labels and documents that exist", () => {
  const worlds = loadWorlds(products, loadSearchSets(products));
  const inquiries = worlds.flatMap((world) => world.inquiries);
  assert.equal(new Set(inquiries.map(({ id }) => id)).size, 48 + 82);
  assert.equal(new Set(inquiries.map(({ text }) => text)).size, inquiries.length);
  const count = (round: Inquiry["round"]) =>
    inquiries.filter((inquiry) => inquiry.round === round).length;
  assert.deepEqual([count("seen"), count("unseen")], [22, 16]);
  // Checks that were measured once are not measured again.
  assert.ok(!inquiries.some(({ id }) => ["TMR-03", "TMR-41", "HKR-03", "HKR-41"].includes(id)));
  for (const world of worlds) {
    const learned = new Set(
      world.inquiries
        .filter(({ id, round }) => typeof round === "number" && /^(TMR|HKR)-/.test(id))
        .flatMap(({ right }) => right),
    );
    for (const { id, labels, right, round } of world.inquiries) {
      assert.ok(right.every((one) => world.documents.some((document) => document.id === one)), id);
      assert.ok(labels.every((key) => world.product.labels.some((label) => label.key === key)), id);
      if (round === "seen") assert.ok(right.some((one) => learned.has(one)), id);
      if (round === "unseen") assert.ok(!right.some((one) => learned.has(one)), id);
    }
  }
});

const document = (id: string, label: string) => ({
  id,
  type: "manual" as const,
  title: id,
  labels: [label],
  body: "",
});
const inquiry = (
  id: string,
  round: Inquiry["round"],
  text: string,
  right: string[],
  label = "x",
): Inquiry => ({ id, round, labels: [label], text, right });
const world = (inquiries: Inquiry[]): World => ({
  product: {
    ...products[0]!,
    labels: ["x", "y", "z"].map((key) => ({ key, displayName: key })),
  } as Product,
  documents: [document("dx", "x"), document("dy", "y"), document("dz", "z")],
  inquiries,
});
/** Close when the first letters are the same. */
const byFirst = (near: Record<string, string>): Closeness => ({
  prepare: async () => {},
  of: (text, other) => (other.includes(near[text.split("\n")[0]!] ?? "none") ? 0.9 : 0.1),
  cutoff: 0.5,
});

test("what people decided is found later by labels alone", async () => {
  const one = world([
    inquiry("a", 1, "折半したい", ["dy"]),
    inquiry("b", 1, "折半の方法", ["dy"]),
    inquiry("c", "seen", "折半できますか", ["dy"]),
  ]);
  const closeness = byFirst({ 折半したい: "dy", 折半の方法: "dy" });
  const learned = new Rounds(one, closeness, LEARNINGS.labels);
  assert.equal(learned.measure(one.inquiries[2]!).alone, false);
  await learned.run(1);
  assert.deepEqual([...learned.aliases.get("y")!], ["折半"]);
  assert.equal(learned.measure(one.inquiries[2]!).alone, true);

  const kept = new Rounds(one, closeness, LEARNINGS.none);
  await kept.run(1);
  assert.equal(kept.measure(one.inquiries[2]!).alone, false);
});

test("a wrong suggestion is learned only when nobody is asked", async () => {
  const one = world([
    inquiry("a", 1, "折半したい", ["dy"]),
    inquiry("b", 1, "折半の方法", ["dy"]),
  ]);
  const wrong = byFirst({ 折半したい: "dz", 折半の方法: "dz" });
  const asked = new Rounds(one, wrong, LEARNINGS.both);
  await asked.run(1);
  assert.equal(asked.aliases.size, 0);
  assert.equal(asked.declined.length, 2);
  const unasked = new Rounds(one, wrong, LEARNINGS.unasked);
  await unasked.run(1);
  assert.ok(unasked.aliases.get("z")!.has("折半"));
});

test("a word that also names something else is not learned", async () => {
  const one = world([
    inquiry("a", 1, "申請を折半したい", ["dy"]),
    inquiry("b", 1, "申請の折半", ["dy"]),
    inquiry("c", 1, "申請の仕方", ["dx"]),
  ]);
  const rounds = new Rounds(
    one,
    byFirst({ 申請を折半したい: "dy", 申請の折半: "dy" }),
    LEARNINGS.labels,
  );
  await rounds.run(1);
  assert.deepEqual([...rounds.aliases.get("y")!], ["折半"]);
});

test("the checks are left alone unless asked for, and mistakes repeat with the seed", async () => {
  const worlds = loadWorlds(products, loadSearchSets(products));
  const run = (check: boolean, seed: number) =>
    runRounds({
      worlds,
      closeness: wordCloseness(),
      learning: LEARNINGS.both,
      mistake: mistakes(0.1, seed),
      check,
    });
  assert.equal((await run(false, 1)).checks, undefined);
  assert.deepEqual(await run(true, 1), await run(true, 1));
  const draw = mistakes(0.1, 7);
  const share = Array.from({ length: 5000 }, () => draw()).filter(Boolean).length / 5000;
  assert.ok(Math.abs(share - 0.1) < 0.02);
});

test("the verdict follows the criteria fixed before measuring", () => {
  const measured = (ids: number, questions: number, helped = ids, needless = 0): Measured => ({
    questions,
    alone: ids,
    helped,
    needless,
    extra: 0,
    aloneIds: Array.from({ length: ids }, (_, index) => `q${index}`),
  });
  const outcome = (after: number, helped: number, unseen = 5, needless = 0): Outcome => ({
    asItCame: [],
    checks: {
      before: { seen: measured(4, 22), unseen: measured(5, 16) },
      after: { seen: measured(after, 22, helped, needless), unseen: measured(unseen, 16, unseen, needless) },
    },
    learned: { aliases: 0, links: 0 },
    lost: [],
    crowded: [],
  });
  const judge = (both: Outcome, mistaken: Outcome[]) =>
    judgeRounds({ labels: outcome(8, 12), closeness: outcome(4, 13), both, mistaken }).map(
      ({ passed }) => passed,
    );
  assert.deepEqual(judge(outcome(12, 15), [outcome(6, 10, 4)]), [true, true, true, true]);
  // Four more may be chance; fewer than one alone; two lost elsewhere; too many asked in vain.
  assert.deepEqual(judge(outcome(8, 12, 5, 0.6), [outcome(6, 10, 3)]), [
    false,
    false,
    false,
    false,
  ]);
  assert.throws(() => judge({ ...outcome(8, 12), checks: undefined }, []));
});

test("what was learned is found without pushing out what the label holds", async () => {
  const pad = (n: number) => String(n).padStart(2, "0");
  const inquiries = Array.from({ length: 14 }, (_, n) =>
    inquiry(`q${n}`, 1, `質問${pad(n)}`, [`b${pad(n >> 1)}`]),
  );
  const crowded: World = {
    ...world([...inquiries, inquiry("last", "seen", "普通の質問", ["c19"])]),
    documents: [
      // Titles before those of the label: first, had they been given the label.
      ...Array.from({ length: 7 }, (_, n) => document(`b${pad(n)}`, "y")),
      ...Array.from({ length: 24 }, (_, n) => document(`c${pad(n)}`, "x")),
    ],
  };
  const rounds = new Rounds(crowded, idealCloseness([crowded]), LEARNINGS.labels);
  const last = crowded.inquiries.at(-1)!;
  assert.equal(rounds.measure(last).alone, true);
  await rounds.run(1);
  assert.equal(rounds.links.size, 7);
  // Learned as a name of y, and also in the text of the last inquiry.
  assert.ok(rounds.aliases.get("y")!.has("質問"));
  assert.equal(rounds.measure(last).alone, true);
  const found = rounds.find(last, ["x"], idealCloseness([crowded]));
  assert.equal(found.length, 20 + MAX_LEARNED);
  assert.ok(found.slice(0, 20).every((id) => id.startsWith("c")));
  // The label still means what it did: the documents only have their own.
  assert.deepEqual(rounds.suggest(inquiry("n", 1, "質問00", ["b00"], "y")), []);
  assert.deepEqual(rounds.crowded(), ["x"]);
});

test("the learned search keeps the twenty and adds what was learned, for real questions", async () => {
  const sets = loadSearchSets(products);
  const worlds = loadWorlds(products, sets);
  const extra: number[] = [];
  const { find, outcome } = await findAsLearned({
    worlds,
    closeness: idealCloseness(worlds),
    questions: [],
    extra,
  });
  assert.ok(outcome.links > 0);
  for (const [index, product] of products.entries()) {
    const all = { ...product, documents: [...product.documents, ...sets[index]!.documents] };
    const store = await setUp(all, []);
    const documents = [...store.documents.documents.values()].filter(
      ({ labelKeys }) => labelKeys.length > 0,
    );
    for (const { title, body, labels } of product.questions) {
      const found = await find({ title, body, labelKeys: labels }, documents);
      const learned = extra.at(-1)!;
      assert.equal(new Set(found).size, found.length);
      const held = found.slice(0, found.length - learned);
      const hasLabel = ({ labelKeys }: (typeof documents)[number]) =>
        labelKeys.some((key) => labels.includes(key));
      assert.ok(held.every(hasLabel));
      assert.equal(held.length, Math.min(20, documents.filter(hasLabel).length));
      assert.ok(learned <= MAX_LEARNED);
    }
  }
  assert.ok(extra.some((count) => count > 0));
});

test("no harm means no more errors, a small drop, and every reply there", () => {
  const judge = (b: number, errors: string[] = [], missing = false) => {
    const replies = products[0]!.questions.flatMap((question) =>
      (["A", "B"] as const).map((side) => ({
        side,
        productId: products[0]!.productId,
        question,
        run: 1,
        score: side === "A" ? { points: 0.9, errors: [] } : { points: b, errors },
        segments: [],
      })),
    ) as unknown as Reply[];
    if (missing) replies[1] = { ...replies[1]!, score: null };
    return judgeNoHarm(compare(replies, products, "all")).passed;
  };
  assert.equal(judge(0.88), true);
  assert.equal(judge(0.86), false);
  assert.equal(judge(0.95, ["wrong"]), false);
  assert.equal(judge(0.95, [], true), false);
});
