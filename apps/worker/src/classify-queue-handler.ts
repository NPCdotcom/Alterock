import {
  CatalogLabelAssigner,
  processClassifyInquiry,
  type ClassifyInquiryResult,
  type IntakeWorkerRepository,
  type LabelAssigner,
  type TaxonomyRepository,
} from "@alterock/domain";
import { createTaxonomyRepository } from "@alterock/persistence";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

export type ClassifyQueueHandlerDeps = {
  repository: IntakeWorkerRepository;
  assigner: LabelAssigner;
  taxonomy?: TaxonomyRepository;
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
  const taxonomy = await createTaxonomyRepository({
    databaseUrl: process.env.DATABASE_URL,
  });
  defaultDeps = {
    repository: shared.repository,
    taxonomy: taxonomy.repository,
    assigner: new CatalogLabelAssigner(taxonomy.repository),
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
