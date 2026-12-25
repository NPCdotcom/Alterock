import type {
  TaxonomyChange,
  TaxonomyChangeImpact,
} from "./proposal-types.js";
import type { TaxonomyLabelDraft, TaxonomyLabelRecord } from "./types.js";

/** Labels fall back to this one, so it must always exist. */
export const FALLBACK_LABEL_KEY = "topic.general";

const LABEL_KEY = /^[a-z][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/;
const MAX_WORDS = 12;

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
  inquiryIdByRef: Map<string, string>;
  impactOf: (labelKey: string) => TaxonomyChangeImpact;
}): TaxonomyChange[] {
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
          .map((ref) => input.inquiryIdByRef.get(String(ref)))
          .filter((id): id is string => id !== undefined),
      ),
    ],
    impact,
  });

  const added = new Map<string, TaxonomyChange>();
  for (const row of rows) {
    const key = text(row.key, 60);
    const displayName = text(row.displayName, 40);
    if (row.kind !== "add" || !LABEL_KEY.test(key) || !displayName) continue;
    if (known.has(key) || added.has(key)) continue;
    const common = base(row, { inquiries: 0, documents: 0 });
    if (common.exampleInquiryIds.length === 0) continue;
    added.set(key, {
      ...common,
      kind: "add",
      key,
      displayName,
      aliases: words(row.aliases),
      matchHints: words(row.matchHints),
    });
  }

  const others: TaxonomyChange[] = [];
  const removed = new Set<string>();
  const targets = new Set<string>();
  for (const row of rows) {
    const key = text(row.key, 60);
    const label = active.get(key);
    if (!label) continue;
    const common = base(row, input.impactOf(key));
    if (row.kind === "alias") {
      const aliases = words(row.aliases).filter(
        (alias) => !label.aliases.includes(alias),
      );
      if (aliases.length > 0) others.push({ ...common, kind: "alias", key, aliases });
      continue;
    }
    if (key === FALLBACK_LABEL_KEY || removed.has(key) || targets.has(key)) continue;
    if (row.kind === "merge") {
      const intoKey = text(row.intoKey, 60);
      const exists = active.has(intoKey) || added.has(intoKey);
      if (!exists || intoKey === key || removed.has(intoKey)) continue;
      targets.add(intoKey);
      removed.add(key);
      others.push({ ...common, kind: "merge", key, intoKey });
    } else if (row.kind === "deprecate") {
      removed.add(key);
      others.push({ ...common, kind: "deprecate", key });
    }
  }
  return [...added.values(), ...others].map((change, index) => ({
    ...change,
    changeId: `c${index + 1}`,
  }));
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
