import { createProductSourceReaderFromEnv } from "@alterock/connectors";
import {
  checkSourceChanges,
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
    reader: createProductSourceReaderFromEnv(),
    sourceOf: (home) => productSourceOf(catalog.repository, home),
  };
}

async function getDeps(): Promise<Deps> {
  depsPromise ??= createDeps();
  try {
    return await depsPromise;
  } catch (error) {
    depsPromise = null;
    throw error;
  }
}

export async function runLabelDocuments(): Promise<RunLabelDocumentResult> {
  return runNextLabelDocument(await getDeps());
}

export async function runSourceCheck(): ReturnType<typeof checkSourceChanges> {
  return checkSourceChanges(await getDeps());
}
