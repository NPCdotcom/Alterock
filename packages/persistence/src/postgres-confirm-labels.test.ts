import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  acceptSourceEvent,
  confirmInquiryLabels,
  MockLabelAssigner,
  processClassifyInquiry,
  processFetchCanonicalIssue,
  type BacklogIssueReader,
  type CanonicalIssue,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyIntakeMigrations } from "./migrate-intake-schema.js";
import { PostgresIntakeRepository } from "./postgres-intake-repository.js";

async function createRepo() {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyIntakeMigrations(pool, "2026-12-10T00:00:00.000Z");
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

test("Postgres confirmInquiryLabels persists confirmed state", async () => {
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
    now: "2026-12-10T00:00:00.000Z",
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

  const outboxEvents = await repository.claimOutboxEventsForTransport({
    relayId: "relay-confirm",
    now: "2026-12-10T00:00:00.000Z",
    leaseMs: 30_000,
    limit: 10,
  });
  const outbox = outboxEvents.find(
    (item) => item.aggregateId === fetched.inquiry.inquiryId,
  );
  assert.ok(outbox);

  const classified = await processClassifyInquiry({
    message: {
      outboxId: outbox.outboxId,
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: fetched.inquiry.inquiryId,
    },
    repository,
    assigner: new MockLabelAssigner(),
  });
  assert.equal(classified.kind, "classified");
  if (classified.kind !== "classified") {
    return;
  }
  assert.equal(classified.inquiry.labelConfirmationStatus, "proposed");

  const confirmed = await confirmInquiryLabels({
    inquiryId: fetched.inquiry.inquiryId,
    actor: "user:alice",
    repository,
    now: "2026-12-10T01:00:00.000Z",
  });
  assert.equal(confirmed.kind, "confirmed");
  if (confirmed.kind !== "confirmed") {
    return;
  }

  const reloaded = await repository.getInquiry(fetched.inquiry.inquiryId);
  assert.ok(reloaded);
  assert.equal(reloaded.labelConfirmationStatus, "confirmed");
  assert.equal(reloaded.state, "labels_confirmed");
});
