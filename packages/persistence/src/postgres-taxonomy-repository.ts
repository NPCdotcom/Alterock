import { randomUUID } from "node:crypto";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyLabelDraft,
  TaxonomyLabelRecord,
  TaxonomyRepository,
  TaxonomyVersionRecord,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";

type Queryable = Pick<Pool, "query"> | Pick<PoolClient, "query">;

type VersionRow = {
  taxonomy_version_id: string;
  tenant_id: string;
  home_id: string;
  version: number;
  state: "active" | "retired";
  created_at: Date | string;
};

type LabelRow = {
  label_id: string;
  taxonomy_version_id: string;
  label_key: string;
  display_name: string;
  aliases: unknown;
  match_hints: unknown;
  status: TaxonomyLabelRecord["status"];
  merged_into_key: string | null;
  created_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseStringArray(value: unknown): string[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function mapVersion(row: VersionRow): TaxonomyVersionRecord {
  return {
    taxonomyVersionId: row.taxonomy_version_id,
    tenantId: row.tenant_id,
    homeId: row.home_id,
    version: Number(row.version),
    state: row.state,
    createdAt: toIso(row.created_at),
  };
}

function mapLabel(row: LabelRow): TaxonomyLabelRecord {
  return {
    labelId: row.label_id,
    taxonomyVersionId: row.taxonomy_version_id,
    key: row.label_key,
    displayName: row.display_name,
    aliases: parseStringArray(row.aliases),
    matchHints: parseStringArray(row.match_hints),
    status: row.status,
    mergedIntoKey: row.merged_into_key ?? undefined,
    createdAt: toIso(row.created_at),
  };
}

async function insertLabels(
  client: Queryable,
  taxonomyVersionId: string,
  drafts: TaxonomyLabelDraft[],
  now: string,
): Promise<TaxonomyLabelRecord[]> {
  const labels: TaxonomyLabelRecord[] = [];
  for (const draft of drafts) {
    const label: TaxonomyLabelRecord = {
      labelId: `${taxonomyVersionId}:${draft.key}`,
      taxonomyVersionId,
      key: draft.key,
      displayName: draft.displayName,
      aliases: [...draft.aliases],
      matchHints: [...draft.matchHints],
      status: draft.status,
      mergedIntoKey: draft.mergedIntoKey,
      createdAt: now,
    };
    await client.query(
      `INSERT INTO taxonomy_labels (
         label_id, taxonomy_version_id, label_key, display_name,
         aliases, match_hints, status, merged_into_key, created_at
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9::timestamptz)`,
      [
        label.labelId,
        label.taxonomyVersionId,
        label.key,
        label.displayName,
        JSON.stringify(label.aliases),
        JSON.stringify(label.matchHints),
        label.status,
        label.mergedIntoKey ?? null,
        label.createdAt,
      ],
    );
    labels.push(label);
  }
  return labels;
}

export class PostgresTaxonomyRepository implements TaxonomyRepository {
  constructor(private readonly pool: Pool) {}

  async getActiveCatalog(
    home: TaxonomyHomeKey,
  ): Promise<TaxonomyCatalogSnapshot | null> {
    return this.#getActiveCatalogTx(this.pool, home);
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
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await this.#getActiveCatalogTx(client, input.home);
      if (existing) {
        await client.query("COMMIT");
        return existing;
      }

      const taxonomyVersionId = randomUUID();
      await client.query(
        `INSERT INTO taxonomy_versions (
           taxonomy_version_id, tenant_id, home_id, version, state, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6::timestamptz)`,
        [
          taxonomyVersionId,
          input.home.tenantId,
          input.home.homeId,
          1,
          "active",
          input.now,
        ],
      );

      const labels = await insertLabels(
        client,
        taxonomyVersionId,
        input.labels.map((seed) => ({
          key: seed.key,
          displayName: seed.displayName,
          aliases: seed.aliases,
          matchHints: seed.matchHints,
          status: seed.status ?? "active",
        })),
        input.now,
      );

      await client.query("COMMIT");
      return {
        home: input.home,
        version: {
          taxonomyVersionId,
          tenantId: input.home.tenantId,
          homeId: input.home.homeId,
          version: 1,
          state: "active",
          createdAt: input.now,
        },
        labels,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      const raced = await this.#getActiveCatalogTx(client, input.home);
      if (raced) {
        return raced;
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async publishSuccessorCatalog(input: {
    home: TaxonomyHomeKey;
    fromVersionId: string;
    labels: TaxonomyLabelDraft[];
    now: string;
  }): Promise<TaxonomyCatalogSnapshot | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const retired = await client.query<VersionRow>(
        `UPDATE taxonomy_versions
         SET state = 'retired'
         WHERE taxonomy_version_id = $1
           AND tenant_id = $2
           AND home_id = $3
           AND state = 'active'
         RETURNING *`,
        [input.fromVersionId, input.home.tenantId, input.home.homeId],
      );
      const previous = retired.rows[0];
      if (!previous) {
        await client.query("ROLLBACK");
        return null;
      }

      const taxonomyVersionId = randomUUID();
      const nextVersion = Number(previous.version) + 1;
      await client.query(
        `INSERT INTO taxonomy_versions (
           taxonomy_version_id, tenant_id, home_id, version, state, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6::timestamptz)`,
        [
          taxonomyVersionId,
          input.home.tenantId,
          input.home.homeId,
          nextVersion,
          "active",
          input.now,
        ],
      );
      const labels = await insertLabels(
        client,
        taxonomyVersionId,
        input.labels,
        input.now,
      );
      await client.query("COMMIT");
      return {
        home: input.home,
        version: {
          taxonomyVersionId,
          tenantId: input.home.tenantId,
          homeId: input.home.homeId,
          version: nextVersion,
          state: "active",
          createdAt: input.now,
        },
        labels,
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async #getActiveCatalogTx(
    client: Queryable,
    home: TaxonomyHomeKey,
  ): Promise<TaxonomyCatalogSnapshot | null> {
    const versionResult = await client.query<VersionRow>(
      `SELECT *
       FROM taxonomy_versions
       WHERE tenant_id = $1
         AND home_id = $2
         AND state = 'active'
       LIMIT 1`,
      [home.tenantId, home.homeId],
    );
    const versionRow = versionResult.rows[0];
    if (!versionRow) {
      return null;
    }
    const labelsResult = await client.query<LabelRow>(
      `SELECT *
       FROM taxonomy_labels
       WHERE taxonomy_version_id = $1
       ORDER BY label_key`,
      [versionRow.taxonomy_version_id],
    );
    return {
      home,
      version: mapVersion(versionRow),
      labels: labelsResult.rows.map(mapLabel),
    };
  }
}
