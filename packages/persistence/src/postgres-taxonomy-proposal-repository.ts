import { randomUUID } from "node:crypto";
import {
  isOpenProposal,
  type TaxonomyHomeKey,
  type TaxonomyProposalRecord,
  type TaxonomyProposalRepository,
  type TaxonomyProposalUpdate,
} from "@alterock/domain";
import type { Pool } from "pg";

type Detail = Pick<
  TaxonomyProposalRecord,
  | "attempts"
  | "baseVersionId"
  | "inquiryCount"
  | "changes"
  | "appliedChangeIds"
  | "model"
  | "error"
>;

type ProposalRow = {
  proposal_id: string;
  tenant_id: string;
  home_id: string;
  state: TaxonomyProposalRecord["state"];
  version: number;
  lease_until: Date | string | null;
  detail: Detail | string;
  created_by: string;
  decided_by: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

const toIso = (value: Date | string) => new Date(value).toISOString();

function mapRow(row: ProposalRow): TaxonomyProposalRecord {
  const detail =
    typeof row.detail === "string" ? (JSON.parse(row.detail) as Detail) : row.detail;
  return {
    ...detail,
    proposalId: row.proposal_id,
    home: { tenantId: row.tenant_id, homeId: row.home_id },
    state: row.state,
    version: Number(row.version),
    leaseUntil: row.lease_until ? toIso(row.lease_until) : undefined,
    createdBy: row.created_by,
    decidedBy: row.decided_by ?? undefined,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

const openKey = (home: TaxonomyHomeKey) =>
  JSON.stringify([home.tenantId, home.homeId]);

export class PostgresTaxonomyProposalRepository
  implements TaxonomyProposalRepository
{
  constructor(private readonly pool: Pool) {}

  async #one(sql: string, values: unknown[]): Promise<TaxonomyProposalRecord | null> {
    const result = await this.pool.query<ProposalRow>(sql, values);
    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async createProposal(input: {
    home: TaxonomyHomeKey;
    createdBy: string;
    now: string;
  }) {
    const detail: Detail = {
      attempts: 0,
      inquiryCount: 0,
      changes: [],
      appliedChangeIds: [],
    };
    try {
      const created = await this.#one(
        `INSERT INTO taxonomy_proposals (
           proposal_id, tenant_id, home_id, open_key, state, version,
           detail, created_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,'queued',1,$5::jsonb,$6,$7::timestamptz,$7::timestamptz)
         RETURNING *`,
        [
          randomUUID(),
          input.home.tenantId,
          input.home.homeId,
          openKey(input.home),
          JSON.stringify(detail),
          input.createdBy,
          input.now,
        ],
      );
      return { outcome: "created" as const, proposal: created! };
    } catch (error) {
      if ((error as { code?: string }).code !== "23505") {
        throw error;
      }
    }
    const open = await this.#one(
      `SELECT * FROM taxonomy_proposals WHERE open_key = $1`,
      [openKey(input.home)],
    );
    if (!open) {
      throw new Error("the open proposal was closed meanwhile; try again");
    }
    return { outcome: "existing" as const, proposal: open };
  }

  getProposal(proposalId: string) {
    return this.#one(`SELECT * FROM taxonomy_proposals WHERE proposal_id = $1`, [
      proposalId,
    ]);
  }

  getLatestProposal(home: TaxonomyHomeKey) {
    return this.#one(
      `SELECT * FROM taxonomy_proposals
       WHERE tenant_id = $1 AND home_id = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [home.tenantId, home.homeId],
    );
  }

  findWaitingProposal(now: string) {
    return this.#one(
      `SELECT * FROM taxonomy_proposals
       WHERE state = 'queued'
          OR (state = 'running' AND lease_until <= $1::timestamptz)
       ORDER BY created_at
       LIMIT 1`,
      [now],
    );
  }

  async updateProposal(input: {
    proposalId: string;
    fromVersion: number;
    update: TaxonomyProposalUpdate;
    now: string;
  }) {
    const current = await this.getProposal(input.proposalId);
    if (!current || current.version !== input.fromVersion) {
      return null;
    }
    const next = { ...current, ...input.update };
    const detail: Detail = {
      attempts: next.attempts,
      baseVersionId: next.baseVersionId,
      inquiryCount: next.inquiryCount,
      changes: next.changes,
      appliedChangeIds: next.appliedChangeIds,
      model: next.model,
      error: next.error,
    };
    return this.#one(
      `UPDATE taxonomy_proposals
       SET state = $3, version = version + 1, open_key = $4,
           lease_until = $5::timestamptz, detail = $6::jsonb,
           decided_by = $7, updated_at = $8::timestamptz
       WHERE proposal_id = $1 AND version = $2
       RETURNING *`,
      [
        input.proposalId,
        input.fromVersion,
        next.state,
        isOpenProposal(next.state) ? openKey(next.home) : null,
        next.leaseUntil ?? null,
        JSON.stringify(detail),
        next.decidedBy ?? null,
        input.now,
      ],
    );
  }
}
