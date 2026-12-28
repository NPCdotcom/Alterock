import assert from "node:assert/strict";
import test from "node:test";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { DEFAULT_TAXONOMY_SEED } from "../taxonomy/seed-default-catalog.js";
import type { InquiryRecord } from "../intake/types.js";
import { draftHit } from "./draft-hit.fixture.js";
import { MockAnswerDraftComposer } from "./answer-draft-composer.js";
import {
  AzureOpenAIUnifiedInquiryComposer,
  resolveInquiryPipelineMode,
} from "./unified-inquiry-composer.js";

const inquiry: InquiryRecord = {
  inquiryId: "inq-u1",
  tenantId: "debug",
  spaceKey: "npcdotcom",
  projectKey: "SIKUTTAR",
  issueKey: "SIKUTTAR-9",
  naturalKey: "debug:SIKUTTAR:SIKUTTAR-9",
  productIds: ["sikuttar"],
  shareScope: "company",
  githubTarget: { provider: "github", repository: "NPCdotcom/Sikuttar" },
  title: "認証不具合",
  body: "login error",
  sourceUrl: "https://example/view/SIKUTTAR-9",
  createdBy: "u1",
  sourceCreatedAt: "2026-12-15T00:00:00.000Z",
  classificationStatus: "pending",
  labelConfirmationStatus: "none",
  state: "classification_pending",
  labels: [],
  schemaVersion: "InquiryAccepted.v1",
  createdAt: "2026-12-15T00:00:00.000Z",
};

async function seed() {
  const repository = new InMemoryTaxonomyRepository();
  await repository.createCatalog({
    home: { tenantId: "debug", homeId: "sikuttar" },
    labels: DEFAULT_TAXONOMY_SEED,
    now: "2026-12-15T00:00:00.000Z",
  });
  return repository;
}

test("resolveInquiryPipelineMode", () => {
  assert.equal(resolveInquiryPipelineMode(undefined), "split");
  assert.equal(resolveInquiryPipelineMode("unified"), "unified");
});

test("unified composer returns taxonomy labels and segments", async () => {
  const repository = await seed();
  const composer = new AzureOpenAIUnifiedInquiryComposer({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    assigner: new CatalogLabelAssigner(repository),
    composer: new MockAnswerDraftComposer(),
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  labels: [
                    { labelKey: "topic.defect", confidence: 0.9 },
                    { labelKey: "area.auth", confidence: 0.8 },
                    { labelKey: "topic.fake", confidence: 1 },
                  ],
                  segments: [
                    {
                      kind: "missing",
                      text: "詳細ログが不足しています。",
                      citationDocumentIds: [],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 },
      ),
  });

  const result = await composer.compose({ inquiry, hits: [] });
  assert.equal(result.pipeline, "unified");
  assert.deepEqual(
    result.labels.map((label) => label.labelKey).sort(),
    ["area.auth", "topic.defect"],
  );
  assert.equal(result.draft.segments.length, 1);
});

test("unified composer falls back to split on HTTP failure", async () => {
  const repository = await seed();
  const composer = new AzureOpenAIUnifiedInquiryComposer({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    assigner: new CatalogLabelAssigner(repository),
    composer: new MockAnswerDraftComposer(),
    fetchImpl: async () => new Response("nope", { status: 500 }),
  });
  const result = await composer.compose({ inquiry, hits: [] });
  assert.equal(result.pipeline, "split");
  assert.ok(result.labels.length > 0);
  assert.ok(result.draft.segments.length > 0);
});

test("unified composer cites by ref and drops refs that were not shown", async () => {
  const repository = await seed();
  let prompt = "";
  const composer = new AzureOpenAIUnifiedInquiryComposer({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    assigner: new CatalogLabelAssigner(repository),
    composer: new MockAnswerDraftComposer(),
    fetchImpl: async (_url, init) => {
      prompt = String(init?.body);
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                labels: [{ labelKey: "area.auth", confidence: 0.9 }],
                segments: [
                  { kind: "fact", text: "再ログインします。", citations: ["E2", "E9"] },
                  { kind: "fact", text: "根拠のない文です。", citations: ["E9"] },
                ],
              }),
            },
          },
        ],
      });
    },
  });
  const result = await composer.compose({
    inquiry,
    hits: [draftHit("doc-a", 1), draftHit("doc-b", 1)],
  });
  assert.equal(result.pipeline, "unified");
  assert.ok(prompt.includes("Product: sikuttar"));
  assert.ok(prompt.includes("[E2] title doc-b"));
  assert.deepEqual(
    result.draft.segments.map((s) => [s.kind, s.citationDocumentIds]),
    [
      ["fact", ["doc-b"]],
      ["inference", []],
    ],
  );
});

function composerAnswering(
  repository: InMemoryTaxonomyRepository,
  answer: () => Response,
) {
  return new AzureOpenAIUnifiedInquiryComposer({
    repository,
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-4o-mini",
    assigner: new CatalogLabelAssigner(repository),
    composer: new MockAnswerDraftComposer(),
    fetchImpl: async () => answer(),
  });
}

const reply = (content: string, finish_reason = "stop") =>
  Response.json({ choices: [{ finish_reason, message: { content } }] });

test("a reply is kept when no label of the product fits", async () => {
  const composer = composerAnswering(await seed(), () =>
    reply(
      JSON.stringify({
        labels: [],
        segments: [{ kind: "inference", text: "ブランチを作ります。", citations: [] }],
      }),
    ),
  );
  const result = await composer.compose({ inquiry, hits: [] });
  assert.equal(result.pipeline, "unified");
  assert.deepEqual(result.labels, []);
  assert.equal(result.draft.segments[0]?.text, "ブランチを作ります。");
});

test("the log says why drafting failed, without the text of the reply", async (t) => {
  const warn = t.mock.method(console, "warn", () => undefined);
  const repository = await seed();
  const reasonFor = async (answer: () => Response) => {
    await composerAnswering(repository, answer).compose({ inquiry, hits: [] });
    return (warn.mock.calls.at(-1)?.arguments[1] as { reason: string }).reason;
  };
  assert.equal(
    await reasonFor(() => reply('{"segments": SECRET }')),
    "the reply is not valid JSON",
  );
  assert.equal(await reasonFor(() => reply("{", "length")), "azure openai answer was cut off");
  assert.equal(
    await reasonFor(() => new Response("SECRET", { status: 429 })),
    "azure openai http 429",
  );
  assert.ok(!JSON.stringify(warn.mock.calls.map((c) => c.arguments)).includes("SECRET"));
});
