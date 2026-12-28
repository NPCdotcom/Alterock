import { failureReason, httpError } from "../ai/azure-openai-json.js";
import type { InquiryRecord } from "../intake/types.js";
import type { LabelSearchHit } from "../retrieval/types.js";
import {
  answerDraftRules,
  buildDraftEvidence,
  checkedSegmentKind,
  draftRequestLines,
  withoutUnknownUrls,
  type DraftEvidence,
} from "./answer-draft-prompt.js";
import {
  ANSWER_LESSONS,
  lessonsFor,
  type AnswerLesson,
} from "./answer-lessons.js";
import { composeDraftSegments } from "./compose-draft-segments.js";
import type { AnswerDraftSegment } from "./types.js";
import type { InquirySubject } from "./understand-inquiry.js";

export type AnswerDraftComposerMode = "mock" | "azure_openai";

export type ComposeAnswerDraftInput = {
  inquiry: InquiryRecord;
  hits: LabelSearchHit[];
  /** Set when the inquiry was read before writing. */
  need?: string;
  subject?: InquirySubject;
  /** It tells too little to find out why something fails. */
  vague?: boolean;
  /** The lessons in use. Without it, all that are delivered. */
  lessons?: readonly AnswerLesson[];
  /** Set when reviewers commented on the reply that is being replaced. */
  revision?: { previousReply: string; comments: string[] };
};

export type ComposeAnswerDraftResult = {
  segments: AnswerDraftSegment[];
  composerMode: AnswerDraftComposerMode;
  promptVersion?: string;
  modelDeployment?: string;
  /** The lessons the AI was given. */
  lessonIds?: string[];
};

export type AnswerDraftComposer = {
  readonly mode: AnswerDraftComposerMode;
  compose(input: ComposeAnswerDraftInput): Promise<ComposeAnswerDraftResult>;
};

/** Deterministic mock — wraps composeDraftSegments. */
export class MockAnswerDraftComposer implements AnswerDraftComposer {
  readonly mode = "mock" as const;

  async compose(
    input: ComposeAnswerDraftInput,
  ): Promise<ComposeAnswerDraftResult> {
    return {
      segments: composeDraftSegments(input),
      composerMode: "mock",
      promptVersion: "mock-compose-draft-segments@1",
    };
  }
}

export type AzureOpenAIDraftComposerConfig = {
  endpoint: string;
  apiKey: string;
  deployment: string;
  apiVersion?: string;
  promptVersion?: string;
  /** Injected fetch for tests. */
  fetchImpl?: typeof fetch;
  /** On failure, fall back to mock instead of throwing. */
  fallback?: AnswerDraftComposer;
};

/**
 * Azure OpenAI chat composer for answer drafts (A-A).
 * Failures fall back to mock when configured (default).
 */
export class AzureOpenAIDraftComposer implements AnswerDraftComposer {
  readonly mode = "azure_openai" as const;
  private readonly fallback: AnswerDraftComposer;
  private readonly promptVersion: string;
  private readonly apiVersion: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AzureOpenAIDraftComposerConfig) {
    this.fallback = config.fallback ?? new MockAnswerDraftComposer();
    this.promptVersion =
      config.promptVersion ?? "azure-openai-answer-draft@4";
    this.apiVersion = config.apiVersion ?? "2024-10-21";
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async compose(
    input: ComposeAnswerDraftInput,
  ): Promise<ComposeAnswerDraftResult> {
    try {
      const segments = await this.#invoke(input);
      return {
        segments,
        composerMode: "azure_openai",
        promptVersion: this.promptVersion,
        modelDeployment: this.config.deployment,
        lessonIds: lessonIdsOf(input),
      };
    } catch (error) {
      console.warn("drafting failed; using a stand-in reply", {
        inquiryId: input.inquiry.inquiryId,
        reason: failureReason(error),
      });
      const fallback = await this.fallback.compose(input);
      return {
        ...fallback,
        // Preserve that AOAI was attempted but fell back.
        promptVersion: `${this.promptVersion}+fallback:${fallback.promptVersion ?? "mock"}`,
        modelDeployment: this.config.deployment,
      };
    }
  }

  async #invoke(
    input: ComposeAnswerDraftInput,
  ): Promise<AnswerDraftSegment[]> {
    const endpoint = this.config.endpoint.replace(/\/$/, "");
    const url = `${endpoint}/openai/deployments/${encodeURIComponent(this.config.deployment)}/chat/completions?api-version=${encodeURIComponent(this.apiVersion)}`;

    const evidence = buildDraftEvidence(input.hits);

    const system = [
      "You are Alterock answer-draft composer for internal engineers.",
      "Return ONLY a JSON array of segments: {kind,text,citations}.",
      "kind must be fact|inference|missing. citations is an array of evidence refs.",
      answerDraftRules(input.lessons),
    ].join("\n");

    const user = [
      `Labels: ${input.inquiry.labels.map((l) => l.labelKey).join(", ") || "(none)"}`,
      ...draftRequestLines(input, evidence),
    ].join("\n\n");

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": this.config.apiKey,
      },
      body: JSON.stringify({
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature: 0.2,
        max_tokens: 1200,
      }),
    });

    if (!response.ok) {
      throw await httpError(response);
    }
    const payload = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string };
      }>;
    };
    const choice = payload.choices?.[0];
    if (choice?.finish_reason === "length") {
      throw new Error("azure openai answer was cut off");
    }
    const content = choice?.message?.content?.trim();
    if (!content) {
      throw new Error("azure openai empty content");
    }
    return parseComposerSegments(content, evidence, user);
  }
}

/** Kept with the reply, to see later which lessons helped. */
export function lessonIdsOf(input: ComposeAnswerDraftInput): string[] {
  return lessonsFor(input.lessons ?? ANSWER_LESSONS, input).map(
    (lesson) => lesson.lessonId,
  );
}

function parseComposerSegments(
  content: string,
  evidence: DraftEvidence,
  given: string,
): AnswerDraftSegment[] {
  const jsonText = extractJsonArray(content);
  const parsed = JSON.parse(jsonText) as unknown;
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error("azure openai segments not an array");
  }
  const segments: AnswerDraftSegment[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const kind = record.kind;
    const text = record.text;
    if (
      (kind !== "fact" && kind !== "inference" && kind !== "missing") ||
      typeof text !== "string" ||
      !text.trim()
    ) {
      continue;
    }
    const citationDocumentIds = evidence.resolve(record.citations);
    segments.push({
      segmentId: cryptoRandomId(),
      kind: checkedSegmentKind(kind, citationDocumentIds),
      text: withoutUnknownUrls(text, given).trim(),
      citationDocumentIds,
    });
  }
  if (segments.length === 0) {
    throw new Error("azure openai produced no valid segments");
  }
  return segments;
}

function extractJsonArray(content: string): string {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1]?.trim() ?? content.trim();
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end < start) {
    throw new Error("azure openai response missing JSON array");
  }
  return raw.slice(start, end + 1);
}

function cryptoRandomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `seg-${Date.now()}-${Math.random()}`;
}

export function resolveAnswerDraftComposerMode(
  value: string | undefined,
): AnswerDraftComposerMode {
  return value?.trim().toLowerCase() === "azure_openai"
    ? "azure_openai"
    : "mock";
}

export function createAnswerDraftComposerFromEnv(env: {
  ANSWER_DRAFT_COMPOSER?: string;
  AZURE_OPENAI_ENDPOINT?: string;
  AZURE_OPENAI_API_KEY?: string;
  AZURE_OPENAI_DEPLOYMENT?: string;
  AZURE_OPENAI_API_VERSION?: string;
  AZURE_OPENAI_PROMPT_VERSION?: string;
}): AnswerDraftComposer {
  const mode = resolveAnswerDraftComposerMode(env.ANSWER_DRAFT_COMPOSER);
  if (mode === "mock") {
    return new MockAnswerDraftComposer();
  }
  const endpoint = env.AZURE_OPENAI_ENDPOINT?.trim() ?? "";
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim() ?? "";
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim() ?? "";
  if (!endpoint || !apiKey || !deployment) {
    return new MockAnswerDraftComposer();
  }
  return new AzureOpenAIDraftComposer({
    endpoint,
    apiKey,
    deployment,
    apiVersion: env.AZURE_OPENAI_API_VERSION,
    promptVersion: env.AZURE_OPENAI_PROMPT_VERSION,
  });
}
