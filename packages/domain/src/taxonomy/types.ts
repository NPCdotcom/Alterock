export type TaxonomyLabelStatus = "active" | "deprecated" | "merged";

export type TaxonomyHomeKey = {
  tenantId: string;
  /** Product home id, or `_company` when no product association. */
  homeId: string;
};

export type TaxonomyLabelRecord = {
  labelId: string;
  taxonomyVersionId: string;
  key: string;
  displayName: string;
  aliases: string[];
  /** Lowercase substrings used by CatalogLabelAssigner (deterministic S1). */
  matchHints: string[];
  status: TaxonomyLabelStatus;
  /** Set when status=merged — surviving label key. */
  mergedIntoKey?: string;
  createdAt: string;
};

export type TaxonomyLabelDraft = {
  key: string;
  displayName: string;
  aliases: string[];
  matchHints: string[];
  status: TaxonomyLabelStatus;
  mergedIntoKey?: string;
};

export type TaxonomyVersionRecord = {
  taxonomyVersionId: string;
  tenantId: string;
  homeId: string;
  version: number;
  state: "active" | "retired";
  createdAt: string;
};

export type TaxonomyCatalogSnapshot = {
  home: TaxonomyHomeKey;
  version: TaxonomyVersionRecord;
  labels: TaxonomyLabelRecord[];
};

export type TaxonomyRepository = {
  getActiveCatalog(home: TaxonomyHomeKey): Promise<TaxonomyCatalogSnapshot | null>;
  createCatalog(input: {
    home: TaxonomyHomeKey;
    labels: Array<{
      key: string;
      displayName: string;
      aliases: string[];
      matchHints: string[];
      status?: TaxonomyLabelStatus;
    }>;
    now: string;
  }): Promise<TaxonomyCatalogSnapshot>;
  /**
   * Retire the given active version and publish a successor with the provided labels.
   * Returns null when fromVersionId is no longer the active version (lost race).
   */
  publishSuccessorCatalog(input: {
    home: TaxonomyHomeKey;
    fromVersionId: string;
    labels: TaxonomyLabelDraft[];
    now: string;
  }): Promise<TaxonomyCatalogSnapshot | null>;
};

export function taxonomyHomeKey(input: {
  tenantId: string;
  productIds?: string[];
}): TaxonomyHomeKey {
  const productId = input.productIds?.find((id) => id.trim().length > 0);
  return {
    tenantId: input.tenantId,
    homeId: productId ?? "_company",
  };
}

export function taxonomyNaturalKey(home: TaxonomyHomeKey): string {
  return `${home.tenantId}:${home.homeId}`;
}
