import {
  azureOpenAIConfigFromEnv,
  createEmbed,
  failureReason,
  productSourceOf,
  recordLabelSuggestions,
  type RecordLabelSuggestionsResult,
} from "@alterock/domain";
import {
  createCatalogRepository,
  createKnowledgeDocumentRepository,
  createKnowledgeGenerationRepository,
  createLabelSuggestionRepository,
  createTaxonomyRepository,
} from "@alterock/persistence";
import { getFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";

type Deps = Omit<Parameters<typeof recordLabelSuggestions>[0], "now">;

let depsPromise: Promise<Deps> | null = null;

/** Null unless switched on. Then nothing is read, written or sent. */
export function labelSuggestionSettings(env: NodeJS.ProcessEnv) {
  const databaseUrl = env.DATABASE_URL;
  const config = azureOpenAIConfigFromEnv({
    ...env,
    AZURE_OPENAI_DEPLOYMENT: env.AZURE_OPENAI_EMBEDDING_DEPLOYMENT,
  });
  return env.LABEL_SUGGESTIONS?.trim() === "record" && databaseUrl && config
    ? { databaseUrl, config }
    : null;
}

async function createDeps({
  databaseUrl,
  config,
}: NonNullable<ReturnType<typeof labelSuggestionSettings>>): Promise<Deps> {
  // Makes the table of the inquiries.
  await getFetchCanonicalIssueDeps();
  const [taxonomy, documents, generations, catalog, suggestions] = await Promise.all([
    createTaxonomyRepository({ databaseUrl }),
    createKnowledgeDocumentRepository({ databaseUrl }),
    createKnowledgeGenerationRepository({ databaseUrl }),
    createCatalogRepository({ databaseUrl }),
    createLabelSuggestionRepository({ databaseUrl }),
  ]);
  return {
    suggestions,
    taxonomy: taxonomy.repository,
    documents: documents.repository,
    generations: generations.repository,
    sourceOf: (home) => productSourceOf(catalog.repository, home),
    embed: createEmbed(config),
    model: config.deployment,
  };
}

export async function runLabelSuggestions(
  env: NodeJS.ProcessEnv = process.env,
): Promise<RecordLabelSuggestionsResult | { kind: "failed"; error: string }> {
  const settings = labelSuggestionSettings(env);
  if (!settings) return { kind: "idle" };
  depsPromise ??= createDeps(settings);
  let deps: Deps;
  try {
    deps = await depsPromise;
  } catch (error) {
    depsPromise = null;
    return { kind: "failed", error: failureReason(error) };
  }
  try {
    return await recordLabelSuggestions(deps);
  } catch (error) {
    // Only a trial: the next run tries again, and nobody waits for it.
    return { kind: "failed", error: failureReason(error) };
  }
}
