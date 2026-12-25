import assert from "node:assert/strict";
import test from "node:test";
import {
  activateKnowledgeGeneration,
  createKnowledgeGenerationSuccessor,
  ensureKnowledgeGeneration,
  rollbackKnowledgeGeneration,
} from "@alterock/domain";
import { newDb } from "pg-mem";
import { applyKnowledgeGenerationMigrations } from "./migrate-knowledge-generation-schema.js";
import { PostgresKnowledgeGenerationRepository } from "./postgres-knowledge-generation-repository.js";

test("Postgres knowledge generation ensure activate rollback", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  // pg-mem may not support partial unique indexes; create table without them if needed
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeGenerationMigrations(pool);

  const repository = new PostgresKnowledgeGenerationRepository(pool);
  const home = { tenantId: "alterbooth", homeId: "_company" };

  const ensured = await ensureKnowledgeGeneration({
    home,
    repository,
    now: "2026-12-10T06:00:00.000Z",
  });
  assert.equal(ensured.kind, "created");
  assert.equal(ensured.generation.state, "active");

  const successor = await createKnowledgeGenerationSuccessor({
    home,
    repository,
    now: "2026-12-10T06:01:00.000Z",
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

  const rolled = await rollbackKnowledgeGeneration({
    home,
    repository,
    now: "2026-12-10T06:03:00.000Z",
  });
  assert.equal(rolled.kind, "rolled_back");
  if (rolled.kind !== "rolled_back") {
    return;
  }
  assert.equal(rolled.generation.generationId, ensured.generation.generationId);

  const active = await repository.getActiveGeneration(home);
  assert.equal(active?.generationId, ensured.generation.generationId);
});

test("Postgres switchActiveGeneration keeps the old generation active when the target is stale", async () => {
  const db = newDb({ autoCreateForeignKeyIndices: true });
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  await applyKnowledgeGenerationMigrations(pool);
  const repository = new PostgresKnowledgeGenerationRepository(pool);
  const home = { tenantId: "alterbooth", homeId: "_company" };
  const active = await ensureKnowledgeGeneration({ home, repository });
  const successor = await createKnowledgeGenerationSuccessor({ home, repository });
  assert.equal(successor.kind, "created");
  if (successor.kind !== "created") {
    return;
  }
  const switched = await repository.switchActiveGeneration({
    fromGenerationId: active.generation.generationId,
    toGenerationId: successor.generation.generationId,
    expectedToState: "retired",
    now: "2026-12-25T00:00:00.000Z",
  });
  assert.equal(switched, null);
  const after = await repository.getActiveGeneration(home);
  assert.equal(after?.generationId, active.generation.generationId);
});
