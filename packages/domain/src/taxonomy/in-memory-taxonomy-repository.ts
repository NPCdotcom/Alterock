import { randomUUID } from "node:crypto";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyLabelDraft,
  TaxonomyLabelRecord,
  TaxonomyRepository,
  TaxonomyVersionRecord,
} from "./types.js";
import { taxonomyNaturalKey } from "./types.js";

export class InMemoryTaxonomyRepository implements TaxonomyRepository {
  readonly versions = new Map<string, TaxonomyVersionRecord>();
  readonly labelsByVersion = new Map<string, TaxonomyLabelRecord[]>();
  readonly activeByHome = new Map<string, string>();

  async getActiveCatalog(
    home: TaxonomyHomeKey,
  ): Promise<TaxonomyCatalogSnapshot | null> {
    const versionId = this.activeByHome.get(taxonomyNaturalKey(home));
    if (!versionId) {
      return null;
    }
    const version = this.versions.get(versionId);
    if (!version || version.state !== "active") {
      return null;
    }
    return {
      home,
      version,
      labels: (this.labelsByVersion.get(versionId) ?? []).map((label) => ({
        ...label,
        aliases: [...label.aliases],
        matchHints: [...label.matchHints],
        mergedIntoKey: label.mergedIntoKey,
      })),
    };
  }

  async createCatalog(input: {
    home: TaxonomyHomeKey;
    labels: Array<{
      key: string;
      displayName: string;
      aliases: string[];
      matchHints: string[];
      status?: TaxonomyLabelRecord["status"];
    }>;
    now: string;
  }): Promise<TaxonomyCatalogSnapshot> {
    const natural = taxonomyNaturalKey(input.home);
    const existingId = this.activeByHome.get(natural);
    if (existingId) {
      const existing = await this.getActiveCatalog(input.home);
      if (existing) {
        return existing;
      }
    }

    const taxonomyVersionId = randomUUID();
    const version: TaxonomyVersionRecord = {
      taxonomyVersionId,
      tenantId: input.home.tenantId,
      homeId: input.home.homeId,
      version: 1,
      state: "active",
      createdAt: input.now,
    };
    const labels: TaxonomyLabelRecord[] = input.labels.map((seed) => ({
      labelId: `${taxonomyVersionId}:${seed.key}`,
      taxonomyVersionId,
      key: seed.key,
      displayName: seed.displayName,
      aliases: [...seed.aliases],
      matchHints: [...seed.matchHints],
      status: seed.status ?? "active",
      createdAt: input.now,
    }));

    this.versions.set(taxonomyVersionId, version);
    this.labelsByVersion.set(taxonomyVersionId, labels);
    this.activeByHome.set(natural, taxonomyVersionId);

    return {
      home: input.home,
      version,
      labels: labels.map((label) => ({
        ...label,
        aliases: [...label.aliases],
        matchHints: [...label.matchHints],
        mergedIntoKey: label.mergedIntoKey,
      })),
    };
  }

  async publishSuccessorCatalog(input: {
    home: TaxonomyHomeKey;
    fromVersionId: string;
    labels: TaxonomyLabelDraft[];
    now: string;
  }): Promise<TaxonomyCatalogSnapshot | null> {
    const natural = taxonomyNaturalKey(input.home);
    const activeId = this.activeByHome.get(natural);
    if (!activeId || activeId !== input.fromVersionId) {
      return null;
    }
    const current = this.versions.get(activeId);
    if (!current || current.state !== "active") {
      return null;
    }

    this.versions.set(activeId, { ...current, state: "retired" });

    const taxonomyVersionId = randomUUID();
    const version: TaxonomyVersionRecord = {
      taxonomyVersionId,
      tenantId: input.home.tenantId,
      homeId: input.home.homeId,
      version: current.version + 1,
      state: "active",
      createdAt: input.now,
    };
    const labels: TaxonomyLabelRecord[] = input.labels.map((draft) => ({
      labelId: `${taxonomyVersionId}:${draft.key}`,
      taxonomyVersionId,
      key: draft.key,
      displayName: draft.displayName,
      aliases: [...draft.aliases],
      matchHints: [...draft.matchHints],
      status: draft.status,
      mergedIntoKey: draft.mergedIntoKey,
      createdAt: input.now,
    }));

    this.versions.set(taxonomyVersionId, version);
    this.labelsByVersion.set(taxonomyVersionId, labels);
    this.activeByHome.set(natural, taxonomyVersionId);

    return {
      home: input.home,
      version,
      labels: labels.map((label) => ({
        ...label,
        aliases: [...label.aliases],
        matchHints: [...label.matchHints],
        mergedIntoKey: label.mergedIntoKey,
      })),
    };
  }
}
