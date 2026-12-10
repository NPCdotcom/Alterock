import assert from "node:assert/strict";
import test from "node:test";
import { ensureKnowledgeGeneration } from "./ensure-knowledge-generation.js";
import { InMemoryKnowledgeGenerationRepository } from "./in-memory-knowledge-generation-repository.js";
import {
  activateKnowledgeGeneration,
  createKnowledgeGenerationSuccessor,
  rollbackKnowledgeGeneration,
} from "./switch-knowledge-generation.js";

const home = { tenantId: "alterbooth", homeId: "_company" };

test("AC1 Ensure creates active generation v1", async () => {
  const repository = new InMemoryKnowledgeGenerationRepository();
  const result = await ensureKnowledgeGeneration({
    home,
    repository,
    now: "2026-12-10T06:00:00.000Z",
  });
  assert.equal(result.kind, "created");
  assert.equal(result.generation.version, 1);
  assert.equal(result.generation.state, "active");
  assert.equal(result.generation.kind, "label_index");
  assert.equal(result.generation.homeId, "_company");
});

test("AC2 Ensure is idempotent", async () => {
  const repository = new InMemoryKnowledgeGenerationRepository();
  const first = await ensureKnowledgeGeneration({ home, repository });
  const second = await ensureKnowledgeGeneration({ home, repository });
  assert.equal(first.kind, "created");
  assert.equal(second.kind, "existing");
  assert.equal(second.generation.generationId, first.generation.generationId);
});

test("AC3 CreateSuccessor creates draft next version", async () => {
  const repository = new InMemoryKnowledgeGenerationRepository();
  await ensureKnowledgeGeneration({ home, repository });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository,
    now: "2026-12-10T06:01:00.000Z",
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  assert.equal(successor.generation.version, 2);
  assert.equal(successor.generation.state, "draft");

  const active = await repository.getActiveGeneration(home);
  assert.equal(active?.version, 1);
  assert.equal(active?.state, "active");

  const again = await createKnowledgeGenerationSuccessor({ home, repository });
  assert.equal(again.kind, "already_draft");
});

test("AC4 Activate draft retires previous active", async () => {
  const repository = new InMemoryKnowledgeGenerationRepository();
  const ensured = await ensureKnowledgeGeneration({ home, repository });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }

  const activated = await activateKnowledgeGeneration({
    generationId: successor.generation.generationId,
    repository,
    now: "2026-12-10T06:02:00.000Z",
  });
  assert.equal(activated.kind, "activated");
  if (activated.kind !== "activated") {
    return;
  }
  assert.equal(activated.generation.state, "active");
  assert.equal(activated.generation.version, 2);

  const previous = await repository.getGeneration(ensured.generation.generationId);
  assert.equal(previous?.state, "retired");

  const again = await activateKnowledgeGeneration({
    generationId: successor.generation.generationId,
    repository,
  });
  assert.equal(again.kind, "already_active");
});

test("AC5 Rollback restores previous retired generation", async () => {
  const repository = new InMemoryKnowledgeGenerationRepository();
  const v1 = await ensureKnowledgeGeneration({ home, repository });
  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository,
  });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  await activateKnowledgeGeneration({
    generationId: successor.generation.generationId,
    repository,
  });

  const rolled = await rollbackKnowledgeGeneration({
    home,
    repository,
    now: "2026-12-10T06:03:00.000Z",
  });
  assert.equal(rolled.kind, "rolled_back");
  if (rolled.kind !== "rolled_back") {
    return;
  }
  assert.equal(rolled.generation.generationId, v1.generation.generationId);
  assert.equal(rolled.generation.state, "active");

  const v2 = await repository.getGeneration(successor.generation.generationId);
  assert.equal(v2?.state, "retired");

  const empty = new InMemoryKnowledgeGenerationRepository();
  await ensureKnowledgeGeneration({ home, repository: empty });
  const noRetired = await rollbackKnowledgeGeneration({
    home,
    repository: empty,
  });
  assert.equal(noRetired.kind, "rejected");
});
