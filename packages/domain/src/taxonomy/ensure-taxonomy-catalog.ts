import { DEFAULT_TAXONOMY_SEED } from "./seed-default-catalog.js";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyRepository,
} from "./types.js";

export type EnsureTaxonomyCatalogResult =
  | { kind: "created"; catalog: TaxonomyCatalogSnapshot }
  | { kind: "existing"; catalog: TaxonomyCatalogSnapshot };

export async function ensureTaxonomyCatalog(input: {
  home: TaxonomyHomeKey;
  repository: TaxonomyRepository;
  now?: string;
}): Promise<EnsureTaxonomyCatalogResult> {
  const existing = await input.repository.getActiveCatalog(input.home);
  if (existing) {
    return { kind: "existing", catalog: existing };
  }

  const now = input.now ?? new Date().toISOString();
  const catalog = await input.repository.createCatalog({
    home: input.home,
    labels: DEFAULT_TAXONOMY_SEED,
    now,
  });
  return { kind: "created", catalog };
}

export async function listActiveTaxonomyLabels(input: {
  home: TaxonomyHomeKey;
  repository: TaxonomyRepository;
}): Promise<TaxonomyCatalogSnapshot["labels"]> {
  const catalog = await input.repository.getActiveCatalog(input.home);
  if (!catalog) {
    return [];
  }
  return catalog.labels.filter((label) => label.status === "active");
}
