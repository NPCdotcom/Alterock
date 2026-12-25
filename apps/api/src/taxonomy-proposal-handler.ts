import {
  ApplyTaxonomyProposalRequestSchema,
  ClassifyImportedResponseSchema,
  ImportInquiriesRequestSchema,
  ImportInquiriesResponseSchema,
  TaxonomyHomeQuerySchema,
  TaxonomyProposalResponseSchema,
  type ClassifyImportedResponse,
  type ImportInquiriesResponse,
  type TaxonomyProposalResponse,
} from "@alterock/contracts";
import {
  applyTaxonomyProposal,
  dismissTaxonomyProposal,
  importInquiries,
  listHomeInquiries,
  type DecideTaxonomyProposalResult,
  type IntakeWorkerRepository,
  type LabelDocumentRepository,
  type TaxonomyHomeKey,
  type TaxonomyProposalRecord,
  type TaxonomyProposalRepository,
  type TaxonomyRepository,
  type TenantProductCatalogRepository,
} from "@alterock/domain";
import { randomUUID } from "node:crypto";

export type TaxonomyProposalDeps = {
  taxonomy: TaxonomyRepository;
  proposals: TaxonomyProposalRepository;
  inquiries: IntakeWorkerRepository;
  catalog: TenantProductCatalogRepository;
  labelDocuments: LabelDocumentRepository;
  defaultTenantId: string;
  companyGithubRepository: string;
  now?: string;
};

type ErrorStatus = 400 | 404 | 409;
type Result<T, S extends number = 200> = Promise<
  | { status: S; body: T }
  | {
      status: ErrorStatus;
      body: { error: string; category: string; message: string };
    }
>;

const ERROR_NAME: Record<ErrorStatus, string> = {
  400: "invalid_input",
  404: "not_found",
  409: "conflict",
};

function fail(status: ErrorStatus, message: string) {
  const error = ERROR_NAME[status];
  return { status, body: { error, category: error, message } };
}

function homeOf(
  input: { tenantId?: string; homeId: string },
  deps: TaxonomyProposalDeps,
): TaxonomyHomeKey {
  return { tenantId: input.tenantId ?? deps.defaultTenantId, homeId: input.homeId };
}

async function toView(
  home: TaxonomyHomeKey,
  proposal: TaxonomyProposalRecord | null,
  deps: TaxonomyProposalDeps,
): Promise<TaxonomyProposalResponse> {
  const inquiries = await listHomeInquiries(home, deps.inquiries);
  const titleById = new Map(
    inquiries.map(({ inquiryId, title }) => [inquiryId, title]),
  );
  return TaxonomyProposalResponseSchema.parse({
    ...home,
    inquiryCount: inquiries.length,
    unlabeledCount: inquiries.filter(
      (inquiry) => inquiry.classificationStatus === "pending",
    ).length,
    proposal: proposal && {
      ...proposal,
      changes: proposal.changes.map(({ exampleInquiryIds, ...change }) => ({
        ...change,
        examples: exampleInquiryIds
          .map((id) => titleById.get(id))
          .filter((title) => title !== undefined),
      })),
    },
  });
}

export async function handleGetTaxonomyProposal(
  query: unknown,
  deps: TaxonomyProposalDeps,
): Result<TaxonomyProposalResponse> {
  const parsed = TaxonomyHomeQuerySchema.safeParse(query);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const home = homeOf(parsed.data, deps);
  const proposal = await deps.proposals.getLatestProposal(home);
  return { status: 200, body: await toView(home, proposal, deps) };
}

/** Only queues the work; the worker calls the AI. */
export async function handleRequestTaxonomyProposal(
  rawBody: unknown,
  actor: string,
  deps: TaxonomyProposalDeps,
): Result<TaxonomyProposalResponse, 202> {
  const parsed = TaxonomyHomeQuerySchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const home = homeOf(parsed.data, deps);
  if ((await listHomeInquiries(home, deps.inquiries)).length === 0) {
    return fail(400, "there are no inquiries to learn from");
  }
  const { proposal } = await deps.proposals.createProposal({
    home,
    createdBy: actor,
    now: deps.now ?? new Date().toISOString(),
  });
  return { status: 202, body: await toView(home, proposal, deps) };
}

async function decided(
  result: DecideTaxonomyProposalResult,
  deps: TaxonomyProposalDeps,
): Result<TaxonomyProposalResponse> {
  switch (result.kind) {
    case "not_found":
      return fail(404, "proposal not found");
    case "conflict":
      return fail(409, result.reason);
    case "rejected":
      return fail(400, result.reason);
    default:
      return {
        status: 200,
        body: await toView(result.proposal.home, result.proposal, deps),
      };
  }
}

export async function handleApplyTaxonomyProposal(
  proposalId: string,
  rawBody: unknown,
  actor: string,
  deps: TaxonomyProposalDeps,
): Result<TaxonomyProposalResponse> {
  const parsed = ApplyTaxonomyProposalRequestSchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "select at least one change");
  return decided(
    await applyTaxonomyProposal({
      proposalId,
      selected: parsed.data.changes,
      actor,
      proposals: deps.proposals,
      taxonomy: deps.taxonomy,
      now: deps.now,
    }),
    deps,
  );
}

export async function handleDismissTaxonomyProposal(
  proposalId: string,
  actor: string,
  deps: TaxonomyProposalDeps,
): Result<TaxonomyProposalResponse> {
  return decided(
    await dismissTaxonomyProposal({
      proposalId,
      actor,
      proposals: deps.proposals,
      now: deps.now,
    }),
    deps,
  );
}

/** Registers inquiries without copying them to GitHub or calling the AI. */
export async function handleImportInquiries(
  rawBody: unknown,
  actor: string,
  deps: TaxonomyProposalDeps,
): Result<ImportInquiriesResponse> {
  const parsed = ImportInquiriesRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, `${issue?.path.join(".") || "body"}: ${issue?.message}`);
  }
  const home = homeOf(parsed.data, deps);
  const catalog = await deps.catalog.getCatalog();
  const tenant = catalog?.tenants.find((item) => item.tenantId === home.tenantId);
  const product = catalog?.products.find(
    (item) => item.tenantId === home.tenantId && item.productId === home.homeId,
  );
  if (!tenant || (home.homeId !== "_company" && !product)) {
    return fail(400, "tenant or product is not registered");
  }
  const result = await importInquiries({
    ...home,
    githubTarget: {
      provider: "github",
      repository: product?.githubRepository ?? deps.companyGithubRepository,
    },
    items: parsed.data.items,
    actor,
    repository: deps.inquiries,
    answers: deps.labelDocuments,
    now: deps.now,
  });
  return { status: 200, body: ImportInquiriesResponseSchema.parse(result) };
}

/** Sends inquiries that have no labels yet to the worker, one AI call each. */
export async function handleClassifyUnlabeled(
  rawBody: unknown,
  deps: TaxonomyProposalDeps,
): Result<ClassifyImportedResponse, 202> {
  const parsed = TaxonomyHomeQuerySchema.safeParse(rawBody);
  if (!parsed.success) return fail(400, "homeId is invalid");
  const home = homeOf(parsed.data, deps);
  const inquiries = await listHomeInquiries(home, deps.inquiries);
  const queued = await deps.inquiries.queueClassification({
    inquiryIds: inquiries
      .filter((inquiry) => inquiry.classificationStatus === "pending")
      .map((inquiry) => inquiry.inquiryId),
    correlationId: randomUUID(),
    now: deps.now ?? new Date().toISOString(),
  });
  return { status: 202, body: ClassifyImportedResponseSchema.parse({ queued }) };
}
