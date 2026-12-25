import { randomUUID } from "node:crypto";
import {
  isOpenProposal,
  type TaxonomyProposalRecord,
  type TaxonomyProposalRepository,
  type TaxonomyProposalUpdate,
} from "./proposal-types.js";
import { taxonomyNaturalKey, type TaxonomyHomeKey } from "./types.js";

export class InMemoryTaxonomyProposalRepository
  implements TaxonomyProposalRepository
{
  readonly proposals = new Map<string, TaxonomyProposalRecord>();

  #ofHome(home: TaxonomyHomeKey): TaxonomyProposalRecord[] {
    return [...this.proposals.values()].filter(
      (item) => taxonomyNaturalKey(item.home) === taxonomyNaturalKey(home),
    );
  }

  async createProposal(input: {
    home: TaxonomyHomeKey;
    createdBy: string;
    now: string;
  }) {
    const open = this.#ofHome(input.home).find((item) => isOpenProposal(item.state));
    if (open) {
      return { outcome: "existing" as const, proposal: structuredClone(open) };
    }
    const proposal: TaxonomyProposalRecord = {
      proposalId: randomUUID(),
      home: { ...input.home },
      state: "queued",
      version: 1,
      attempts: 0,
      inquiryCount: 0,
      changes: [],
      appliedChangeIds: [],
      createdBy: input.createdBy,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.proposals.set(proposal.proposalId, proposal);
    return { outcome: "created" as const, proposal: structuredClone(proposal) };
  }

  async getProposal(proposalId: string) {
    return structuredClone(this.proposals.get(proposalId) ?? null);
  }

  async getLatestProposal(home: TaxonomyHomeKey) {
    // Insertion order is creation order.
    return structuredClone(this.#ofHome(home).at(-1) ?? null);
  }

  async findWaitingProposal(now: string) {
    const waiting = [...this.proposals.values()].find(
      (item) =>
        item.state === "queued" ||
        (item.state === "running" && (item.leaseUntil ?? "") <= now),
    );
    return structuredClone(waiting ?? null);
  }

  async updateProposal(input: {
    proposalId: string;
    fromVersion: number;
    update: TaxonomyProposalUpdate;
    now: string;
  }) {
    const current = this.proposals.get(input.proposalId);
    if (!current || current.version !== input.fromVersion) {
      return null;
    }
    const next: TaxonomyProposalRecord = {
      ...current,
      ...structuredClone(input.update),
      version: current.version + 1,
      updatedAt: input.now,
    };
    this.proposals.set(next.proposalId, next);
    return structuredClone(next);
  }
}
