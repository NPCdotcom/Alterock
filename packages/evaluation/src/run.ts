import {
  createPipelineAwareDraftComposerFromEnv,
  generateAnswerDraft,
  indexKnowledgeDocument,
  InMemoryAnswerDraftRepository,
  InMemoryIntakeRepository,
  InMemoryKnowledgeDocumentRepository,
  InMemoryKnowledgeGenerationRepository,
  InMemoryTaxonomyRepository,
  type AnswerDraftComposer,
  type KnowledgeDocumentRecord,
  type AnswerLesson,
} from "@alterock/domain";
import type { Reply, SideName } from "./compare.js";
import type { OfficialPage, Product, Question } from "./products.js";
import { scoreReply } from "./score.js";

export const TENANT = "evaluation";
const NOW = "2026-01-01T00:00:00.000Z";
const TRIES = 3;

export type Side = {
  lessons: readonly AnswerLesson[];
  deployment?: string;
  /** Finds more documents than the labels do. */
  more?: MoreDocuments;
  /** Finds the labelled documents in place of the live search. */
  instead?: FindDocuments;
};

/** Documents of the product for one question, best first; `found` are known already. */
export type MoreDocuments = (
  question: { title: string; body: string },
  documents: KnowledgeDocumentRecord[],
  found: Set<string>,
) => Promise<KnowledgeDocumentRecord[]>;

/** Labelled documents of the product for one question, best first. */
export type FindDocuments = (
  question: { title: string; body: string; labelKeys: string[] },
  documents: KnowledgeDocumentRecord[],
) => Promise<KnowledgeDocumentRecord[]>;

export type AiEnv = Parameters<typeof createPipelineAwareDraftComposerFromEnv>[0];

/** The product as Alterock would hold it, kept in memory only. */
export async function setUp(product: Product, officialPages: OfficialPage[]) {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const taxonomy = new InMemoryTaxonomyRepository();
  const inquiries = new InMemoryIntakeRepository();
  const home = { tenantId: TENANT, homeId: product.productId };
  await taxonomy.createCatalog({
    home,
    labels: product.labels.map((label) => ({
      ...label,
      aliases: [],
      matchHints: [],
    })),
    now: NOW,
  });
  for (const document of product.documents) {
    const result = await indexKnowledgeDocument({
      ...home,
      title: document.title,
      body: document.body,
      labelKeys: document.labels,
      source: { type: document.type, externalId: document.id, url: document.url },
      repository: documents,
      generationRepository: generations,
      taxonomyRepository: taxonomy,
      now: NOW,
    });
    if (result.kind === "rejected") {
      throw new Error(`${product.productId}/${document.id}: ${result.reason}`);
    }
  }
  for (const page of officialPages) {
    await indexKnowledgeDocument({
      tenantId: TENANT,
      homeId: "_company",
      title: page.title,
      body: page.body,
      labelKeys: [],
      source: { type: "web", externalId: page.url, url: page.url },
      repository: documents,
      generationRepository: generations,
      now: NOW,
    });
  }
  for (const question of product.questions) {
    // Labels are given, so that only the writing is compared.
    inquiries.inquiries.set(question.id, {
      inquiryId: question.id,
      tenantId: TENANT,
      spaceKey: "EVAL",
      projectKey: "EVAL",
      issueKey: question.id,
      naturalKey: question.id,
      productIds: [product.productId],
      shareScope: "company",
      githubTarget: { provider: "github", repository: "example/example" },
      title: question.title,
      body: question.body,
      sourceUrl: "https://example.com",
      createdBy: null,
      sourceCreatedAt: null,
      classificationStatus: "classified",
      labelConfirmationStatus: "confirmed",
      state: "labels_confirmed",
      labels: question.labels.map((labelKey) => ({
        labelId: labelKey,
        labelKey,
        confidence: 1,
      })),
      schemaVersion: "InquiryAccepted.v1",
      createdAt: NOW,
    });
  }
  return { documents, generations, taxonomy, inquiries };
}

const hitOf = (document: KnowledgeDocumentRecord) => ({
  document,
  // Without a label it would be taken for a page that anyone may use.
  matchedLabels: [...document.labelKeys],
  score: 0,
  citation: {
    documentId: document.documentId,
    title: document.title,
    source: { ...document.source },
    excerpt: document.body,
  },
  shareBasis: {
    scope: "company" as const,
    reason: "company_share_default" as const,
  },
});

/** Hands the composer other documents, as another way of searching would. */
function withDocuments(
  composer: AnswerDraftComposer,
  { more, instead }: Side,
  documents: KnowledgeDocumentRecord[],
): AnswerDraftComposer {
  return {
    mode: composer.mode,
    compose: async (input) => {
      let { hits } = input;
      if (instead) {
        const { title, body, labels } = input.inquiry;
        const labelKeys = labels.map(({ labelKey }) => labelKey);
        const live = new Map(hits.map((hit) => [hit.document.documentId, hit]));
        hits = [
          ...(await instead({ title, body, labelKeys }, documents)).map(
            (document) => live.get(document.documentId) ?? hitOf(document),
          ),
          // Pages without a label reach the AI whatever the search finds.
          ...hits.filter(({ document }) => document.labelKeys.length === 0),
        ];
      }
      if (more) {
        const found = new Set(hits.map(({ document }) => document.documentId));
        hits = [...hits, ...(await more(input.inquiry, documents, found)).map(hitOf)];
      }
      return composer.compose({ ...input, hits });
    },
  };
}

export async function runComparison(input: {
  products: Product[];
  officialPages: OfficialPage[];
  sides: Record<SideName, Side>;
  runs: number;
  env: AiEnv;
  /** Replies written at the same time. */
  parallel?: number;
  retryWaitMs?: number;
  onReply?: (done: number, total: number) => void;
}): Promise<Reply[]> {
  const jobs: Array<() => Promise<Reply>> = [];
  const stores = await Promise.all(
    input.products.map(async (product) => ({
      product,
      store: await setUp(product, input.officialPages),
    })),
  );
  const composers = new Map<string, AnswerDraftComposer>();
  for (const { product, store } of stores) {
    for (const name of ["A", "B"] as const) {
      const side = input.sides[name];
      const composer = createPipelineAwareDraftComposerFromEnv(
        {
          ...input.env,
          ANSWER_DRAFT_COMPOSER: "azure_openai",
          AZURE_OPENAI_DEPLOYMENT:
            side.deployment ?? input.env.AZURE_OPENAI_DEPLOYMENT,
        },
        { taxonomy: store.taxonomy },
      );
      composers.set(
        `${name}:${product.productId}`,
        side.more || side.instead
          ? withDocuments(
              composer,
              side,
              [...store.documents.documents.values()].filter(
                ({ homeId, labelKeys }) =>
                  homeId === product.productId && labelKeys.length > 0,
              ),
            )
          : composer,
      );
    }
  }

  const write = async (
    question: Question,
    store: (typeof stores)[number]["store"],
    composer: AnswerDraftComposer,
    lessons: readonly AnswerLesson[],
  ) => {
    for (let tried = 1; ; tried += 1) {
      const result = await generateAnswerDraft({
        inquiryId: question.id,
        actor: "evaluation",
        inquiryRepository: store.inquiries,
        documentRepository: store.documents,
        generationRepository: store.generations,
        taxonomyRepository: store.taxonomy,
        // A new one each time: an earlier reply must not change this one.
        draftRepository: new InMemoryAnswerDraftRepository(),
        composer,
        lessonsOf: async () => lessons,
      });
      if (result.kind !== "generated") {
        throw new Error(`${question.id}: ${result.kind}`);
      }
      // The composer hides a failed call behind a stand-in reply or a shorter way.
      const { composerMode, promptVersion, segments } = result.draft;
      const whole =
        composerMode === "azure_openai" &&
        !/\+read:failed|\+pipeline:split/.test(promptVersion ?? "");
      if (whole) {
        return { segments, readVague: /\+vague\b/.test(promptVersion ?? "") };
      }
      if (tried === TRIES) return null;
      await new Promise((resolve) =>
        setTimeout(resolve, (input.retryWaitMs ?? 5_000) * tried),
      );
    }
  };

  // A and B alternate, so a change in the service over time touches both.
  for (let run = 1; run <= input.runs; run += 1) {
    for (const { product, store } of stores) {
      for (const question of product.questions) {
        for (const side of ["A", "B"] as const) {
          jobs.push(async () => {
            const written = await write(
              question,
              store,
              composers.get(`${side}:${product.productId}`)!,
              input.sides[side].lessons,
            );
            return {
              side,
              productId: product.productId,
              question,
              run,
              score: written && scoreReply(question, written.segments),
              segments: (written?.segments ?? []).map(({ kind, text }) => ({
                kind,
                text,
              })),
              readVague: written?.readVague,
            };
          });
        }
      }
    }
  }

  const replies: Reply[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: input.parallel ?? 4 }, async () => {
      while (next < jobs.length) {
        const index = next;
        next += 1;
        replies[index] = await jobs[index]!();
        input.onReply?.(replies.filter(Boolean).length, jobs.length);
      }
    }),
  );
  return replies;
}
