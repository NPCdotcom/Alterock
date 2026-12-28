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
  type AnswerLesson,
} from "@alterock/domain";
import type { Reply, SideName } from "./compare.js";
import type { OfficialPage, Product, Question } from "./products.js";
import { scoreReply } from "./score.js";

const TENANT = "evaluation";
const NOW = "2026-01-01T00:00:00.000Z";
const TRIES = 3;

export type Side = {
  lessons: readonly AnswerLesson[];
  deployment?: string;
};

export type AiEnv = Parameters<typeof createPipelineAwareDraftComposerFromEnv>[0];

/** The product as Alterock would hold it, kept in memory only. */
async function setUp(product: Product, officialPages: OfficialPage[]) {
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
      composers.set(
        `${name}:${product.productId}`,
        createPipelineAwareDraftComposerFromEnv(
          {
            ...input.env,
            ANSWER_DRAFT_COMPOSER: "azure_openai",
            AZURE_OPENAI_DEPLOYMENT:
              side.deployment ?? input.env.AZURE_OPENAI_DEPLOYMENT,
          },
          { taxonomy: store.taxonomy },
        ),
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
