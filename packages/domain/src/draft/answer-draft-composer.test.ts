import assert from "node:assert/strict";
import test from "node:test";
import type { InquiryRecord } from "../intake/types.js";
import type { LabelSearchHit } from "../retrieval/types.js";
import { draftHit } from "./draft-hit.fixture.js";
import {
  AzureOpenAIDraftComposer,
  createAnswerDraftComposerFromEnv,
  MockAnswerDraftComposer,
  resolveAnswerDraftComposerMode,
} from "./answer-draft-composer.js";

const inquiry: InquiryRecord = {
  inquiryId: "inq-1",
  tenantId: "debug",
  spaceKey: "npcdotcom",
  projectKey: "SIKUTTAR",
  issueKey: "SIKUTTAR-1",
  naturalKey: "debug:npcdotcom:SIKUTTAR:SIKUTTAR-1",
  productIds: ["sikuttar"],
  shareScope: "company",
  githubTarget: { provider: "github", repository: "NPCdotcom/Sikuttar" },
  title: "Login fails",
  body: "auth error on login",
  sourceUrl: "https://example",
  createdBy: null,
  sourceCreatedAt: null,
  classificationStatus: "classified",
  labelConfirmationStatus: "confirmed",
  state: "ready_for_answer",
  labels: [
    {
      labelId: "label:topic.defect",
      labelKey: "topic.defect",
      confidence: 0.9,
    },
  ],
  schemaVersion: "InquiryAccepted.v1",
  createdAt: "2026-12-12T00:00:00.000Z",
};

const hits: LabelSearchHit[] = [];

test("MockAnswerDraftComposer produces segments and prompt version", async () => {
  const composer = new MockAnswerDraftComposer();
  const result = await composer.compose({ inquiry, hits });
  assert.equal(result.composerMode, "mock");
  assert.ok(result.promptVersion);
  assert.ok(result.segments.some((segment) => segment.kind === "missing"));
});

test("AzureOpenAIDraftComposer falls back to mock on HTTP failure", async () => {
  const composer = new AzureOpenAIDraftComposer({
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-mini",
    fetchImpl: async () =>
      new Response("nope", { status: 500, statusText: "err" }),
  });
  const result = await composer.compose({ inquiry, hits });
  assert.equal(result.composerMode, "mock");
  assert.ok(result.promptVersion?.includes("fallback"));
  assert.equal(result.modelDeployment, "gpt-mini");
});

test("AzureOpenAIDraftComposer parses successful JSON segments", async () => {
  const composer = new AzureOpenAIDraftComposer({
    endpoint: "https://example.openai.azure.com",
    apiKey: "key",
    deployment: "gpt-mini",
    fetchImpl: async () =>
      Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify([
                {
                  kind: "inference",
                  text: "推定: ログイン障害の可能性",
                  citations: ["E1"],
                },
              ]),
            },
          },
        ],
      }),
  });
  const result = await composer.compose({ inquiry, hits: [draftHit("doc-a", 1)] });
  assert.equal(result.composerMode, "azure_openai");
  assert.deepEqual(result.segments[0]?.citationDocumentIds, ["doc-a"]);
  assert.equal(result.segments[0]?.kind, "inference");
  assert.equal(result.modelDeployment, "gpt-mini");
});

test("createAnswerDraftComposerFromEnv respects flag and missing AOAI config", () => {
  assert.equal(resolveAnswerDraftComposerMode("azure_openai"), "azure_openai");
  assert.equal(resolveAnswerDraftComposerMode(undefined), "mock");
  const mock = createAnswerDraftComposerFromEnv({
    ANSWER_DRAFT_COMPOSER: "azure_openai",
  });
  assert.equal(mock.mode, "mock");
  const aoai = createAnswerDraftComposerFromEnv({
    ANSWER_DRAFT_COMPOSER: "azure_openai",
    AZURE_OPENAI_ENDPOINT: "https://example.openai.azure.com",
    AZURE_OPENAI_API_KEY: "k",
    AZURE_OPENAI_DEPLOYMENT: "gpt-mini",
  });
  assert.equal(aoai.mode, "azure_openai");
});
