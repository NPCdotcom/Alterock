import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "../intake/accept-source-event.js";
import { processFetchCanonicalIssue } from "../intake/fetch-canonical-issue.js";
import { InMemoryAnswerDraftRepository } from "../draft/in-memory-draft-repository.js";
import { InMemoryIntakeRepository } from "../intake/in-memory-repository.js";
import type {
  BacklogIssueReader,
  CanonicalIssue,
  IntakeRuntimeConfig,
} from "../intake/types.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { indexKnowledgeDocument } from "../retrieval/index-knowledge-document.js";
import { InMemoryKnowledgeDocumentRepository } from "../retrieval/in-memory-document-repository.js";
import { CatalogLabelAssigner } from "../taxonomy/catalog-label-assigner.js";
import { InMemoryTaxonomyRepository } from "../taxonomy/in-memory-taxonomy-repository.js";
import { confirmInquiryLabels } from "./confirm-inquiry-labels.js";
import { processClassifyInquiry } from "./process-classify-inquiry.js";
import {
  processReclassifyInquiry,
  reclassifyInquiry,
} from "./reclassify-inquiry.js";

const config: IntakeRuntimeConfig = {
  tenantId: "debug",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Sikuttar",
  },
  allowlist: [
    { spaceKey: "NPC", projectKey: "SIKUTTAR", productIds: ["sikuttar"] },
  ],
};

class StaticBacklogReader implements BacklogIssueReader {
  async fetchCanonicalIssue(input: {
    tenantId: string;
    spaceKey: string;
    projectKey: string;
    issueKey: string;
  }): Promise<CanonicalIssue> {
    return {
      tenantId: input.tenantId,
      spaceKey: input.spaceKey,
      projectKey: input.projectKey,
      issueKey: input.issueKey,
      title: "SAML SSO 証明書ローテーション手順",
      body: "IdP の証明書更新後にサインインできなくなりました",
      createdAt: "2026-12-19T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://example.backlog.com/view/${input.issueKey}`,
    };
  }
}

async function seedConfirmedInquiry(inquiries: InMemoryIntakeRepository) {
  const taxonomy = new InMemoryTaxonomyRepository();
  await acceptSourceEvent({
    raw: {
      tenantId: "debug",
      spaceKey: "NPC",
      projectKey: "SIKUTTAR",
      issueKey: "SIKUTTAR-reclassify-1",
      eventType: "issue.created",
      notificationId: "n-reclassify-1",
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository: inquiries,
  });
  const fetchJobId = [...inquiries.jobs.values()].find(
    (job) => job.type === "fetch-canonical-issue" && job.state === "queued",
  )?.jobId;
  assert.ok(fetchJobId);
  const fetched = await processFetchCanonicalIssue({
    jobId: fetchJobId,
    workerId: "w-1",
    repository: inquiries,
    backlog: new StaticBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    throw new Error("fetch failed");
  }
  const outbox = inquiries.outbox.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  );
  assert.ok(outbox);
  await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository: inquiries,
    draftRepository: new InMemoryAnswerDraftRepository(),
    assigner: new CatalogLabelAssigner(taxonomy),
  });
  await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository: inquiries,
  });
  return { inquiryId: fetched.inquiry.inquiryId, taxonomy };
}

test("AC1/AC2 reclassifyInquiry updates confirmed inquiry back to proposed with new hints", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const { inquiryId, taxonomy } = await seedConfirmedInquiry(inquiries);

  // Before past Q&A exists, only topic.general was assigned
  const before = await inquiries.getInquiry(inquiryId);
  assert.equal(before?.labelConfirmationStatus, "confirmed");
  assert.deepEqual(
    before?.labels.map((l) => l.labelKey),
    ["topic.general"],
  );

  // Now a past Q&A with area.auth is indexed
  await indexKnowledgeDocument({
    tenantId: "debug",
    homeId: "sikuttar",
    title: "SIKUTTAR-old · SAML SSO 証明書ローテーション手順",
    body: "IdP の証明書更新後にサインインできない場合の対応",
    labelKeys: ["area.auth"],
    source: { type: "backlog", externalId: "inq-old" },
    repository: documents,
    generationRepository: generations,
    taxonomyRepository: taxonomy,
  });

  // Normal apply without force still returns already_classified
  const normal = await inquiries.applyInquiryClassification({
    inquiryId,
    labels: [],
    classificationStatus: "classified",
    correlationId: "c-normal",
    now: "2026-12-19T01:00:00.000Z",
  });
  assert.equal(normal.outcome, "already_classified");

  // Forced reclassify picks up area.auth and resets confirmation to proposed
  const res = await reclassifyInquiry({
    inquiryId,
    repository: inquiries,
    draftRepository: new InMemoryAnswerDraftRepository(),
    assigner: new CatalogLabelAssigner(taxonomy, { documents, generations }),
  });
  assert.equal(res.kind, "reclassified");
  if (res.kind !== "reclassified") {
    return;
  }
  assert.equal(res.previousState, "labels_confirmed");
  assert.equal(res.inquiry.state, "classified");
  assert.equal(res.inquiry.labelConfirmationStatus, "proposed");
  assert.ok(res.inquiry.labels.some((l) => l.labelKey === "area.auth"));
});

test("AC3 processReclassifyInquiry handles ReclassifyInquiryQueue.v1 and rejects invalid schema", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const { inquiryId, taxonomy } = await seedConfirmedInquiry(inquiries);

  const bad = await processReclassifyInquiry({
    message: { schemaVersion: "wrong", inquiryId },
    repository: inquiries,
    draftRepository: new InMemoryAnswerDraftRepository(),
    assigner: new CatalogLabelAssigner(taxonomy),
  });
  assert.equal(bad.kind, "rejected");

  const ok = await processReclassifyInquiry({
    message: {
      schemaVersion: "ReclassifyInquiryQueue.v1",
      inquiryId,
      correlationId: "corr-1",
    },
    repository: inquiries,
    draftRepository: new InMemoryAnswerDraftRepository(),
    assigner: new CatalogLabelAssigner(taxonomy),
  });
  assert.equal(ok.kind, "reclassified");
});

test("reclassify is blocked while a draft is in review or approved", async () => {
  for (const status of ["in_review", "approved"] as const) {
    const inquiries = new InMemoryIntakeRepository();
    const drafts = new InMemoryAnswerDraftRepository();
    const { inquiryId, taxonomy } = await seedConfirmedInquiry(inquiries);
    await drafts.createDraft({
      draftId: "d-1",
      inquiryId,
      tenantId: "debug",
      status,
      title: "Re",
      segments: [],
      searchCriteriaLabelKeys: [],
      createdBy: "user:alice",
      updatedBy: "user:alice",
      createdAt: "2026-12-19T00:00:00.000Z",
      updatedAt: "2026-12-19T00:00:00.000Z",
    });
    const result = await reclassifyInquiry({
      inquiryId,
      repository: inquiries,
      draftRepository: drafts,
      assigner: new CatalogLabelAssigner(taxonomy),
    });
    assert.equal(result.kind, "blocked");
    const after = await inquiries.getInquiry(inquiryId);
    assert.equal(after?.labelConfirmationStatus, "confirmed");
  }
});

test("reclassify does not overwrite a change made while labels were assigned", async () => {
  const inquiries = new InMemoryIntakeRepository();
  const { inquiryId } = await seedConfirmedInquiry(inquiries);
  const result = await reclassifyInquiry({
    inquiryId,
    repository: inquiries,
    draftRepository: new InMemoryAnswerDraftRepository(),
    assigner: {
      async assignLabels() {
        const current = inquiries.inquiries.get(inquiryId)!;
        inquiries.inquiries.set(inquiryId, {
          ...current,
          updatedAt: "2030-01-01T00:00:00.000Z",
        });
        return [];
      },
    },
  });
  assert.equal(result.kind, "conflict");
  const after = await inquiries.getInquiry(inquiryId);
  assert.equal(after?.labelConfirmationStatus, "confirmed");
  assert.notEqual(after?.labels.length, 0);
});

test("choosing labels again records the old labels and who chose the new ones", async () => {
  const repository = new InMemoryIntakeRepository();
  const { inquiryId } = await seedConfirmedInquiry(repository);
  const before = (await repository.getInquiry(inquiryId))!.labels;
  const auditRepository = new InMemoryAuditRepository();
  const run = (audits: InMemoryAuditRepository) =>
    reclassifyInquiry({
      inquiryId,
      repository,
      draftRepository: new InMemoryAnswerDraftRepository(),
      auditRepository: audits,
      assigner: {
        async assignLabels({ onSource }) {
          onSource?.({ promptVersion: "labels@1", model: "m" });
          return [{ labelId: "l", labelKey: "area.api", confidence: 1 }];
        },
      },
    });
  assert.equal((await run(auditRepository)).kind, "reclassified");
  const [record] = await auditRepository.listByInquiry({ inquiryId });
  assert.equal(record?.action, "labels.proposed");
  assert.deepEqual(record?.detail, {
    proposed: ["area.api"],
    promptVersion: "labels@1",
    model: "m",
    previous: before.map((label) => label.labelKey),
    previousStatus: "confirmed",
  });

  // The labels are saved, so a broken record must not fail the job.
  const broken = new InMemoryAuditRepository();
  broken.append = async () => {
    throw new Error("down");
  };
  assert.equal((await run(broken)).kind, "reclassified");
});
