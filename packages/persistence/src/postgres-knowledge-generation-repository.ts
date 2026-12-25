import type {
  KnowledgeGenerationKind,
  KnowledgeGenerationRecord,
  KnowledgeGenerationRepository,
  KnowledgeGenerationState,
  KnowledgeHomeKey,
} from "@alterock/domain";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

type GenerationRow = {
  generation_id: string;
  tenant_id: string;
  home_id: string;
  kind: KnowledgeGenerationKind;
  version: number;
  state: KnowledgeGenerationState;
  created_at: Date | string;
  updated_at: Date | string;
  activated_at: Date | string | null;
};

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapGeneration(row: GenerationRow): KnowledgeGenerationRecord {
  return {
    generationId: row.generation_id,
    tenantId: row.tenant_id,
    homeId: row.home_id,
    kind: row.kind,
    version: Number(row.version),
    state: row.state,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    activatedAt: row.activated_at ? toIso(row.activated_at) : undefined,
  };
}

export class PostgresKnowledgeGenerationRepository
  implements KnowledgeGenerationRepository
{
  constructor(private readonly pool: Pool) {}

  async getActiveGeneration(
    home: KnowledgeHomeKey,
    kind: KnowledgeGenerationKind = "label_index",
  ): Promise<KnowledgeGenerationRecord | null> {
    const result = await this.pool.query<GenerationRow>(
      `SELECT *
       FROM knowledge_generations
       WHERE tenant_id = $1 AND home_id = $2 AND kind = $3 AND state = 'active'
       LIMIT 1`,
      [home.tenantId, home.homeId, kind],
    );
    return result.rows[0] ? mapGeneration(result.rows[0]) : null;
  }

  async getGeneration(
    generationId: string,
  ): Promise<KnowledgeGenerationRecord | null> {
    const result = await this.pool.query<GenerationRow>(
      `SELECT * FROM knowledge_generations WHERE generation_id = $1`,
      [generationId],
    );
    return result.rows[0] ? mapGeneration(result.rows[0]) : null;
  }

  async listGenerations(
    home: KnowledgeHomeKey,
    kind: KnowledgeGenerationKind = "label_index",
  ): Promise<KnowledgeGenerationRecord[]> {
    const result = await this.pool.query<GenerationRow>(
      `SELECT *
       FROM knowledge_generations
       WHERE tenant_id = $1 AND home_id = $2 AND kind = $3
       ORDER BY version DESC`,
      [home.tenantId, home.homeId, kind],
    );
    return result.rows.map(mapGeneration);
  }

  async createGeneration(input: {
    home: KnowledgeHomeKey;
    kind: KnowledgeGenerationKind;
    version: number;
    state: KnowledgeGenerationState;
    now: string;
    activatedAt?: string;
  }): Promise<KnowledgeGenerationRecord> {
    const generationId = randomUUID();
    const result = await this.pool.query<GenerationRow>(
      `INSERT INTO knowledge_generations (
         generation_id, tenant_id, home_id, kind, version, state,
         created_at, updated_at, activated_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7::timestamptz, $8::timestamptz, $9::timestamptz
       )
       RETURNING *`,
      [
        generationId,
        input.home.tenantId,
        input.home.homeId,
        input.kind,
        input.version,
        input.state,
        input.now,
        input.now,
        input.activatedAt ?? null,
      ],
    );
    return mapGeneration(result.rows[0]!);
  }

  async saveGeneration(input: {
    generation: KnowledgeGenerationRecord;
    expectedState: KnowledgeGenerationState;
  }): Promise<KnowledgeGenerationRecord | null> {
    const result = await this.pool.query<GenerationRow>(
      `UPDATE knowledge_generations
       SET state = $2,
           updated_at = $3::timestamptz,
           activated_at = $4::timestamptz
       WHERE generation_id = $1 AND state = $5
       RETURNING *`,
      [
        input.generation.generationId,
        input.generation.state,
        input.generation.updatedAt,
        input.generation.activatedAt ?? null,
        input.expectedState,
      ],
    );
    return result.rows[0] ? mapGeneration(result.rows[0]) : null;
  }

  async switchActiveGeneration(input: {
    fromGenerationId: string;
    toGenerationId: string;
    expectedToState: "draft" | "retired";
    now: string;
  }): Promise<KnowledgeGenerationRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Lock both rows first so a concurrent switch waits and then sees new states.
      const locked = await client.query<GenerationRow>(
        `SELECT * FROM knowledge_generations
         WHERE generation_id IN ($1, $2)
         ORDER BY generation_id
         FOR UPDATE`,
        [input.fromGenerationId, input.toGenerationId],
      );
      const states = new Map(
        locked.rows.map((item) => {
          const generation = mapGeneration(item);
          return [generation.generationId, generation.state] as const;
        }),
      );
      if (
        states.get(input.fromGenerationId) !== "active" ||
        states.get(input.toGenerationId) !== input.expectedToState
      ) {
        await client.query("ROLLBACK");
        return null;
      }
      await client.query(
        `UPDATE knowledge_generations
         SET state = 'retired', updated_at = $2::timestamptz
         WHERE generation_id = $1`,
        [input.fromGenerationId, input.now],
      );
      const activated = await client.query<GenerationRow>(
        `UPDATE knowledge_generations
         SET state = 'active',
             updated_at = $2::timestamptz,
             activated_at = $2::timestamptz
         WHERE generation_id = $1
         RETURNING *`,
        [input.toGenerationId, input.now],
      );
      const row = activated.rows[0]!;
      await client.query("COMMIT");
      return mapGeneration(row);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
