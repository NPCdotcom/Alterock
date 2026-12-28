import { failureReason, httpError } from "../ai/azure-openai-json.js";
import type { LabelAssigner } from "../classify/assign-labels.js";
import type { InquiryLabelAssignment } from "../intake/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import { taxonomyHomeKey } from "../taxonomy/types.js";
import {
  answerDraftRules,
  buildDraftEvidence,
  checkedSegmentKind,
  draftRequestLines,
  withoutUnknownUrls,
} from "./answer-draft-prompt.js";
import {
  lessonIdsOf,
  type AnswerDraftComposer,
  type ComposeAnswerDraftInput,
  type ComposeAnswerDraftResult,
} from "./answer-draft-composer.js";
import type { AnswerDraftSegment } from "./types.js";

export type UnifiedInquiryComposeResult = {
  labels: InquiryLabelAssignment[];
  draft: ComposeAnswerDraftResult;
  pipeline: "unified" | "split";
};

export type UnifiedInquiryComposerConfig = {
  repository: TaxonomyRepository;
  endpoint: string;
  apiKey: string;
  deployment: string;
  apiVersion?: string;
  promptVersion?: string;
  fetchImpl?: typeof fetch;
  assigner: LabelAssigner;
  composer: AnswerDraftComposer;
};

/**
 * A-C: single AOAI call for labels + draft segments (taxonomy-constrained).
 * Falls back to split assigner → composer on failure.
 */
export class AzureOpenAIUnifiedInquiryComposer {
  private readonly apiVersion: string;
  private readonly promptVersion: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: UnifiedInquiryComposerConfig) {
    this.apiVersion = config.apiVersion ?? "2024-10-21";
    this.promptVersion =
      config.promptVersion ?? "azure-openai-unified-inquiry@4";
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async compose(
    input: ComposeAnswerDraftInput & { pipeline?: "unified" | "split" },
  ): Promise<UnifiedInquiryComposeResult> {
    const pipeline = input.pipeline ?? "unified";
    if (pipeline === "split") {
      return this.#split(input);
    }
    try {
      return await this.#unified(input);
    } catch (error) {
      console.warn("unified drafting failed; drafting in two steps", {
        inquiryId: input.inquiry.inquiryId,
        reason: failureReason(error),
      });
      return this.#split(input);
    }
  }

  async #split(
    input: ComposeAnswerDraftInput,
  ): Promise<UnifiedInquiryComposeResult> {
    const { inquiry } = input;
    const labels = await this.config.assigner.assignLabels({ inquiry });
    const draft = await this.config.composer.compose({
      ...input,
      inquiry: { ...inquiry, labels },
    });
    return { labels, draft, pipeline: "split" };
  }

  async #unified(
    input: ComposeAnswerDraftInput,
  ): Promise<UnifiedInquiryComposeResult> {
    const { inquiry, hits } = input;
    const home = taxonomyHomeKey({
      tenantId: inquiry.tenantId,
      productIds: inquiry.productIds,
    });
    const ensured = await ensureTaxonomyCatalog({
      home,
      repository: this.config.repository,
    });
    const active = ensured.catalog.labels.filter(
      (label) => label.status === "active",
    );
    const byKey = new Map(active.map((label) => [label.key, label]));

    const endpoint = this.config.endpoint.replace(/\/$/, "");
    const url = `${endpoint}/openai/deployments/${encodeURIComponent(this.config.deployment)}/chat/completions?api-version=${encodeURIComponent(this.apiVersion)}`;
    const evidence = buildDraftEvidence(hits);

    const system = [
      "You are Alterock unified classify+draft assistant.",
      "Return ONLY JSON object: {labels:[{labelKey,confidence}],segments:[{kind,text,citations}]}.",
      "labelKey MUST be from allowed taxonomy. kind is fact|inference|missing. citations is an array of evidence refs.",
      answerDraftRules(input.lessons),
    ].join("\n");
    const user = [
      `Allowed labels: ${JSON.stringify(active.map((label) => label.key))}`,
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
        temperature: 0.1,
        max_tokens: 1400,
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
    const parsed = parseUnifiedObject(content);
    const labels: InquiryLabelAssignment[] = [];
    const seen = new Set<string>();
    for (const row of parsed.labels) {
      const key = row.labelKey.trim();
      const taxonomy = byKey.get(key);
      if (!taxonomy || seen.has(key)) continue;
      seen.add(key);
      labels.push({
        labelId: taxonomy.labelId,
        labelKey: taxonomy.key,
        confidence: clamp01(row.confidence),
      });
    }
    // No label is fine: a question about a tool fits none of the product's.
    const segments: AnswerDraftSegment[] = [];
    for (const row of parsed.segments) {
      if (
        row.kind !== "fact" &&
        row.kind !== "inference" &&
        row.kind !== "missing"
      ) {
        continue;
      }
      if (!row.text.trim()) continue;
      const citationDocumentIds = evidence.resolve(row.citations);
      segments.push({
        segmentId: globalThis.crypto?.randomUUID?.() ?? `seg-${Date.now()}`,
        kind: checkedSegmentKind(row.kind, citationDocumentIds),
        text: withoutUnknownUrls(row.text, user).trim(),
        citationDocumentIds,
      });
    }
    if (segments.length === 0) {
      throw new Error("unified response had no valid segments");
    }
    return {
      labels,
      draft: {
        segments,
        composerMode: "azure_openai",
        promptVersion: this.promptVersion,
        modelDeployment: this.config.deployment,
        lessonIds: lessonIdsOf(input),
      },
      pipeline: "unified",
    };
  }
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.min(1, Math.max(0, value));
}

function parseUnifiedObject(content: string): {
  labels: Array<{ labelKey: string; confidence: number }>;
  segments: Array<{
    kind: string;
    text: string;
    citations: unknown;
  }>;
} {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1]?.trim() ?? content.trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) {
    throw new Error("unified response missing JSON object");
  }
  const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<
    string,
    unknown
  >;
  const labelsRaw = Array.isArray(parsed.labels) ? parsed.labels : [];
  const segmentsRaw = Array.isArray(parsed.segments) ? parsed.segments : [];
  return {
    labels: labelsRaw
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const record = row as Record<string, unknown>;
        const labelKey =
          typeof record.labelKey === "string"
            ? record.labelKey
            : typeof record.key === "string"
              ? record.key
              : "";
        const confidence =
          typeof record.confidence === "number" ? record.confidence : 0.5;
        return labelKey ? { labelKey, confidence } : null;
      })
      .filter((row): row is { labelKey: string; confidence: number } =>
        Boolean(row),
      ),
    segments: segmentsRaw
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const record = row as Record<string, unknown>;
        const kind = typeof record.kind === "string" ? record.kind : "";
        const text = typeof record.text === "string" ? record.text : "";
        return kind && text
          ? { kind, text, citations: record.citations }
          : null;
      })
      .filter(
        (
          row,
        ): row is {
          kind: string;
          text: string;
          citations: unknown;
        } => Boolean(row),
      ),
  };
}

export function resolveInquiryPipelineMode(
  value: string | undefined,
): "unified" | "split" {
  return value?.trim().toLowerCase() === "unified" ? "unified" : "split";
}
