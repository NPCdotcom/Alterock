import type { InquiryRecord, IntakeWorkerRepository } from "../intake/types.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { ensureTaxonomyCatalog } from "./ensure-taxonomy-catalog.js";
import type {
  TaxonomyProposalRecord,
  TaxonomyProposalRepository,
} from "./proposal-types.js";
import {
  applyChangesToLabels,
  checkTaxonomyChanges,
} from "./review-taxonomy-changes.js";
import type { TaxonomyProposer } from "./taxonomy-proposer.js";
import type {
  TaxonomyCatalogSnapshot,
  TaxonomyHomeKey,
  TaxonomyRepository,
} from "./types.js";

const MAX_INQUIRIES = 100;
const MAX_BODY_CHARS = 600;
const LEASE_MS = 5 * 60_000;
/** A stopped worker is retried once; the AI is billed for every attempt. */
const MAX_ATTEMPTS = 2;

/** Inquiries that use this home's labels. */
export async function listHomeInquiries(
  home: TaxonomyHomeKey,
  repository: IntakeWorkerRepository,
): Promise<InquiryRecord[]> {
  const inquiries = await repository.listInquiries({ tenantId: home.tenantId });
  return inquiries.filter(
    (inquiry) => (inquiry.productIds[0] ?? "_company") === home.homeId,
  );
}

export type RunTaxonomyProposalResult =
  | { kind: "idle" }
  | { kind: "lost"; proposalId: string }
  | {
      kind: "ready" | "failed";
      proposal: TaxonomyProposalRecord;
      /** Suggestions left out by the checks, with the reason. */
      dropped?: string[];
    };

/** Worker step: takes one waiting proposal and fills it in. Labels stay as they are. */
export async function runNextTaxonomyProposal(input: {
  proposals: TaxonomyProposalRepository;
  taxonomy: TaxonomyRepository;
  inquiries: IntakeWorkerRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  proposer: TaxonomyProposer | null;
  clock?: () => string;
}): Promise<RunTaxonomyProposalResult> {
  const clock = input.clock ?? (() => new Date().toISOString());
  const startedAt = clock();
  const waiting = await input.proposals.findWaitingProposal(startedAt);
  if (!waiting) {
    return { kind: "idle" };
  }
  const { proposalId, home } = waiting;
  const giveUp = waiting.attempts >= MAX_ATTEMPTS;
  const claimed = await input.proposals.updateProposal({
    proposalId,
    fromVersion: waiting.version,
    update: giveUp
      ? { state: "failed", error: "worker stopped before finishing" }
      : {
          state: "running",
          attempts: waiting.attempts + 1,
          leaseUntil: new Date(Date.parse(startedAt) + LEASE_MS).toISOString(),
        },
    now: startedAt,
  });
  if (!claimed) {
    return { kind: "lost", proposalId };
  }
  if (giveUp) {
    return { kind: "failed", proposal: claimed };
  }

  const finish = async (
    update: Parameters<TaxonomyProposalRepository["updateProposal"]>[0]["update"],
  ): Promise<RunTaxonomyProposalResult> => {
    const proposal = await input.proposals.updateProposal({
      proposalId,
      fromVersion: claimed.version,
      update,
      now: clock(),
    });
    return proposal
      ? { kind: proposal.state === "ready" ? "ready" : "failed", proposal }
      : { kind: "lost", proposalId };
  };

  try {
    if (!input.proposer) {
      throw new Error("azure openai is not configured");
    }
    const [{ catalog }, all, generation] = await Promise.all([
      ensureTaxonomyCatalog({ home, repository: input.taxonomy }),
      listHomeInquiries(home, input.inquiries),
      input.generations.getActiveGeneration(home, "label_index"),
    ]);
    const inquiries = [...all]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, MAX_INQUIRIES);
    if (inquiries.length === 0) {
      throw new Error("no inquiries to learn from");
    }
    const documents = generation
      ? await input.documents.listVisibleDocuments({
          tenantId: home.tenantId,
          homeId: home.homeId,
          generationId: generation.generationId,
        })
      : [];
    const byRef = new Map(
      inquiries.map((inquiry, index) => [
        `Q${index + 1}`,
        {
          inquiryId: inquiry.inquiryId,
          text: `${inquiry.title}\n${inquiry.body}`,
        },
      ]),
    );
    const raw = await input.proposer.propose({
      labels: catalog.labels.filter((label) => label.status === "active"),
      inquiries: inquiries.map((inquiry, index) => ({
        ref: `Q${index + 1}`,
        title: inquiry.title,
        body: inquiry.body.slice(0, MAX_BODY_CHARS),
      })),
    });
    const { changes, dropped } = checkTaxonomyChanges({
      raw,
      labels: catalog.labels,
      inquiries: byRef,
      impactOf: (key) => ({
        inquiries: all.filter((inquiry) =>
          inquiry.labels.some((label) => label.labelKey === key),
        ).length,
        documents: documents.filter((document) => document.labelKeys.includes(key))
          .length,
      }),
    });
    const result = await finish({
      state: "ready",
      baseVersionId: catalog.version.taxonomyVersionId,
      inquiryCount: inquiries.length,
      changes,
      model: input.proposer.model,
    });
    return "proposal" in result ? { ...result, dropped } : result;
  } catch (error) {
    return finish({
      state: "failed",
      error: error instanceof Error ? error.message : "unknown error",
    });
  }
}

export type DecideTaxonomyProposalResult =
  | {
      kind: "applied";
      proposal: TaxonomyProposalRecord;
      catalog: TaxonomyCatalogSnapshot;
    }
  | { kind: "dismissed"; proposal: TaxonomyProposalRecord }
  | { kind: "not_found" }
  /** Labels or the proposal changed since it was shown. */
  | { kind: "conflict"; reason: string }
  | { kind: "rejected"; reason: string };

/** Applies only what a person selected, as one new version of the label list. */
export async function applyTaxonomyProposal(input: {
  proposalId: string;
  selected: Array<{ changeId: string; displayName?: string }>;
  actor: string;
  proposals: TaxonomyProposalRepository;
  taxonomy: TaxonomyRepository;
  now?: string;
}): Promise<DecideTaxonomyProposalResult> {
  const now = input.now ?? new Date().toISOString();
  const proposal = await input.proposals.getProposal(input.proposalId);
  if (!proposal) {
    return { kind: "not_found" };
  }
  if (proposal.state !== "ready") {
    return { kind: "conflict", reason: `proposal is already ${proposal.state}` };
  }
  const selected = new Map(input.selected.map((item) => [item.changeId, item]));
  if (
    selected.size === 0 ||
    [...selected.keys()].some(
      (id) => !proposal.changes.some((change) => change.changeId === id),
    )
  ) {
    return { kind: "rejected", reason: "select changes from this proposal" };
  }
  const catalog = await input.taxonomy.getActiveCatalog(proposal.home);
  if (!catalog || catalog.version.taxonomyVersionId !== proposal.baseVersionId) {
    return { kind: "conflict", reason: "labels changed after this proposal was made" };
  }
  const changes = proposal.changes.map((change) => {
    const displayName = selected.get(change.changeId)?.displayName?.trim();
    return change.kind === "add" && displayName ? { ...change, displayName } : change;
  });
  const result = applyChangesToLabels(
    catalog.labels,
    changes.filter((change) => selected.has(change.changeId)),
  );
  if ("error" in result) {
    return { kind: "rejected", reason: result.error };
  }
  // The version check inside decides when two people apply at the same time.
  const published = await input.taxonomy.publishSuccessorCatalog({
    home: proposal.home,
    fromVersionId: catalog.version.taxonomyVersionId,
    labels: result.drafts,
    now,
  });
  if (!published) {
    return { kind: "conflict", reason: "labels changed after this proposal was made" };
  }
  const decided = await input.proposals.updateProposal({
    proposalId: proposal.proposalId,
    fromVersion: proposal.version,
    update: {
      state: "applied",
      changes,
      appliedChangeIds: [...selected.keys()],
      decidedBy: input.actor,
    },
    now,
  });
  return { kind: "applied", proposal: decided ?? proposal, catalog: published };
}

export async function dismissTaxonomyProposal(input: {
  proposalId: string;
  actor: string;
  proposals: TaxonomyProposalRepository;
  now?: string;
}): Promise<DecideTaxonomyProposalResult> {
  const proposal = await input.proposals.getProposal(input.proposalId);
  if (!proposal) {
    return { kind: "not_found" };
  }
  if (proposal.state === "dismissed") {
    return { kind: "dismissed", proposal };
  }
  const decided =
    proposal.state === "ready"
      ? await input.proposals.updateProposal({
          proposalId: proposal.proposalId,
          fromVersion: proposal.version,
          update: { state: "dismissed", decidedBy: input.actor },
          now: input.now ?? new Date().toISOString(),
        })
      : null;
  return decided
    ? { kind: "dismissed", proposal: decided }
    : { kind: "conflict", reason: `proposal is already ${proposal.state}` };
}
