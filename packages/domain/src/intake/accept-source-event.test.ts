import assert from "node:assert/strict";
import test from "node:test";
import { acceptSourceEvent } from "./accept-source-event.js";
import { InMemoryIntakeRepository } from "./in-memory-repository.js";
import type { IntakeRuntimeConfig, RawBacklogWebhook } from "./types.js";

const baseConfig: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [
    {
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      productIds: [],
    },
  ],
};

const validRaw: RawBacklogWebhook = {
  tenantId: "alterbooth",
  spaceKey: "ALTER",
  projectKey: "SUPPORT",
  issueKey: "SUPPORT-12",
  eventType: "issue.created",
  notificationId: "n-100",
  title: "Cannot login",
  body: "details",
};

test("AC1 rejects invalid schema with 400", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: { ...validRaw, title: undefined },
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
  });

  assert.equal(result.kind, "rejected");
  if (result.kind === "rejected") {
    assert.equal(result.httpStatus, 400);
    assert.equal(result.category, "invalid_input");
  }
});

test("AC1 rejects secret mismatch with 401", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "wrong",
    config: baseConfig,
    repository,
  });

  assert.equal(result.kind, "rejected");
  if (result.kind === "rejected") {
    assert.equal(result.httpStatus, 401);
    assert.equal(result.category, "unauthorized_source");
  }
});

test("AC1 rejects non-allowlisted project with 403", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: { ...validRaw, projectKey: "OTHER" },
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
  });

  assert.equal(result.kind, "rejected");
  if (result.kind === "rejected") {
    assert.equal(result.httpStatus, 403);
    assert.equal(result.category, "unauthorized_source");
  }
});

test("AC1 rejects ambiguous routing with 409", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: {
      ...baseConfig,
      allowlist: [
        { spaceKey: "ALTER", projectKey: "SUPPORT", ambiguous: true },
      ],
    },
    repository,
  });

  assert.equal(result.kind, "rejected");
  if (result.kind === "rejected") {
    assert.equal(result.httpStatus, 409);
    assert.equal(result.category, "ambiguous_routing");
  }
});

test("AC2 accepts a new event only after durable inbox/outbox write", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
    correlationId: "corr-1",
    now: "2026-12-09T12:00:00.000Z",
  });

  assert.equal(result.kind, "accepted");
  if (result.kind === "accepted") {
    assert.equal(result.httpStatus, 202);
    assert.equal(result.status, "accepted");
    assert.equal(result.correlationId, "corr-1");
    assert.equal(result.githubTarget.repository, "NPCdotcom/Alterock");
  }

  assert.equal(repository.events.size, 1);
  assert.equal(repository.jobs.size, 1);
  assert.equal([...repository.jobs.values()][0]?.type, "fetch-canonical-issue");
  assert.equal(repository.transitions.length, 1);
});

test("AC3 returns duplicate for sequential and concurrent replays", async () => {
  const repository = new InMemoryIntakeRepository();
  const first = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
    correlationId: "corr-1",
  });
  assert.equal(first.kind, "accepted");

  const second = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
    correlationId: "corr-2",
  });
  assert.equal(second.kind, "duplicate");
  if (first.kind === "accepted" && second.kind === "duplicate") {
    assert.equal(second.httpStatus, 202);
    assert.equal(second.receiptId, first.receiptId);
    assert.equal(second.correlationId, first.correlationId);
  }

  const concurrentRepo = new InMemoryIntakeRepository();
  const concurrent = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      acceptSourceEvent({
        raw: validRaw,
        providedSecret: "secret-1",
        config: baseConfig,
        repository: concurrentRepo,
        correlationId: `corr-${i}`,
      }),
    ),
  );

  const accepted = concurrent.filter((item) => item.kind === "accepted");
  const duplicates = concurrent.filter((item) => item.kind === "duplicate");
  assert.equal(accepted.length, 1);
  assert.equal(duplicates.length, 19);
  assert.equal(concurrentRepo.events.size, 1);
  assert.equal(concurrentRepo.jobs.size, 1);
});

test("AC4 returns 503 when persistence fails and does not mark accepted", async () => {
  const repository = new InMemoryIntakeRepository();
  repository.failNextWrite = true;

  const result = await acceptSourceEvent({
    raw: validRaw,
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
  });

  assert.equal(result.kind, "unavailable");
  if (result.kind === "unavailable") {
    assert.equal(result.httpStatus, 503);
    assert.equal(result.category, "transient_dependency");
  }
  assert.equal(repository.events.size, 0);
  assert.equal(repository.jobs.size, 0);
});

test("AC5 accepts without product association and records company share", async () => {
  const repository = new InMemoryIntakeRepository();
  const result = await acceptSourceEvent({
    raw: { ...validRaw, notificationId: undefined },
    providedSecret: "secret-1",
    config: baseConfig,
    repository,
  });

  assert.equal(result.kind, "accepted");
  if (result.kind === "accepted") {
    assert.deepEqual(result.productIds, []);
    assert.equal(result.shareScope, "company");
    assert.match(result.sourceEventKey, /^fp:alterbooth:ALTER:SUPPORT:SUPPORT-12:issue\.created$/);
  }

  const stored = [...repository.events.values()][0];
  assert.equal(stored?.shareScope, "company");
  assert.deepEqual(stored?.productIds, []);
});
