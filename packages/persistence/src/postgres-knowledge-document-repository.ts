import { randomUUID } from "node:crypto";
import type {
  KnowledgeDocumentRecord,
  KnowledgeDocumentRepository,
  KnowledgeDocumentSource,
  KnowledgeShareScope,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";

type DocumentRow = {
  document_id: string;
  natural_key: string;
  tenant_id: string;
  home_id: string;
  generation_id: string;
  title: string;
  body: string;
  label_keys: unknown;
  share_scope: KnowledgeShareScope;
  sensitivity: KnowledgeDocumentRecord["sensitivity"];
  source: unknown;
  created_at: Date | string;
  updated_at: Date | string;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function parseStringArray(value: unknown): string[] {
  const raw = typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  return Array.isArray(raw) ? raw.map(String) : [];
}

function parseSource(value: unknown): KnowledgeDocumentSource {
  const raw =
    typeof value === "string" ? (JSON.parse(value) as unknown) : value;
  if (!raw || typeof raw !== "object") {
    return { type: "manual" };
  }
  const source = raw as Partial<KnowledgeDocumentSource>;
  return {
    type: (source.type as KnowledgeDocumentSource["type"]) ?? "manual",
    externalId: source.externalId,
    url: source.url,
    title: source.title,
  };
}

function mapDocument(row: DocumentRow): KnowledgeDocumentRecord {
  return {
    documentId: row.document_id,
    naturalKey: row.natural_key,
    tenantId: row.tenant_id,
    homeId: row.home_id,
    generationId: row.generation_id,
    title: row.title,
    body: row.body,
    labelKeys: parseStringArray(row.label_keys),
    shareScope: row.share_scope,
    sensitivity: row.sensitivity,
    source: parseSource(row.source),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class PostgresKnowledgeDocumentRepository
  implements KnowledgeDocumentRepository
{
  /** Pass a client to take part in its transaction. */
  constructor(private readonly pool: Pick<Pool | PoolClient, "query">) {}

  async getByNaturalKey(
    naturalKey: string,
  ): Promise<KnowledgeDocumentRecord | null> {
    const result = await this.pool.query<DocumentRow>(
      `SELECT * FROM knowledge_documents WHERE natural_key = $1`,
      [naturalKey],
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  }

  async getById(documentId: string): Promise<KnowledgeDocumentRecord | null> {
    const result = await this.pool.query<DocumentRow>(
      `SELECT * FROM knowledge_documents WHERE document_id = $1`,
      [documentId],
    );
    return result.rows[0] ? mapDocument(result.rows[0]) : null;
  }

  async upsertDocument(input: {
    naturalKey: string;
    tenantId: string;
    homeId: string;
    generationId: string;
    title: string;
    body: string;
    labelKeys: string[];
    shareScope: KnowledgeShareScope;
    sensitivity: KnowledgeDocumentRecord["sensitivity"];
    source: KnowledgeDocumentSource;
    now: string;
  }): Promise<{ outcome: "created" | "updated"; document: KnowledgeDocumentRecord }> {
    const existing = await this.getByNaturalKey(input.naturalKey);
    if (existing) {
      const updated = await this.pool.query<DocumentRow>(
        `UPDATE knowledge_documents
         SET title = $2,
             body = $3,
             label_keys = $4::jsonb,
             share_scope = $5,
             sensitivity = $6,
             source = $7::jsonb,
             home_id = $8,
             generation_id = $9,
             updated_at = $10::timestamptz
         WHERE natural_key = $1
         RETURNING *`,
        [
          input.naturalKey,
          input.title,
          input.body,
          JSON.stringify(input.labelKeys),
          input.shareScope,
          input.sensitivity,
          JSON.stringify(input.source),
          input.homeId,
          input.generationId,
          input.now,
        ],
      );
      return { outcome: "updated", document: mapDocument(updated.rows[0]!) };
    }

    const documentId = randomUUID();
    const inserted = await this.pool.query<DocumentRow>(
      `INSERT INTO knowledge_documents (
         document_id, natural_key, tenant_id, home_id, generation_id, title, body,
         label_keys, share_scope, sensitivity, source, created_at, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11::jsonb,$12::timestamptz,$13::timestamptz
       )
       RETURNING *`,
      [
        documentId,
        input.naturalKey,
        input.tenantId,
        input.homeId,
        input.generationId,
        input.title,
        input.body,
        JSON.stringify(input.labelKeys),
        input.shareScope,
        input.sensitivity,
        JSON.stringify(input.source),
        input.now,
        input.now,
      ],
    );
    return { outcome: "created", document: mapDocument(inserted.rows[0]!) };
  }

  async deleteByNaturalKey(naturalKey: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM knowledge_documents WHERE natural_key = $1`,
      [naturalKey],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listVisibleDocuments(input: {
    tenantId: string;
    homeId?: string;
    generationId: string;
  }): Promise<KnowledgeDocumentRecord[]> {
    const result = input.homeId
      ? await this.pool.query<DocumentRow>(
          `SELECT *
           FROM knowledge_documents
           WHERE tenant_id = $1
             AND home_id = $2
             AND generation_id = $3
           ORDER BY title`,
          [input.tenantId, input.homeId, input.generationId],
        )
      : await this.pool.query<DocumentRow>(
          `SELECT *
           FROM knowledge_documents
           WHERE tenant_id = $1
             AND generation_id = $2
           ORDER BY title`,
          [input.tenantId, input.generationId],
        );
    return result.rows.map(mapDocument);
  }
}
