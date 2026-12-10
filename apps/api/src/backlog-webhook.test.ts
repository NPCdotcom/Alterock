import assert from "node:assert/strict";
import test from "node:test";
import {
  acceptSourceEvent,
  InMemoryIntakeRepository,
  type IntakeRuntimeConfig,
} from "@alterock/domain";

const config: IntakeRuntimeConfig = {
  tenantId: "alterbooth",
  webhookSecret: "dev-secret",
  companyGithubDefault: {
    provider: "github",
    repository: "NPCdotcom/Alterock",
  },
  allowlist: [{ spaceKey: "ALTER", projectKey: "SUPPORT", productIds: [] }],
};

test("API wiring path accepts backlog webhook via domain receipt", async () => {
  const repository = new InMemoryIntakeRepository();
  const receipt = await acceptSourceEvent({
    raw: {
      spaceKey: "ALTER",
      projectKey: "SUPPORT",
      issueKey: "SUPPORT-1",
      title: "hello",
      eventType: "issue.created",
    },
    providedSecret: "dev-secret",
    config,
    repository,
  });

  assert.equal(receipt.kind, "accepted");
  if (receipt.kind === "accepted") {
    assert.equal(receipt.httpStatus, 202);
    assert.equal(receipt.shareScope, "company");
  }
});
