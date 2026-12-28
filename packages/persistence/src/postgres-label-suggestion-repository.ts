import type {
  DocumentVector,
  LabelCandidate,
  LabelSuggestionRecord,
  LabelSuggestionRepository,
  PendingInquiry,
} from "@alterock/domain";
import type { Pool } from "pg";

const toIso = (value: Date | string) =>
  value instanceof Date ? value.toISOString() : value;

const parse = <T>(value: unknown): T =>
  (typeof value === "string" ? JSON.parse(value) : value) as T;

export class PostgresLabelSuggestionRepository implements LabelSuggestionRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * Times come back in whole milliseconds. Comparing them exactly would ask the AI
   * again every minute for a row that was written with a finer one.
   */
  async listPending(input: { model: string; limit: number }): Promise<PendingInquiry[]> {
    const { rows } = await this.pool.query<{
      inquiry_id: string;
      tenant_id: string;
      product_ids: unknown;
      title: string;
      body: string;
      labels: unknown;
      labels_at: Date | string;
    }>(
      `SELECT i.inquiry_id, i.tenant_id, i.product_ids, i.title, i.body, i.labels,
              COALESCE(i.updated_at, i.created_at) AS labels_at
       FROM inquiries i
       LEFT JOIN label_suggestions s
         ON s.inquiry_id = i.inquiry_id
        AND s.model = $1
        AND s.labels_at > COALESCE(i.updated_at, i.created_at) - INTERVAL '1 millisecond'
       WHERE i.label_confirmation_status = 'proposed'
         AND s.suggestion_id IS NULL
       ORDER BY COALESCE(i.updated_at, i.created_at) DESC
       LIMIT $2`,
      [input.model, input.limit],
    );
    return rows.map((row) => ({
      inquiryId: row.inquiry_id,
      tenantId: row.tenant_id,
      productIds: parse<string[]>(row.product_ids),
      title: row.title,
      body: row.body,
      labelKeys: parse<Array<{ labelKey: string }>>(row.labels).map(
        ({ labelKey }) => labelKey,
      ),
      labelsAt: toIso(row.labels_at),
    }));
  }

  async saveSuggestion(record: LabelSuggestionRecord): Promise<void> {
    await this.pool.query(
      `INSERT INTO label_suggestions (
         suggestion_id, inquiry_id, tenant_id, home_id, model, proposed, candidates,
         labels_at, created_at
       ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::timestamptz,$9::timestamptz)
       ON CONFLICT (inquiry_id, model, labels_at) DO NOTHING`,
      [
        record.suggestionId,
        record.inquiryId,
        record.tenantId,
        record.homeId,
        record.model,
        JSON.stringify(record.proposed),
        JSON.stringify(record.candidates),
        record.labelsAt,
        record.createdAt,
      ],
    );
  }

  async listSuggestions(home: {
    tenantId: string;
    homeId: string;
  }): Promise<LabelSuggestionRecord[]> {
    const { rows } = await this.pool.query<{
      suggestion_id: string;
      inquiry_id: string;
      tenant_id: string;
      home_id: string;
      model: string;
      proposed: unknown;
      candidates: unknown;
      labels_at: Date | string;
      created_at: Date | string;
    }>(
      `SELECT * FROM label_suggestions
       WHERE tenant_id = $1 AND home_id = $2
       ORDER BY created_at`,
      [home.tenantId, home.homeId],
    );
    return rows.map((row) => ({
      suggestionId: row.suggestion_id,
      inquiryId: row.inquiry_id,
      tenantId: row.tenant_id,
      homeId: row.home_id,
      model: row.model,
      proposed: parse<string[]>(row.proposed),
      candidates: parse<LabelCandidate[]>(row.candidates),
      labelsAt: toIso(row.labels_at),
      createdAt: toIso(row.created_at),
    }));
  }

  async listVectors(home: {
    tenantId: string;
    homeId: string;
  }): Promise<DocumentVector[]> {
    const { rows } = await this.pool.query<{
      document_id: string;
      model: string;
      text_hash: string;
      embedding: number[] | null;
    }>(
      `SELECT v.document_id, v.model, v.text_hash, v.embedding
       FROM knowledge_document_vectors v
       JOIN knowledge_documents d ON d.document_id = v.document_id
       WHERE d.tenant_id = $1 AND d.home_id = $2`,
      [home.tenantId, home.homeId],
    );
    return rows.map((row) => ({
      documentId: row.document_id,
      model: row.model,
      textHash: row.text_hash,
      embedding: row.embedding,
    }));
  }

  async saveVectors(vectors: DocumentVector[], now: string): Promise<void> {
    for (const vector of vectors) {
      await this.pool.query(
        `INSERT INTO knowledge_document_vectors (
           document_id, model, text_hash, embedding, updated_at
         )
         SELECT document_id, $2::text, $3::text, $4::real[], $5::timestamptz
         FROM knowledge_documents WHERE document_id = $1::uuid
         ON CONFLICT (document_id) DO UPDATE
         SET model = EXCLUDED.model,
             text_hash = EXCLUDED.text_hash,
             embedding = EXCLUDED.embedding,
             updated_at = EXCLUDED.updated_at`,
        [vector.documentId, vector.model, vector.textHash, vector.embedding, now],
      );
    }
  }

  async deleteVectors(documentIds: string[]): Promise<void> {
    for (const documentId of documentIds) {
      await this.pool.query(
        `DELETE FROM knowledge_document_vectors WHERE document_id = $1`,
        [documentId],
      );
    }
  }
}
