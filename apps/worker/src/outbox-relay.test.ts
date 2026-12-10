import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryIntakeRepository,
  InMemoryJobQueueTransport,
  type IntakeRuntimeConfig,
} from "@alterock/domain";
import { MockBacklogIssueReader } from "@alterock/connectors";
import { setFetchCanonicalIssueDeps } from "./fetch-canonical-issue-handler.js";
import {
  getJobQueueTransportMode,
  resetJobQueueTransportForTests,
  resolveJobQueueTransport,
  runOutboxRelay,
  setJobQueueTransport,
} from "./outbox-relay.js";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "secret-1",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

test("worker outbox relay publishes pending intake jobs", async () => {
  resetJobQueueTransportForTests();
  const repository = new InMemoryIntakeRepository();
  const transport = new InMemoryJobQueueTransport();
  setFetchCanonicalIssueDeps({
    repository,
    backlog: new MockBacklogIssueReader(),
  });
  setJobQueueTransport(transport);

  await acceptSourceEvent({
    raw: {
      tenantId: "alterbooth",
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-77",
      eventType: "issue.created",
      notificationId: "n-relay",
      title: "t",
      body: "b",
    },
    providedSecret: "secret-1",
    config,
    repository,
  });

  const result = await runOutboxRelay({ now: "2026-12-09T12:00:00.000Z" });
  assert.equal(result.jobs.published, 1);
  assert.equal(result.events.published, 0);
  assert.equal(transport.messages.length, 1);
  assert.equal(transport.messages[0]?.message.schemaVersion, "IntakeJobQueue.v1");
});

test("AC5 resolves Azure transport when env present, else memory", () => {
  resetJobQueueTransportForTests();
  resolveJobQueueTransport({});
  assert.equal(getJobQueueTransportMode(), "memory");

  resetJobQueueTransportForTests();
  resolveJobQueueTransport({
    AZURE_STORAGE_QUEUE_ACCOUNT_URL: "https://example.queue.core.windows.net",
  });
  assert.equal(getJobQueueTransportMode(), "azure");

  resetJobQueueTransportForTests();
  const injected = new InMemoryJobQueueTransport();
  setJobQueueTransport(injected);
  resolveJobQueueTransport({
    AZURE_STORAGE_QUEUE_ACCOUNT_URL: "https://example.queue.core.windows.net",
  });
  assert.equal(getJobQueueTransportMode(), "injected");
});
