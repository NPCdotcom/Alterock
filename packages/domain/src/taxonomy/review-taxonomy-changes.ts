import type {
  TaxonomyChange,
  TaxonomyChangeImpact,
} from "./proposal-types.js";
import type { TaxonomyLabelDraft, TaxonomyLabelRecord } from "./types.js";

/** Labels fall back to this one, so it must always exist. */
export const FALLBACK_LABEL_KEY = "topic.general";

export const LABEL_KEY = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const MAX_WORDS = 12;
const MIN_EXAMPLES = 2;

/** Ignores case, width and spaces, so that "ＡＰＩ" and "api" are the same word. */
export function normalizeLabelWord(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function words(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.map((item) => text(item, 60)).filter(Boolean))].slice(
        0,
        MAX_WORDS,
      )
    : [];
}

/**
 * Turns raw AI output into changes that can be applied to `labels`.
 * Anything unusable is dropped here, so people only see what would work.
 */
export function checkTaxonomyChanges(input: {
  raw: unknown[];
  labels: TaxonomyLabelRecord[];
  /** What the AI read, by the ref it was given. */
  inquiries: Map<string, { inquiryId: string; text: string }>;
  impactOf: (labelKey: string) => TaxonomyChangeImpact;
}): { changes: TaxonomyChange[]; dropped: string[] } {
  /** What was left out and why, for the log. */
  const dropped: string[] = [];
  const drop = (row: Record<string, unknown>, why: string) => {
    dropped.push(`${text(row.kind, 20)} ${text(row.key, 60)}: ${why}`);
  };
  const known = new Set(input.labels.map((label) => label.key));
  const active = new Map(
    input.labels
      .filter((label) => label.status === "active")
      .map((label) => [label.key, label]),
  );
  const rows = input.raw.filter(
    (row): row is Record<string, unknown> => Boolean(row) && typeof row === "object",
  );
  const base = (row: Record<string, unknown>, impact: TaxonomyChangeImpact) => ({
    changeId: "",
    reason: text(row.reason, 300),
    exampleInquiryIds: [
      ...new Set(
        (Array.isArray(row.examples) ? row.examples : [])
          .map((ref) => input.inquiries.get(String(ref))?.inquiryId)
          .filter((id): id is string => id !== undefined),
      ),
    ],
    impact,
  });

  // A name or alias that a current label already has means the same topic,
  // unless the AI is replacing that label.
  const replaced = new Set(
    rows
      .filter((row) => row.kind === "merge" || row.kind === "deprecate")
      .map((row) => row.key),
  );
  const ownerOf = new Map<string, string>();
  for (const label of active.values()) {
    if (label.key === FALLBACK_LABEL_KEY || replaced.has(label.key)) continue;
    for (const word of [label.displayName, ...label.aliases]) {
      ownerOf.set(normalizeLabelWord(word), label.key);
    }
  }
  const texts = [...input.inquiries.values()].map((inquiry) => ({
    inquiryId: inquiry.inquiryId,
    text: normalizeLabelWord(inquiry.text),
  }));
  /** False for words that mostly appear in inquiries about something else. */
  const isTelling = (hint: string, exampleIds: string[]) => {
    const hits = texts.filter(({ text }) => text.includes(normalizeLabelWord(hint)));
    const own = hits.filter(({ inquiryId }) => exampleIds.includes(inquiryId));
    return own.length * 2 >= hits.length;
  };

  const added = new Map<string, TaxonomyChange>();
  const covered: Array<Record<string, unknown>> = [];
  for (const row of rows) {
    const key = text(row.key, 60);
    const displayName = text(row.displayName, 40);
    if (row.kind !== "add") continue;
    if (!LABEL_KEY.test(key) || !displayName) {
      drop(row, "bad key or no name");
      continue;
    }
    if (known.has(key) || added.has(key)) {
      drop(row, "key already used");
      continue;
    }
    const common = base(row, { inquiries: 0, documents: 0 });
    if (common.exampleInquiryIds.length < MIN_EXAMPLES) {
      drop(row, `${common.exampleInquiryIds.length} usable examples`);
      continue;
    }
    const aliases = words(row.aliases);
    const owner = [displayName, ...aliases]
      .map((word) => ownerOf.get(normalizeLabelWord(word)))
      .find((found) => found !== undefined);
    if (owner) {
      covered.push({
        ...row,
        kind: "alias",
        key: owner,
        aliases: [displayName, ...aliases],
      });
      continue;
    }
    added.set(key, {
      ...common,
      kind: "add",
      key,
      displayName,
      aliases,
      matchHints: words(row.matchHints).filter((hint) =>
        isTelling(hint, common.exampleInquiryIds),
      ),
    });
  }

  const others: TaxonomyChange[] = [];
  const removed = new Set<string>();
  const targets = new Set<string>();
  for (const row of [...rows, ...covered]) {
    const key = text(row.key, 60);
    const label = active.get(key);
    if (!label) {
      if (row.kind !== "add") drop(row, "not a current label");
      continue;
    }
    const common = base(row, input.impactOf(key));
    if (row.kind === "alias") {
      const aliases = words(row.aliases).filter(
        (alias) =>
          ![label.displayName, ...label.aliases]
            .map(normalizeLabelWord)
            .includes(normalizeLabelWord(alias)),
      );
      if (aliases.length > 0) {
        others.push({ ...common, kind: "alias", key, aliases });
      } else {
        drop(row, "no new words");
      }
      continue;
    }
    if (row.kind === "add") continue;
    if (key === FALLBACK_LABEL_KEY || removed.has(key) || targets.has(key)) {
      drop(row, "label must stay");
      continue;
    }
    if (row.kind === "merge") {
      const intoKey = text(row.intoKey, 60);
      const exists = active.has(intoKey) || added.has(intoKey);
      if (!exists || intoKey === key || removed.has(intoKey)) {
        drop(row, "no label to merge into");
        continue;
      }
      targets.add(intoKey);
      removed.add(key);
      others.push({ ...common, kind: "merge", key, intoKey });
    } else if (row.kind === "deprecate") {
      removed.add(key);
      others.push({ ...common, kind: "deprecate", key });
    } else {
      drop(row, "unknown kind");
    }
  }
  return {
    changes: [...added.values(), ...others].map((change, index) => ({
      ...change,
      changeId: `c${index + 1}`,
    })),
    dropped,
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export function toLabelDraft(label: TaxonomyLabelRecord): TaxonomyLabelDraft {
  return {
    key: label.key,
    displayName: label.displayName,
    aliases: [...label.aliases],
    matchHints: [...label.matchHints],
    status: label.status,
    mergedIntoKey: label.mergedIntoKey,
  };
}

/** Folds `fromKey` into `intoKey`, keeping its words searchable. */
export function mergeLabelDrafts(
  drafts: TaxonomyLabelDraft[],
  fromKey: string,
  intoKey: string,
): TaxonomyLabelDraft[] {
  const from = drafts.find((draft) => draft.key === fromKey);
  if (!from) return drafts;
  return drafts.map((draft) => {
    if (draft.key === fromKey) {
      return { ...draft, status: "merged", mergedIntoKey: intoKey };
    }
    if (draft.key === intoKey) {
      return {
        ...draft,
        aliases: unique([...draft.aliases, from.key, ...from.aliases]),
        matchHints: unique([...draft.matchHints, ...from.matchHints, from.key]),
      };
    }
    return draft;
  });
}

/** The label list after `changes`, or why they cannot be applied together. */
export function applyChangesToLabels(
  labels: TaxonomyLabelRecord[],
  changes: TaxonomyChange[],
): { drafts: TaxonomyLabelDraft[] } | { error: string } {
  let drafts = labels.map(toLabelDraft);
  const isActive = (key: string) =>
    drafts.some((draft) => draft.key === key && draft.status === "active");
  // Additions first: another change may merge into a new label.
  for (const change of changes) {
    if (change.kind !== "add") continue;
    if (drafts.some((draft) => draft.key === change.key)) {
      return { error: `label already exists: ${change.key}` };
    }
    drafts.push({
      key: change.key,
      displayName: change.displayName,
      aliases: change.aliases,
      matchHints: change.matchHints,
      status: "active",
    });
  }
  for (const change of changes) {
    if (change.kind === "add") continue;
    if (!isActive(change.key)) {
      return { error: `label is not active: ${change.key}` };
    }
    if (change.kind === "alias") {
      drafts = drafts.map((draft) =>
        draft.key === change.key
          ? { ...draft, aliases: unique([...draft.aliases, ...change.aliases]) }
          : draft,
      );
    } else if (change.kind === "merge") {
      if (!isActive(change.intoKey)) {
        return { error: `select the new label too: ${change.intoKey}` };
      }
      drafts = mergeLabelDrafts(drafts, change.key, change.intoKey);
    } else {
      drafts = drafts.map((draft) =>
        draft.key === change.key ? { ...draft, status: "deprecated" } : draft,
      );
    }
  }
  return { drafts };
}
