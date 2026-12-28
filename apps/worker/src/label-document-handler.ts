import { GitHubSourceReader, resolveGitHubTokenFromEnv } from "@alterock/connectors";
import {
  createLabelDocumentWriterFromEnv,
  productSourceOf,
  runNextLabelDocument,
  type RunLabelDocumentResult,
} from "@alterock/domain";
import {
  createCatalogRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createLabelDocumentRepository,
  createTaxonomyRepository,
} from "@alterock/persistence";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

type Deps = Omit<Parameters<typeof runNextLabelDocument>[0], "clock">;

let depsPromise: Promise<Deps> | null = null;

async function createDeps(): Promise<Deps> {
  const databaseUrl = process.env.DATABASE_URL;
  const [intake, taxonomy, documents, generations, catalog] = await Promise.all([
    getFetchCanonicalIssueDeps(),
    createTaxonomyRepository({ databaseUrl }),
    createKnowledgeDocumentRepository({ databaseUrl }),
    createKnowledgeGenerationRepository({ databaseUrl }),
    createCatalogRepository({ databaseUrl }),
  ]);
  return {
    labelDocuments: await createLabelDocumentRepository({
      databaseUrl,
      documents: documents.repository,
    }),
    taxonomy: taxonomy.repository,
    inquiries: intake.repository,
    documents: documents.repository,
    generations: generations.repository,
    writer: createLabelDocumentWriterFromEnv(process.env),
    reader: new GitHubSourceReader({ token: resolveGitHubTokenFromEnv() || undefined }),
    sourceOf: (home) => productSourceOf(catalog.repository, home),
  };
}

export async function runLabelDocuments(): Promise<RunLabelDocumentResult> {
  depsPromise ??= createDeps();
  let deps: Deps;
  try {
    deps = await depsPromise;
  } catch (error) {
    depsPromise = null;
    throw error;
  }
  return runNextLabelDocument(deps);
}
