import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  acceptSourceEvent,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { INTAKE_SCHEMA_SQL } from "./intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.none(INTAKE_SCHEMA_SQL);
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  return new PostgresIntakeRepository(pool);
}

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

class MockBacklogReader implements BacklogIssueReader {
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
      title: "auth bug",
      body: "login error",
      createdAt: "2026-12-01T00:00:00.000Z",
      createdBy: "user-1",
      sourceUrl: `https://alterbooth.backlog.com/view/${input.issueKey}`,
    };
  }
}

test("Postgres applyInquiryClassification persists labels", async () => {
  const repository = await createRepo();
  const issueKey = `SUPPORT-${randomUUID().slice(0, 8)}`;
  const accepted = await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey,
      eventType: "issue.created",
      notificationId: `n-${issueKey}`,
      title: "ignored",
      body: "ignored",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });
  assert.equal(accepted.kind, "accepted");
  if (accepted.kind !== "accepted") {
    return;
  }

  const jobs = await repository.listJobsForTransport({
    now: "2026-12-09T12:00:00.000Z",
    limit: 10,
  });
  const job = jobs.find((item) => item.type === "fetch-canonical-issue");
  assert.ok(job);
  const fetched = await processFetchCanonicalIssue({
    jobId: job.jobId,
    workerId: "fetch-worker",
    repository,
    backlog: new MockBacklogReader(),
  });
  assert.equal(fetched.kind, "succeeded");
  if (fetched.kind !== "succeeded") {
    return;
  }

  const outboxResult = await repository.claimOutboxEventsForTransport({
    relayId: "relay-1",
    now: "2026-12-09T12:00:00.000Z",
    leaseMs: 30_000,
    limit: 10,
  });
  const outbox = outboxResult.find((item) => item.aggregateId === fetched.inquiry.inquiryId);
  assert.ok(outbox);

  const result = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository,
    assigner: new MockLabelAssigner(),
    now: "2026-12-09T12:05:00.000Z",
  });

  assert.equal(result.kind, "classified");
  if (result.kind !== "classified") {
    return;
  }
  const reloaded = await repository.getInquiry(fetched.inquiry.inquiryId);
  assert.ok(reloaded);
  assert.equal(reloaded.classificationStatus, "classified");
  assert.ok(reloaded.labels.length >= 2);

  const reapply = (expectedUpdatedAt: string | undefined) =>
    repository.applyInquiryClassification({
      inquiryId: reloaded.inquiryId,
      labels: [],
      classificationStatus: "classified",
      correlationId: "c-force",
      now: "2026-12-09T12:10:00.000Z",
      force: true,
      expectedUpdatedAt,
    });
  const stale = await reapply("2026-12-09T12:04:00.000Z");
  assert.equal(stale.outcome, "conflict");
  assert.ok((await repository.getInquiry(reloaded.inquiryId))!.labels.length >= 2);
  assert.ok(reloaded.updatedAt);
  const fresh = await reapply(reloaded.updatedAt);
  assert.equal(fresh.outcome, "applied");
});
