import type { TaxonomyHomeKey } from "./types.js";

/** How many records already use the label that would change. */
export type TaxonomyChangeImpact = { inquiries: number; documents: number };

type ChangeBase = {
  changeId: string;
  reason: string;
  /** Inquiries that led to this change. */
  exampleInquiryIds: string[];
  impact: TaxonomyChangeImpact;
};

export type TaxonomyChange =
  | (ChangeBase & {
      kind: "add";
      key: string;
      displayName: string;
      aliases: string[];
      matchHints: string[];
    })
  | (ChangeBase & { kind: "alias"; key: string; aliases: string[] })
  | (ChangeBase & { kind: "merge"; key: string; intoKey: string })
  | (ChangeBase & { kind: "deprecate"; key: string });

export type TaxonomyProposalState =
  | "queued"
  | "running"
  | "ready"
  | "failed"
  | "applied"
  | "dismissed";

export type TaxonomyProposalRecord = {
  proposalId: string;
  home: TaxonomyHomeKey;
  state: TaxonomyProposalState;
  /** Bumped on every write; guards against two people or workers at once. */
  version: number;
  attempts: number;
  leaseUntil?: string;
  /** The label list the AI looked at. Applying needs it to be still active. */
  baseVersionId?: string;
  inquiryCount: number;
  changes: TaxonomyChange[];
  appliedChangeIds: string[];
  model?: string;
  error?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  decidedBy?: string;
};

export type TaxonomyProposalUpdate = Partial<
  Pick<
    TaxonomyProposalRecord,
    | "state"
    | "leaseUntil"
    | "attempts"
    | "baseVersionId"
    | "inquiryCount"
    | "changes"
    | "appliedChangeIds"
    | "model"
    | "error"
    | "decidedBy"
  >
>;

export type TaxonomyProposalRepository = {
  /** Only one open proposal per home; returns that one when it exists. */
  createProposal(input: {
    home: TaxonomyHomeKey;
    createdBy: string;
    now: string;
  }): Promise<{ outcome: "created" | "existing"; proposal: TaxonomyProposalRecord }>;
  getProposal(proposalId: string): Promise<TaxonomyProposalRecord | null>;
  getLatestProposal(home: TaxonomyHomeKey): Promise<TaxonomyProposalRecord | null>;
  /** Oldest one waiting, or left behind by a worker that stopped. */
  findWaitingProposal(now: string): Promise<TaxonomyProposalRecord | null>;
  /** Null when someone else changed it first. */
  updateProposal(input: {
    proposalId: string;
    fromVersion: number;
    update: TaxonomyProposalUpdate;
    now: string;
  }): Promise<TaxonomyProposalRecord | null>;
};

export function isOpenProposal(state: TaxonomyProposalState): boolean {
  return state === "queued" || state === "running" || state === "ready";
}
