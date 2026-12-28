import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import { ensureTaxonomyCatalog } from "../taxonomy/ensure-taxonomy-catalog.js";
import type { TaxonomyLabelRecord, TaxonomyRepository } from "../taxonomy/types.js";
import { taxonomyHomeKey } from "../taxonomy/types.js";
import type { LabelAssigner } from "./assign-labels.js";
import { findPastQaLabelHintsOrEmpty } from "./past-qa-label-hints.js";

export type LabelAssignerMode = "catalog" | "azure_openai";

export type AzureOpenAILabelAssignerConfig = {
  repository: TaxonomyRepository;
  documents?: KnowledgeDocumentRepository;
  generations?: KnowledgeGenerationRepository;
  endpoint: string;
  apiKey: string;
  deployment: string;
  apiVersion?: string;
  promptVersion?: string;
  fetchImpl?: typeof fetch;
  fallback?: LabelAssigner;
};

/**
 * A-B: taxonomy-constrained Azure OpenAI label assigner.
 * Unknown keys from the model are dropped (proposal-only; not applied).
 * Failures fall back to CatalogLabelAssigner.
 */
export class AzureOpenAILabelAssigner implements LabelAssigner {
  private readonly fallback: LabelAssigner;
  private readonly apiVersion: string;
  private readonly promptVersion: string;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AzureOpenAILabelAssignerConfig) {
    const pastQa =
      config.documents && config.generations
        ? { documents: config.documents, generations: config.generations }
        : undefined;
    this.fallback =
      config.fallback ?? new CatalogLabelAssigner(config.repository, pastQa);
    this.apiVersion = config.apiVersion ?? "2024-10-21";
    this.promptVersion =
      config.promptVersion ?? "azure-openai-label-assigner@1";
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  get mode(): "azure_openai" {
    return "azure_openai";
  }

  get version(): string {
    return this.promptVersion;
  }

  async assignLabels(
    input: Parameters<LabelAssigner["assignLabels"]>[0],
  ): Promise<InquiryLabelAssignment[]> {
    try {
      const labels = await this.#invoke(input.inquiry);
      input.onSource?.({
        promptVersion: this.promptVersion,
        model: this.config.deployment,
      });
      return labels;
    } catch {
      return this.fallback.assignLabels(input);
    }
  }

  async #invoke(inquiry: InquiryRecord): Promise<InquiryLabelAssignment[]> {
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
    if (active.length === 0) {
      throw new Error("no active taxonomy labels");
    }

    const byKey = new Map(active.map((label) => [label.key, label]));
    const allowed = active.map((label) => ({
      key: label.key,
      displayName: label.displayName,
      aliases: label.aliases,
    }));

    const endpoint = this.config.endpoint.replace(/\/$/, "");
    const url = `${endpoint}/openai/deployments/${encodeURIComponent(this.config.deployment)}/chat/completions?api-version=${encodeURIComponent(this.apiVersion)}`;

    const system = [
      "You are Alterock label assigner for internal support inquiries.",
      "Return ONLY a JSON array of {labelKey,confidence}.",
      "labelKey MUST be chosen from the allowed taxonomy keys.",
      "Unknown keys are discarded. Prefer topic.general when unsure.",
      "confidence is 0..1. Japanese/English inquiry text both OK.",
    ].join(" ");

    const pastHints =
      this.config.documents && this.config.generations
        ? await findPastQaLabelHintsOrEmpty({
            inquiry,
            documentRepository: this.config.documents,
            generationRepository: this.config.generations,
            activeLabelKeys: new Set(byKey.keys()),
          })
        : [];

    const userParts = [
      `Title: ${inquiry.title}`,
      `Body: ${inquiry.body}`,
      `Allowed labels:\n${JSON.stringify(allowed, null, 2)}`,
    ];
    if (pastHints.length > 0) {
      userParts.push(
        `Past approved Q&A examples (reference only; choose only from allowed labels):\n${JSON.stringify(
          pastHints.map((hint) => ({
            title: hint.title,
            confirmedLabels: hint.labelKeys,
          })),
          null,
          2,
        )}`,
      );
    }
    const user = userParts.join("\n\n");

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
        temperature: 0,
        max_tokens: 400,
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

    const assignments = parseAssignments(content, byKey);
    if (assignments.length === 0) {
      throw new Error("azure openai produced no valid taxonomy labels");
    }
    return assignments;
  }
}

function parseAssignments(
  content: string,
  byKey: Map<string, TaxonomyLabelRecord>,
): InquiryLabelAssignment[] {
  const jsonText = extractJsonArray(content);
  const parsed = JSON.parse(jsonText) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error("azure openai labels not an array");
  }

  const seen = new Set<string>();
  const assignments: InquiryLabelAssignment[] = [];
  for (const row of parsed) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const labelKey =
      typeof record.labelKey === "string"
        ? record.labelKey.trim()
        : typeof record.key === "string"
          ? record.key.trim()
          : "";
    if (!labelKey || seen.has(labelKey)) continue;
    const taxonomy = byKey.get(labelKey);
    if (!taxonomy) {
      // Unknown = proposal only; do not apply.
      continue;
    }
    const confidenceRaw = record.confidence;
    const confidence =
      typeof confidenceRaw === "number" && Number.isFinite(confidenceRaw)
        ? Math.min(1, Math.max(0, confidenceRaw))
        : 0.5;
    seen.add(labelKey);
    assignments.push({
      labelId: taxonomy.labelId,
      labelKey: taxonomy.key,
      confidence,
    });
  }
  return assignments;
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

export function resolveLabelAssignerMode(
  value: string | undefined,
): LabelAssignerMode {
  return value?.trim().toLowerCase() === "azure_openai"
    ? "azure_openai"
    : "catalog";
}

export function createLabelAssignerFromEnv(
  env: {
    LABEL_ASSIGNER?: string;
    AZURE_OPENAI_ENDPOINT?: string;
    AZURE_OPENAI_API_KEY?: string;
    AZURE_OPENAI_DEPLOYMENT?: string;
    AZURE_OPENAI_API_VERSION?: string;
    AZURE_OPENAI_LABEL_PROMPT_VERSION?: string;
  },
  deps: {
    repository: TaxonomyRepository;
    documents?: KnowledgeDocumentRepository;
    generations?: KnowledgeGenerationRepository;
  },
): LabelAssigner {
  const pastQa =
    deps.documents && deps.generations
      ? { documents: deps.documents, generations: deps.generations }
      : undefined;
  const mode = resolveLabelAssignerMode(env.LABEL_ASSIGNER);
  if (mode === "catalog") {
    return new CatalogLabelAssigner(deps.repository, pastQa);
  }
  const endpoint = env.AZURE_OPENAI_ENDPOINT?.trim() ?? "";
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim() ?? "";
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim() ?? "";
  if (!endpoint || !apiKey || !deployment) {
    return new CatalogLabelAssigner(deps.repository, pastQa);
  }
  return new AzureOpenAILabelAssigner({
    repository: deps.repository,
    documents: deps.documents,
    generations: deps.generations,
    endpoint,
    apiKey,
    deployment,
    apiVersion: env.AZURE_OPENAI_API_VERSION,
    promptVersion: env.AZURE_OPENAI_LABEL_PROMPT_VERSION,
  });
}
