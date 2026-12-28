import { appendAuditRecord } from "../audit/append-audit-record.js";
import type { AuditRepository } from "../audit/types.js";
import { ensureTaxonomyCatalog } from "./ensure-taxonomy-catalog.js";
import {
  LABEL_KEY,
  mergeLabelDrafts,
  normalizeLabelWord,
  toLabelDraft,
} from "./review-taxonomy-changes.js";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyRepository,
} from "./types.js";

export type EditTaxonomyResult =
  | { kind: "applied"; catalog: TaxonomyCatalogSnapshot }
  | { kind: "already_applied"; catalog: TaxonomyCatalogSnapshot }
  | { kind: "rejected"; reason: string };

/** A person adds a label the AI did not suggest. */
export async function addTaxonomyLabel(input: {
  home: TaxonomyHomeKey;
  labelKey: string;
  displayName: string;
  aliases: string[];
  actor: string;
  repository: TaxonomyRepository;
  audits: AuditRepository;
  now?: string;
}): Promise<EditTaxonomyResult> {
  const key = input.labelKey.trim();
  const displayName = input.displayName.trim();
  const aliases = [
    ...new Set(input.aliases.map((alias) => alias.trim()).filter(Boolean)),
  ];
  if (!LABEL_KEY.test(key)) {
    return { kind: "rejected", reason: "labelKey must look like area.name" };
  }
  if (!displayName) {
    return { kind: "rejected", reason: "displayName is required" };
  }
  const now = input.now ?? new Date().toISOString();
  const { catalog } = await ensureTaxonomyCatalog({
    home: input.home,
    repository: input.repository,
    now,
  });
  if (catalog.labels.some((label) => label.key === key)) {
    return { kind: "rejected", reason: `label already exists: ${key}` };
  }
  // Two labels sharing a word would make the AI's choice a coin toss.
  const words = new Set([displayName, ...aliases].map(normalizeLabelWord));
  const taken = catalog.labels.find(
    (label) =>
      label.status === "active" &&
      [label.displayName, ...label.aliases].some((word) =>
        words.has(normalizeLabelWord(word)),
      ),
  );
  if (taken) {
    return {
      kind: "rejected",
      reason: `name or alias already used by: ${taken.displayName}`,
    };
  }
  // Written first, so no label appears without a record of who added it.
  const recorded = await appendAuditRecord({
    repository: input.audits,
    tenantId: input.home.tenantId,
    // Audit rows need an inquiry id. A label has none, so the list it changes stands in.
    inquiryId: catalog.version.taxonomyVersionId,
    correlationId: catalog.version.taxonomyVersionId,
    category: "decision",
    action: "taxonomy_label.added",
    actor: input.actor,
    objectType: "TaxonomyLabel",
    objectId: key,
    productIds: input.home.homeId === "_company" ? [] : [input.home.homeId],
    detail: { homeId: input.home.homeId, displayName, aliases },
    now,
  });
  if (recorded.kind === "rejected") return recorded;
  const published = await input.repository.publishSuccessorCatalog({
    home: input.home,
    fromVersionId: catalog.version.taxonomyVersionId,
    labels: [
      ...catalog.labels.map(toLabelDraft),
      { key, displayName, aliases, matchHints: [], status: "active" },
    ],
    now,
  });
  if (!published) {
    return { kind: "rejected", reason: "concurrent taxonomy edit lost race" };
  }
  return { kind: "applied", catalog: published };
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
    const draft = toLabelDraft(label);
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

  const nextLabels = mergeLabelDrafts(
    catalog.labels.map(toLabelDraft),
    fromKey,
    intoKey,
  );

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
