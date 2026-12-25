import assert from "node:assert/strict";
import test from "node:test";
import type { InquiryRecord } from "../intake/types.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { AzureOpenAILabelAssigner } from "./azure-openai-label-assigner.js";
import { findPastQaLabelHints } from "./past-qa-label-hints.js";

function makeInquiry(overrides: Partial<InquiryRecord> = {}): InquiryRecord {
  return {
    inquiryId: "inq-new",
    naturalKey: "debug:NPC:SIKUTTAR:SIKUTTAR-10",
    tenantId: "debug",
    spaceKey: "NPC",
    projectKey: "SIKUTTAR",
    issueKey: "SIKUTTAR-10",
    title: "SAML SSO 証明書ローテーション手順",
    body: "IdP の証明書更新後にサインインできなくなりました",
    productIds: ["sikuttar"],
    shareScope: "company",
    state: "pending_classification",
    classificationStatus: "pending",
    labelConfirmationStatus: "unconfirmed",
    labels: [],
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
    ...overrides,
  };
}

test("AC1 findPastQaLabelHints returns active backlog Q&A, excludes self and non-backlog", async () => {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();

  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "SIKUTTAR-1 · SAML SSO 証明書ローテーション手順",
    body: "IdP の証明書更新後にサインインできない場合はメタデータ再読込を行います",
    labelKeys: ["area.auth", "topic.general"],
    source: { type: "backlog", externalId: "inq-past-1" },
    repository: documents,
    generationRepository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "SIKUTTAR-10 · self",
    body: "SAML SSO 証明書ローテーション手順 IdP の証明書更新",
    labelKeys: ["area.auth"],
    source: { type: "backlog", externalId: "inq-new" },
    repository: documents,
    generationRepository: generations,
  });
  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "Manual doc about SAML SSO 証明書",
    body: "SAML SSO 証明書ローテーション手順",
    labelKeys: ["area.billing"],
    source: { type: "manual", externalId: "manual-1" },
    repository: documents,
    generationRepository: generations,
  });

  const hints = await findPastQaLabelHints({
    inquiry: makeInquiry(),
    documentRepository: documents,
    generationRepository: generations,
    activeLabelKeys: new Set(["area.auth", "topic.general"]),
  });

  assert.equal(hints.length, 1);
  assert.equal(hints[0]?.title, "SIKUTTAR-1 · SAML SSO 証明書ローテーション手順");
  assert.deepEqual(hints[0]?.labelKeys, ["area.auth", "topic.general"]);
});

test("AC2 CatalogLabelAssigner adds confirmed label from similar past Q&A without keyword match", async () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();

  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "SIKUTTAR-2 · SAML SSO 証明書ローテーション手順",
    body: "IdP の証明書更新後にサインインできない場合の対応手順",
    labelKeys: ["area.auth"],
    source: { type: "backlog", externalId: "inq-past-2" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });

  const assigner = new CatalogLabelAssigner(taxonomy, {
    documents,
    generations,
  });
  // Inquiry has no direct matchHint keyword ("login", "認証", "auth", "password")
  const assigned = await assigner.assignLabels({ inquiry: makeInquiry() });
  assert.ok(assigned.some((label) => label.labelKey === "area.auth"));
  assert.ok(assigned.some((label) => label.labelKey === "topic.general"));
});

test("AC3 AzureOpenAILabelAssigner includes past Q&A examples in prompt and keeps taxonomy constraint", async () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();

  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "SIKUTTAR-3 · SAML SSO 証明書ローテーション手順",
    body: "IdP の証明書更新後にサインインできない場合の対応",
    labelKeys: ["area.auth"],
    source: { type: "backlog", externalId: "inq-past-3" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });

  let capturedPrompt = "";
  const assigner = new AzureOpenAILabelAssigner({
    repository: taxonomy,
    documents,
    generations,
    endpoint: "https://example.openai.azure.com",
    apiKey: "test-key",
    deployment: "gpt-4o-mini",
    fetchImpl: (async (_url, init) => {
      const parsed = JSON.parse(String(init?.body ?? "{}")) as {
        messages?: Array<{ role: string; content: string }>;
      };
      capturedPrompt = parsed.messages?.[1]?.content ?? "";
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify([
                  { labelKey: "area.auth", confidence: 0.92 },
                  { labelKey: "unknown.hallucinated", confidence: 0.99 },
                ]),
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch,
  });

  const assigned = await assigner.assignLabels({ inquiry: makeInquiry() });
  assert.match(capturedPrompt, /Past approved Q&A examples/);
  assert.match(capturedPrompt, /SIKUTTAR-3 · SAML SSO 証明書ローテーション手順/);
  assert.deepEqual(
    assigned.map((label) => label.labelKey),
    ["area.auth"],
  );
});

test("AC4 works gracefully with zero past Q&A", async () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const assigner = new CatalogLabelAssigner(taxonomy, {
    documents,
    generations,
  });

  const assigned = await assigner.assignLabels({ inquiry: makeInquiry() });
  assert.deepEqual(
    assigned.map((label) => label.labelKey),
    ["topic.general"],
  );
});

test("polite boilerplate does not make unrelated inquiries similar", async () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "請求書のPDFが発行されない",
    body: "お世話になっております。先月分の請求書について確認したいことがあります。管理画面から発行しようとしていますが、ボタンを押しても何も起きません。先週までは問題なく発行できていました。設定は変更していません。お手数ですが、原因と対応方法を教えていただけますでしょうか。よろしくお願いいたします。",
    labelKeys: ["area.billing", "severity.p1"],
    source: { type: "backlog", externalId: "inq-bill" },
    repository: documents,
    generationRepository: generations,
  });
  const assigner = new CatalogLabelAssigner(taxonomy, { documents, generations });
  const labelsFor = async (title: string, body: string) =>
    (await assigner.assignLabels({ inquiry: makeInquiry({ title, body }) })).map(
      (label) => label.labelKey,
    );

  assert.deepEqual(
    await labelsFor(
      "グラフの色を変更したい",
      "お世話になっております。ダッシュボードのグラフについて確認したいことがあります。色を変更する方法を教えていただけますでしょうか。よろしくお願いいたします。",
    ),
    ["topic.general"],
  );
  assert.deepEqual(
    await labelsFor(
      "会議室の予約枠を増やしたい",
      "会議室の予約枠を増やす手順を教えてください。",
    ),
    ["topic.general"],
  );
  const hints = await findPastQaLabelHints({
    inquiry: makeInquiry({
      title: "請求書を発行できない",
      body: "お世話になっております。請求書のPDFを発行するボタンが動きません。",
    }),
    documentRepository: documents,
    generationRepository: generations,
    activeLabelKeys: new Set(["area.billing"]),
  });
  assert.equal(hints.length, 1);
});

test("classification continues without hints when the knowledge store fails", async () => {
  const taxonomy = new InMemoryTaxonomyRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  generations.getActiveGeneration = async () => {
    throw new Error("db down");
  };
  const catalog = await new CatalogLabelAssigner(taxonomy, {
    documents,
    generations,
  }).assignLabels({ inquiry: makeInquiry() });
  assert.deepEqual(catalog.map((label) => label.labelKey), ["topic.general"]);

  let called = 0;
  const viaAi = await new AzureOpenAILabelAssigner({
    repository: taxonomy,
    documents,
    generations,
    endpoint: "https://example.openai.azure.com",
    apiKey: "test-key",
    deployment: "d",
    fetchImpl: (async () => {
      called += 1;
      return new Response(
        JSON.stringify({
          choices: [
            { message: { content: '[{"labelKey":"area.auth","confidence":0.9}]' } },
          ],
        }),
      );
    }) as typeof fetch,
  }).assignLabels({ inquiry: makeInquiry() });
  assert.equal(called, 1);
  assert.deepEqual(viaAi.map((label) => label.labelKey), ["area.auth"]);
});
