import type { LabelAssigner } from "../classify/assign-labels.js";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import {
  createAnswerDraftComposerFromEnv,
  type AnswerDraftComposer,
  type ComposeAnswerDraftInput,
  type ComposeAnswerDraftResult,
} from "./answer-draft-composer.js";
import {
  createInquiryReaderFromEnv,
  withInquiryReading,
} from "./understand-inquiry.js";
import {
  AzureOpenAIUnifiedInquiryComposer,
  resolveInquiryPipelineMode,
} from "./unified-inquiry-composer.js";

/**
 * When INQUIRY_PIPELINE=unified and AOAI is configured, draft generate uses
 * AzureOpenAIUnifiedInquiryComposer (labels from model are discarded; confirmed
 * inquiry labels remain the search criteria source). Otherwise A-A composer.
 */
export function createPipelineAwareDraftComposerFromEnv(
  env: {
    INQUIRY_PIPELINE?: string;
    ANSWER_DRAFT_COMPOSER?: string;
    AZURE_OPENAI_ENDPOINT?: string;
    AZURE_OPENAI_API_KEY?: string;
    AZURE_OPENAI_DEPLOYMENT?: string;
    AZURE_OPENAI_API_VERSION?: string;
    AZURE_OPENAI_PROMPT_VERSION?: string;
  },
  deps: {
    taxonomy: TaxonomyRepository;
    assigner?: LabelAssigner;
  },
): AnswerDraftComposer {
  const composer = createComposer(env, deps);
  const read = composer.mode === "azure_openai" && createInquiryReaderFromEnv(env);
  return read ? withInquiryReading(composer, read) : composer;
}

function createComposer(
  env: Parameters<typeof createPipelineAwareDraftComposerFromEnv>[0],
  deps: Parameters<typeof createPipelineAwareDraftComposerFromEnv>[1],
): AnswerDraftComposer {
  const base = createAnswerDraftComposerFromEnv(env);
  if (resolveInquiryPipelineMode(env.INQUIRY_PIPELINE) !== "unified") {
    return base;
  }
  const endpoint = env.AZURE_OPENAI_ENDPOINT?.trim() ?? "";
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim() ?? "";
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim() ?? "";
  if (!endpoint || !apiKey || !deployment) {
    return base;
  }
  const assigner =
    deps.assigner ?? new CatalogLabelAssigner(deps.taxonomy);
  const unified = new AzureOpenAIUnifiedInquiryComposer({
    repository: deps.taxonomy,
    endpoint,
    apiKey,
    deployment,
    apiVersion: env.AZURE_OPENAI_API_VERSION,
    promptVersion:
      env.AZURE_OPENAI_PROMPT_VERSION ?? "azure-openai-unified-inquiry@4",
    assigner,
    composer: base,
  });

  return {
    mode: "azure_openai",
    async compose(
      input: ComposeAnswerDraftInput,
    ): Promise<ComposeAnswerDraftResult> {
      const result = await unified.compose({
        ...input,
        pipeline: "unified",
      });
      return {
        ...result.draft,
        promptVersion: `${result.draft.promptVersion ?? "unified"}+pipeline:${result.pipeline}`,
      };
    },
  };
}
