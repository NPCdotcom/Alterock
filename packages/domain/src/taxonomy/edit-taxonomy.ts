import { ensureTaxonomyCatalog } from "./ensure-taxonomy-catalog.js";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyLabelDraft,
  TaxonomyLabelRecord,
  TaxonomyRepository,
} from "./types.js";

export type EditTaxonomyResult =
  | { kind: "applied"; catalog: TaxonomyCatalogSnapshot }
  | { kind: "already_applied"; catalog: TaxonomyCatalogSnapshot }
  | { kind: "rejected"; reason: string };

function toDraft(label: TaxonomyLabelRecord): TaxonomyLabelDraft {
  return {
    key: label.key,
    displayName: label.displayName,
    aliases: [...label.aliases],
    matchHints: [...label.matchHints],
    status: label.status,
    mergedIntoKey: label.mergedIntoKey,
  };
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export async function deprecateTaxonomyLabel(input: {
  home: TaxonomyHomeKey;
  labelKey: string;
  repository: TaxonomyRepository;
  now?: string;
}): Promise<EditTaxonomyResult> {
  if (!input.labelKey?.trim()) {
    return { kind: "rejected", reason: "labelKey is required" };
  }
  const labelKey = input.labelKey.trim();
  const now = input.now ?? new Date().toISOString();

  const ensured = await ensureTaxonomyCatalog({
    home: input.home,
    repository: input.repository,
    now,
  });
  const catalog = ensured.catalog;
  const target = catalog.labels.find((label) => label.key === labelKey);
  if (!target) {
    return { kind: "rejected", reason: `label not found: ${labelKey}` };
  }
  if (target.status === "deprecated") {
    return { kind: "already_applied", catalog };
  }
  if (target.status !== "active") {
    return {
      kind: "rejected",
      reason: `label is not active: ${labelKey} (${target.status})`,
    };
  }

  const nextLabels = catalog.labels.map((label) => {
    const draft = toDraft(label);
    if (label.key === labelKey) {
      draft.status = "deprecated";
      draft.mergedIntoKey = undefined;
    }
    return draft;
  });

  const published = await input.repository.publishSuccessorCatalog({
    home: input.home,
    fromVersionId: catalog.version.taxonomyVersionId,
    labels: nextLabels,
    now,
  });
  if (!published) {
    const latest = await input.repository.getActiveCatalog(input.home);
    if (!latest) {
      return { kind: "rejected", reason: "active catalog missing after race" };
    }
    const again = latest.labels.find((label) => label.key === labelKey);
    if (again?.status === "deprecated") {
      return { kind: "already_applied", catalog: latest };
    }
    return { kind: "rejected", reason: "concurrent taxonomy edit lost race" };
  }
  return { kind: "applied", catalog: published };
}

export async function mergeTaxonomyLabels(input: {
  home: TaxonomyHomeKey;
  fromKey: string;
  intoKey: string;
  repository: TaxonomyRepository;
  now?: string;
}): Promise<EditTaxonomyResult> {
  if (!input.fromKey?.trim() || !input.intoKey?.trim()) {
    return { kind: "rejected", reason: "fromKey and intoKey are required" };
  }
  const fromKey = input.fromKey.trim();
  const intoKey = input.intoKey.trim();
  if (fromKey === intoKey) {
    return { kind: "rejected", reason: "fromKey and intoKey must differ" };
  }
  const now = input.now ?? new Date().toISOString();

  const ensured = await ensureTaxonomyCatalog({
    home: input.home,
    repository: input.repository,
    now,
  });
  const catalog = ensured.catalog;
  const from = catalog.labels.find((label) => label.key === fromKey);
  const into = catalog.labels.find((label) => label.key === intoKey);
  if (!from) {
    return { kind: "rejected", reason: `from label not found: ${fromKey}` };
  }
  if (!into) {
    return { kind: "rejected", reason: `into label not found: ${intoKey}` };
  }
  if (from.status === "merged" && from.mergedIntoKey === intoKey) {
    return { kind: "already_applied", catalog };
  }
  if (from.status !== "active") {
    return {
      kind: "rejected",
      reason: `from label is not active: ${fromKey} (${from.status})`,
    };
  }
  if (into.status !== "active") {
    return {
      kind: "rejected",
      reason: `into label is not active: ${intoKey} (${into.status})`,
    };
  }

  const nextLabels = catalog.labels.map((label) => {
    const draft = toDraft(label);
    if (label.key === fromKey) {
      draft.status = "merged";
      draft.mergedIntoKey = intoKey;
      return draft;
    }
    if (label.key === intoKey) {
      draft.aliases = uniqueStrings([
        ...draft.aliases,
        from.key,
        ...from.aliases,
      ]);
      draft.matchHints = uniqueStrings([
        ...draft.matchHints,
        ...from.matchHints,
        from.key,
      ]);
      return draft;
    }
    return draft;
  });

  const published = await input.repository.publishSuccessorCatalog({
    home: input.home,
    fromVersionId: catalog.version.taxonomyVersionId,
    labels: nextLabels,
    now,
  });
  if (!published) {
    const latest = await input.repository.getActiveCatalog(input.home);
    if (!latest) {
      return { kind: "rejected", reason: "active catalog missing after race" };
    }
    const again = latest.labels.find((label) => label.key === fromKey);
    if (again?.status === "merged" && again.mergedIntoKey === intoKey) {
      return { kind: "already_applied", catalog: latest };
    }
    return { kind: "rejected", reason: "concurrent taxonomy edit lost race" };
  }
  return { kind: "applied", catalog: published };
}
