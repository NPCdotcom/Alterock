import { randomUUID } from "node:crypto";
import {
  isOpenLabelDocument,
  type LabelDocumentRecord,
  type LabelDocumentRepository,
  type LabelDocumentUpdate,
  type ReceivedMaterial,
  type ReferenceAnswer,
  type TaxonomyHomeKey,
} from "@alterock/domain";
import type { Pool, PoolClient } from "pg";
import { PostgresKnowledgeDocumentRepository } from "./postgres-knowledge-document-repository.js";

type Detail = Omit<
  LabelDocumentRecord,
  | "documentId"
  | "home"
  | "labelKey"
  | "state"
  | "version"
  | "leaseUntil"
  | "createdBy"
  | "createdAt"
  | "updatedAt"
>;

type Row = {
  document_id: string;
  tenant_id: string;
  home_id: string;
  label_key: string;
  state: LabelDocumentRecord["state"];
  version: number;
  lease_until: Date | string | null;
  detail: Detail | string;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
};

type Queryable = Pick<Pool | PoolClient, "query">;

const toIso = (value: Date | string) => new Date(value).toISOString();

const labelKeyOf = (home: TaxonomyHomeKey, labelKey: string) =>
  JSON.stringify([home.tenantId, home.homeId, labelKey]);

const isUniqueViolation = (error: unknown) =>
  (error as { code?: string }).code === "23505";

function mapRow(row: Row): LabelDocumentRecord {
  const detail =
    typeof row.detail === "string" ? (JSON.parse(row.detail) as Detail) : row.detail;
  return {
    ...detail,
    documentId: row.document_id,
    home: { tenantId: row.tenant_id, homeId: row.home_id },
    labelKey: row.label_key,
    state: row.state,
    version: Number(row.version),
    leaseUntil: row.lease_until ? toIso(row.lease_until) : undefined,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

async function one(
  client: Queryable,
  sql: string,
  values: unknown[],
): Promise<LabelDocumentRecord | null> {
  const result = await client.query<Row>(sql, values);
  return result.rows[0] ? mapRow(result.rows[0]) : null;
}

async function write(
  client: Queryable,
  input: {
    documentId: string;
    fromVersion: number;
    update: LabelDocumentUpdate;
    now: string;
  },
): Promise<LabelDocumentRecord | null> {
  const current = await one(
    client,
    `SELECT * FROM label_documents WHERE document_id = $1`,
    [input.documentId],
  );
  if (!current || current.version !== input.fromVersion) {
    return null;
  }
  const {
    documentId,
    home,
    labelKey,
    state,
    version: _version,
    leaseUntil,
    createdBy: _createdBy,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    ...detail
  } = { ...current, ...input.update };
  const key = labelKeyOf(home, labelKey);
  return one(
    client,
    `UPDATE label_documents
     SET state = $3, version = version + 1, open_key = $4, published_key = $5,
         lease_until = $6::timestamptz, detail = $7::jsonb,
         updated_at = $8::timestamptz
     WHERE document_id = $1 AND version = $2
     RETURNING *`,
    [
      documentId,
      input.fromVersion,
      state,
      isOpenLabelDocument(state) ? key : null,
      state === "published" ? key : null,
      leaseUntil ?? null,
      JSON.stringify(detail satisfies Detail),
      input.now,
    ],
  );
}

export class PostgresLabelDocumentRepository implements LabelDocumentRepository {
  constructor(private readonly pool: Pool) {}

  async createDocument(input: Parameters<LabelDocumentRepository["createDocument"]>[0]) {
    const { home, labelKey, createdBy, now } = input;
    const detail: Detail = {
      attempts: 0,
      include: input.include,
      excludedInquiryIds: input.excludedInquiryIds,
      receivedIds: input.receivedIds,
      questions: [],
      materials: [],
      notes: [],
      published: [],
      events: [{ action: "requested", actor: createdBy, at: now }],
    };
    const key = labelKeyOf(home, labelKey);
    try {
      const document = await one(
        this.pool,
        `INSERT INTO label_documents (
           document_id, tenant_id, home_id, label_key, open_key, state, version,
           detail, created_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,'queued',1,$6::jsonb,$7,$8::timestamptz,$8::timestamptz)
         RETURNING *`,
        [
          randomUUID(),
          home.tenantId,
          home.homeId,
          labelKey,
          key,
          JSON.stringify(detail),
          createdBy,
          now,
        ],
      );
      return { outcome: "created" as const, document: document! };
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    const open = await one(
      this.pool,
      `SELECT * FROM label_documents WHERE open_key = $1`,
      [key],
    );
    if (!open) {
      throw new Error("the open document was closed meanwhile; try again");
    }
    return { outcome: "existing" as const, document: open };
  }

  async getDocument(documentId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(documentId)) return null;
    return one(this.pool, `SELECT * FROM label_documents WHERE document_id = $1`, [
      documentId,
    ]);
  }

  async listDocuments(home: TaxonomyHomeKey) {
    const result = await this.pool.query<Row>(
      `SELECT * FROM label_documents
       WHERE tenant_id = $1 AND home_id = $2
       ORDER BY created_at DESC`,
      [home.tenantId, home.homeId],
    );
    return result.rows.map(mapRow);
  }

  findWaitingDocument(now: string) {
    return one(
      this.pool,
      `SELECT * FROM label_documents
       WHERE state = 'queued'
          OR (state = 'running' AND lease_until <= $1::timestamptz)
       ORDER BY created_at
       LIMIT 1`,
      [now],
    );
  }

  findDocumentToCheck(before: string) {
    return one(
      this.pool,
      `SELECT * FROM label_documents
       WHERE state = 'published'
         AND COALESCE(detail->'sourceCheck'->>'at', '') < $1
       ORDER BY created_at
       LIMIT 1`,
      [before],
    );
  }

  updateDocument(input: Parameters<LabelDocumentRepository["updateDocument"]>[0]) {
    return write(this.pool, input);
  }

  async switchPublished(input: Parameters<LabelDocumentRepository["switchPublished"]>[0]) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // The old one first: only one row may hold published_key.
      for (const step of [input.retire, input.publish]) {
        if (step && !(await write(client, { ...step, now: input.now }))) {
          await client.query("ROLLBACK");
          return false;
        }
      }
      const documents = new PostgresKnowledgeDocumentRepository(client);
      for (const key of input.removeNaturalKeys) {
        await documents.deleteByNaturalKey(key);
      }
      for (const document of input.add) {
        await documents.upsertDocument({ ...document, now: input.now });
      }
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      if (isUniqueViolation(error)) return false;
      throw error;
    } finally {
      client.release();
    }
  }

  async saveReceivedMaterial(input: Omit<ReceivedMaterial, "materialId">) {
    const material = { ...input, materialId: randomUUID() };
    await this.pool.query(
      `INSERT INTO received_materials (
         material_id, tenant_id, home_id, title, body, given_by, given_on, saved_by, saved_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz)`,
      [
        material.materialId,
        input.home.tenantId,
        input.home.homeId,
        input.title,
        input.body,
        input.givenBy,
        input.givenOn,
        input.savedBy,
        input.savedAt,
      ],
    );
    return material;
  }

  async listReceivedMaterials(home: TaxonomyHomeKey): Promise<ReceivedMaterial[]> {
    const result = await this.pool.query<{
      material_id: string;
      title: string;
      body: string;
      given_by: string;
      given_on: string;
      saved_by: string;
      saved_at: Date | string;
    }>(
      `SELECT * FROM received_materials
       WHERE tenant_id = $1 AND home_id = $2
       ORDER BY saved_at DESC`,
      [home.tenantId, home.homeId],
    );
    return result.rows.map((row) => ({
      materialId: row.material_id,
      home: { tenantId: home.tenantId, homeId: home.homeId },
      title: row.title,
      body: row.body,
      givenBy: row.given_by,
      givenOn: row.given_on,
      savedBy: row.saved_by,
      savedAt: toIso(row.saved_at),
    }));
  }

  async deleteReceivedMaterial(materialId: string) {
    await this.pool.query(`DELETE FROM received_materials WHERE material_id = $1`, [
      materialId,
    ]);
  }

  async saveReferenceAnswers(
    input: Parameters<LabelDocumentRepository["saveReferenceAnswers"]>[0],
  ) {
    // One statement may not update the same row twice, so the last answer wins here.
    const answers = new Map(
      input.answers.map(({ inquiryId, answer }) => [inquiryId, answer]),
    );
    if (answers.size === 0) return;
    const { tenantId, homeId } = input.home;
    const params: unknown[] = [tenantId, homeId, input.actor, input.now];
    const p = (value: unknown) => `$${params.push(value)}`;
    const rows = [...answers].map(
      ([inquiryId, answer]) =>
        `(${p(inquiryId)}, $1, $2, ${p(answer)}, $3, $4::timestamptz)`,
    );
    await this.pool.query(
      `INSERT INTO reference_answers (
         inquiry_id, tenant_id, home_id, answer, saved_by, updated_at
       ) VALUES ${rows.join(",")}
       ON CONFLICT (inquiry_id) DO UPDATE
       SET answer = EXCLUDED.answer, saved_by = EXCLUDED.saved_by,
           updated_at = EXCLUDED.updated_at`,
      params,
    );
  }

  async listReferenceAnswers(home: TaxonomyHomeKey): Promise<ReferenceAnswer[]> {
    const result = await this.pool.query<{ inquiry_id: string; answer: string }>(
      `SELECT inquiry_id, answer FROM reference_answers
       WHERE tenant_id = $1 AND home_id = $2`,
      [home.tenantId, home.homeId],
    );
    return result.rows.map((row) => ({ inquiryId: row.inquiry_id, answer: row.answer }));
  }
}
