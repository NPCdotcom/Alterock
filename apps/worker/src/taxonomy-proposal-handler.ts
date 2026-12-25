import {
  createTaxonomyProposerFromEnv,
  runNextTaxonomyProposal,
  type RunTaxonomyProposalResult,
} from "@alterock/domain";
import {
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createTaxonomyRepository,
} from "@alterock/persistence";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

type Deps = Omit<Parameters<typeof runNextTaxonomyProposal>[0], "clock">;

let depsPromise: Promise<Deps> | null = null;

async function createDeps(): Promise<Deps> {
  const databaseUrl = process.env.DATABASE_URL;
  const [intake, taxonomy, documents, generations] = await Promise.all([
    getFetchCanonicalIssueDeps(),
    createTaxonomyRepository({ databaseUrl }),
    createKnowledgeDocumentRepository({ databaseUrl }),
    createKnowledgeGenerationRepository({ databaseUrl }),
  ]);
  return {
    proposals: taxonomy.proposals,
    taxonomy: taxonomy.repository,
    inquiries: intake.repository,
    documents: documents.repository,
    generations: generations.repository,
    proposer: createTaxonomyProposerFromEnv(process.env),
  };
}

export async function runTaxonomyProposals(
  deps?: Deps,
): Promise<RunTaxonomyProposalResult> {
  if (deps) {
    return runNextTaxonomyProposal(deps);
  }
  depsPromise ??= createDeps();
  let resolved: Deps;
  try {
    resolved = await depsPromise;
  } catch (error) {
    depsPromise = null;
    throw error;
  }
  return runNextTaxonomyProposal(resolved);
}
