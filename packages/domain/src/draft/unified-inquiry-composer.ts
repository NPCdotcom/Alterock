import type { LabelAssigner } from "../classify/assign-labels.js";
import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import { taxonomyHomeKey } from "../taxonomy/types.js";
import { evidenceTextForHit } from "../retrieval/search-documents-by-labels.js";
import type { LabelSearchHit } from "../retrieval/types.js";
import type {
  AnswerDraftComposer,
  ComposeAnswerDraftResult,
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
      config.promptVersion ?? "azure-openai-unified-inquiry@1";
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async compose(input: {
    inquiry: InquiryRecord;
    hits: LabelSearchHit[];
    pipeline?: "unified" | "split";
  }): Promise<UnifiedInquiryComposeResult> {
    const pipeline = input.pipeline ?? "unified";
    if (pipeline === "split") {
      return this.#split(input.inquiry, input.hits);
    }
    try {
      return await this.#unified(input.inquiry, input.hits);
    } catch {
      return this.#split(input.inquiry, input.hits);
    }
  }

  async #split(
    inquiry: InquiryRecord,
    hits: LabelSearchHit[],
  ): Promise<UnifiedInquiryComposeResult> {
    const labels = await this.config.assigner.assignLabels({ inquiry });
    const draft = await this.config.composer.compose({
      inquiry: { ...inquiry, labels },
      hits,
    });
    return { labels, draft, pipeline: "split" };
  }

  async #unified(
    inquiry: InquiryRecord,
    hits: LabelSearchHit[],
  ): Promise<UnifiedInquiryComposeResult> {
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
    const knownDocIds = new Set(hits.map((hit) => hit.document.documentId));

    const endpoint = this.config.endpoint.replace(/\/$/, "");
    const url = `${endpoint}/openai/deployments/${encodeURIComponent(this.config.deployment)}/chat/completions?api-version=${encodeURIComponent(this.apiVersion)}`;
    const evidence = hits
      .filter((hit) => hit.score >= 0.5)
      .map(
        (hit, index) =>
          `[${index + 1}] ${hit.citation.title}: ${evidenceTextForHit(hit)}`,
      )
      .join("\n");

    const system = [
      "You are Alterock unified classify+draft assistant.",
      "Return ONLY JSON object: {labels:[{labelKey,confidence}],segments:[{kind,text,citationDocumentIds}]}.",
      "labelKey MUST be from allowed taxonomy. kind is fact|inference|missing.",
      "Do not invent facts without citations. Japanese preferred for text.",
    ].join(" ");
    const user = [
      `Title: ${inquiry.title}`,
      `Body: ${inquiry.body}`,
      `Allowed labels: ${JSON.stringify(active.map((label) => label.key))}`,
      `Evidence:\n${evidence || "(none)"}`,
      `Known document ids: ${[...knownDocIds].join(", ") || "(none)"}`,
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
      throw new Error(`azure openai http ${response.status}`);
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content?.trim();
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
    if (labels.length === 0) {
      throw new Error("unified response had no valid labels");
    }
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
      segments.push({
        segmentId: globalThis.crypto?.randomUUID?.() ?? `seg-${Date.now()}`,
        kind: row.kind,
        text: row.text.trim(),
        citationDocumentIds: row.citationDocumentIds.filter((id) =>
          knownDocIds.has(id),
        ),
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
    citationDocumentIds: string[];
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
        const citationDocumentIds = Array.isArray(record.citationDocumentIds)
          ? record.citationDocumentIds.map(String)
          : [];
        return kind && text ? { kind, text, citationDocumentIds } : null;
      })
      .filter(
        (
          row,
        ): row is {
          kind: string;
          text: string;
          citationDocumentIds: string[];
        } => Boolean(row),
      ),
  };
}

export function resolveInquiryPipelineMode(
  value: string | undefined,
): "unified" | "split" {
  return value?.trim().toLowerCase() === "unified" ? "unified" : "split";
}
