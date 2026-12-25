import type {
  TaxonomyHomeKey,
  TaxonomyLabelRecord,
  TaxonomyRepository,
} from "./types.js";

/** Follow merges to the surviving active key. Null when deprecated or unknown. */
export function resolveActiveTaxonomyKey(
  key: string,
  labelsByKey: Map<string, TaxonomyLabelRecord>,
): string | null {
  const seen = new Set<string>();
  let current = key;
  while (current && !seen.has(current)) {
    seen.add(current);
    const label = labelsByKey.get(current);
    if (label?.status === "active") {
      return label.key;
    }
    if (label?.status !== "merged" || !label.mergedIntoKey) {
      return null;
    }
    current = label.mergedIntoKey;
  }
  return null;
}

/**
 * Read-only: maps merged keys to their survivor so that inquiries and documents
 * labeled before and after a merge still match. Other keys are left unchanged.
 */
export async function loadTaxonomyKeyCanonicalizer(input: {
  home: TaxonomyHomeKey;
  repository?: TaxonomyRepository;
}): Promise<(key: string) => string> {
  const catalog = await input.repository?.getActiveCatalog(input.home);
  if (!catalog) {
    return (key) => key;
  }
  const labelsByKey = new Map(catalog.labels.map((label) => [label.key, label]));
  return (key) => resolveActiveTaxonomyKey(key, labelsByKey) ?? key;
}
