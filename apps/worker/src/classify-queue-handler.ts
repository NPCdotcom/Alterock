import {
  AzureOpenAILabelAssigner,
  createLabelAssignerFromEnv,
  processClassifyInquiry,
  resolveLabelAssignerMode,
  type AuditRepository,
  type ClassifyInquiryResult,
  type IntakeWorkerRepository,
  type LabelAssigner,
  type TaxonomyRepository,
} from "@alterock/domain";
import {
  createAuditRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createTaxonomyRepository,
} from "@alterock/persistence";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

export type ClassifyQueueHandlerDeps = {
  repository: IntakeWorkerRepository;
  assigner: LabelAssigner;
  taxonomy?: TaxonomyRepository;
  audits?: AuditRepository;
  now?: string;
};

let defaultDeps: ClassifyQueueHandlerDeps | null = null;

export function setClassifyQueueDeps(
  deps: ClassifyQueueHandlerDeps | null,
): void {
  defaultDeps = deps;
}

export async function getClassifyQueueDeps(): Promise<ClassifyQueueHandlerDeps> {
  if (defaultDeps) {
    return defaultDeps;
  }
  const shared = await getFetchCanonicalIssueDeps();
  const [taxonomy, documents, generations, audits] = await Promise.all([
    createTaxonomyRepository({
      databaseUrl: process.env.DATABASE_URL,
    }),
    createKnowledgeDocumentRepository({
      databaseUrl: process.env.DATABASE_URL,
    }),
    createKnowledgeGenerationRepository({
      databaseUrl: process.env.DATABASE_URL,
    }),
    createAuditRepository({
      databaseUrl: process.env.DATABASE_URL,
    }),
  ]);
  const requested = resolveLabelAssignerMode(process.env.LABEL_ASSIGNER);
  const assigner = createLabelAssignerFromEnv(process.env, {
    repository: taxonomy.repository,
    documents: documents.repository,
    generations: generations.repository,
  });
  const runtime =
    assigner instanceof AzureOpenAILabelAssigner ? "azure_openai" : "catalog";
  console.log(`label assigner requested=${requested} runtime=${runtime}`);
  defaultDeps = {
    repository: shared.repository,
    taxonomy: taxonomy.repository,
    audits: audits.repository,
    assigner,
  };
  return defaultDeps;
}

export async function handleClassifyQueueMessage(
  message: unknown,
  deps?: ClassifyQueueHandlerDeps,
): Promise<ClassifyInquiryResult> {
  const resolvedDeps = deps ?? (await getClassifyQueueDeps());
  const result = await processClassifyInquiry({
    message,
    repository: resolvedDeps.repository,
    assigner: resolvedDeps.assigner,
    auditRepository: resolvedDeps.audits,
    now: resolvedDeps.now,
  });

  if (result.kind === "rejected") {
    throw new Error(`classify message rejected: ${result.reason}`);
  }
  if (result.kind === "not_found") {
    throw new Error(`classify inquiry not found: ${result.inquiryId}`);
  }
  return result;
}
