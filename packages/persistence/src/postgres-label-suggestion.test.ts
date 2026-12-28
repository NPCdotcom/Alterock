import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { newDb } from "pg-mem";
import { applyLabelSuggestionMigrations } from "./create-label-suggestion-repository.js";
import { applyIntakeMigrations } from "./migrate-intake-schema.js";
import { PostgresKnowledgeDocumentRepository } from "./postgres-knowledge-document-repository.js";
import { PostgresLabelSuggestionRepository } from "./postgres-label-suggestion-repository.js";

const NOW = "2026-12-29T01:00:00.123Z";
const HOME = { tenantId: "debug", homeId: "shop" };

async function createStores() {
  const { Pool } = newDb({ autoCreateForeignKeyIndices: true }).adapters.createPg();
  const pool = new Pool();
  await applyIntakeMigrations(pool);
  await applyLabelSuggestionMigrations(pool);
  // Every instance does this at its start.
  await applyLabelSuggestionMigrations(pool);
  return {
    pool,
    documents: new PostgresKnowledgeDocumentRepository(pool),
    suggestions: new PostgresLabelSuggestionRepository(pool),
  };
}

test("vectors go with their document", async () => {
  const { documents, suggestions, pool } = await createStores();
  const add = async (naturalKey: string, homeId = "shop") =>
    (
      await documents.upsertDocument({
        naturalKey,
        ...HOME,
        homeId,
        generationId: randomUUID(),
        title: naturalKey,
        body: "本文",
        labelKeys: ["a"],
        shareScope: "company",
        sensitivity: "internal",
        source: { type: "manual" },
        now: NOW,
      })
    ).document.documentId;
  const [one, two, other] = [await add("one"), await add("two"), await add("other", "b")];
  const vector = (documentId: string, embedding: number[] | null, model = "m1") => ({
    documentId,
    model,
    textHash: "h",
    embedding,
  });
  // The last document was deleted while its vector was being made.
  await suggestions.saveVectors(
    [vector(one, [0.5, -0.25]), vector(two, null), vector(other, [1]), vector(randomUUID(), [1])],
    NOW,
  );
  const listed = await suggestions.listVectors(HOME);
  assert.deepEqual(
    listed.sort((a) => (a.documentId === one ? -1 : 1)),
    [vector(one, [0.5, -0.25]), vector(two, null)],
  );
  await suggestions.saveVectors([vector(one, [0.75], "m2")], NOW);
  await suggestions.deleteVectors([two]);
  assert.deepEqual(await suggestions.listVectors(HOME), [vector(one, [0.75], "m2")]);

  await documents.deleteByNaturalKey("one");
  await documents.deleteByNaturalKey("other");
  const left = await pool.query("SELECT 1 FROM knowledge_document_vectors");
  assert.equal(left.rows.length, 0);
});

test("an inquiry is pending until its labels are noted, and again when they change", async () => {
  const { suggestions, pool } = await createStores();
  const add = (inquiryId: string, status: string, updatedAt: string | null) =>
    pool.query(
      `INSERT INTO inquiries (
         inquiry_id, tenant_id, space_key, project_key, issue_key, natural_key, product_ids,
         github_provider, github_repository, title, body, source_url,
         classification_status, label_confirmation_status, state, labels, schema_version,
         created_at, updated_at
       ) VALUES ($1,'debug','S','P','I',$2,'["shop"]'::jsonb,'github','o/r','題','本文','u',
         'classified',$3,'labels_proposed',$4::jsonb,'InquiryAccepted.v1',
         $5::timestamptz,$6::timestamptz)`,
      [
        inquiryId,
        inquiryId,
        status,
        JSON.stringify([{ labelId: "1", labelKey: "a", confidence: 1 }]),
        NOW,
        updatedAt,
      ],
    );
  const [first, second] = [randomUUID(), randomUUID()];
  await add(first, "proposed", null);
  await add(second, "proposed", "2026-12-29T02:00:00.456Z");
  await add(randomUUID(), "confirmed", null);
  await add(randomUUID(), "none", null);

  const pending = await suggestions.listPending({ model: "m1", limit: 10 });
  assert.deepEqual(pending.map(({ inquiryId }) => inquiryId), [second, first]);
  assert.deepEqual(pending[1], {
    inquiryId: first,
    tenantId: "debug",
    productIds: ["shop"],
    title: "題",
    body: "本文",
    labelKeys: ["a"],
    labelsAt: NOW,
  });
  const noteOf = (inquiryId: string, labelsAt: string) => ({
    suggestionId: randomUUID(),
    inquiryId,
    ...HOME,
    model: "m1",
    proposed: ["a"],
    candidates: [{ labelKey: "b", score: 0.5, documentId: "d" }],
    labelsAt,
    createdAt: NOW,
  });
  const saved = noteOf(first, NOW);
  await suggestions.saveSuggestion(saved);
  await suggestions.saveSuggestion(noteOf(first, NOW));
  await suggestions.saveSuggestion(noteOf(second, "2026-12-29T02:00:00.456Z"));
  assert.equal((await suggestions.listPending({ model: "m1", limit: 10 })).length, 0);
  assert.equal((await suggestions.listPending({ model: "m2", limit: 1 })).length, 1);
  const listed = await suggestions.listSuggestions(HOME);
  assert.equal(listed.length, 2);
  assert.deepEqual(listed.find(({ inquiryId }) => inquiryId === first), saved);
  assert.deepEqual(await suggestions.listSuggestions({ ...HOME, homeId: "b" }), []);

  await pool.query(
    `UPDATE inquiries SET updated_at = '2026-12-29T03:00:00.000Z' WHERE inquiry_id = $1`,
    [first],
  );
  const again = await suggestions.listPending({ model: "m1", limit: 10 });
  assert.deepEqual(again.map(({ inquiryId }) => inquiryId), [first]);
});
