import assert from "node:assert/strict";
import test from "node:test";
import { InMemoryAuditRepository } from "../audit/in-memory-audit-repository.js";
import { InMemoryKnowledgeGenerationRepository } from "../knowledge/in-memory-knowledge-generation-repository.js";
import { InMemoryKnowledgeDocumentRepository } from "./in-memory-document-repository.js";
import { indexKnowledgeDocument } from "./index-knowledge-document.js";
import {
  deleteRegisteredDocument,
  listRegisteredDocuments,
} from "./registered-documents.js";
import type { KnowledgeDocumentSource } from "./types.js";

const home = { tenantId: "debug", homeId: "sikuttar" };
const now = "2026-12-25T00:00:00.000Z";

async function setup() {
  const documents = new InMemoryKnowledgeDocumentRepository();
  const generations = new InMemoryKnowledgeGenerationRepository();
  const audits = new InMemoryAuditRepository();
  const add = async (
    type: KnowledgeDocumentSource["type"],
    externalId: string,
    generationId?: string,
  ) => {
    const result = await indexKnowledgeDocument({
      ...home,
      title: externalId,
      body: `${externalId} body`,
      labelKeys: ["topic.general"],
      source: { type, externalId },
      repository: documents,
      generationRepository: generations,
      generationId,
      now,
    });
    assert.ok(result.kind !== "rejected");
    return result.document;
  };
  const list = async () =>
    (await listRegisteredDocuments({ home, documents, generations })).map(
      ({ title }) => title,
    );
  return { documents, generations, audits, add, list };
}

test("a deleted document leaves every index and stays in the audit record", async () => {
  const { documents, generations, audits, add, list } = await setup();
  const old = await add("manual", "old");
  await add("manual", "kept");
  const next = await generations.createGeneration({
    home,
    kind: "label_index",
    version: 2,
    state: "draft",
    now,
  });
  const copy = await add("manual", "old", next.generationId);
  const keptCopy = await add("manual", "kept", next.generationId);

  const result = await deleteRegisteredDocument({
    documentId: old.documentId,
    expectedUpdatedAt: old.updatedAt,
    actor: "approver-1",
    documents,
    generations,
    audits,
  });

  assert.equal(result.kind, "deleted");
  assert.deepEqual(await list(), ["kept"]);
  assert.equal(await documents.getById(copy.documentId), null);
  assert.ok(await documents.getById(keptCopy.documentId));
  const [record] = await audits.listByInquiry({ inquiryId: old.documentId });
  assert.equal(record?.actor, "approver-1");
  assert.equal(record?.detail?.body, "old body");
  assert.deepEqual(record?.detail?.labelKeys, ["topic.general"]);
});

test("generated, changed and missing documents are not deleted", async () => {
  const { documents, generations, audits, add, list } = await setup();
  const generated = await add("generated", "a/b/c");
  const manual = await add("manual", "note");
  assert.deepEqual(await list(), ["note"]);
  const remove = (documentId: string, expectedUpdatedAt: string) =>
    deleteRegisteredDocument({
      documentId,
      expectedUpdatedAt,
      actor: "a",
      documents,
      generations,
      audits,
    });

  assert.equal((await remove(generated.documentId, now)).kind, "rejected");
  assert.equal(
    (await remove(manual.documentId, "2026-12-24T00:00:00.000Z")).kind,
    "conflict",
  );
  assert.equal((await remove("missing", now)).kind, "not_found");
  assert.equal(documents.documents.size, 2);
  assert.deepEqual(
    await audits.listByInquiry({ inquiryId: manual.documentId }),
    [],
  );
});

test("nothing is deleted when the audit record cannot be written", async () => {
  const { documents, generations, audits, add, list } = await setup();
  const note = await add("manual", "note");
  audits.append = async () => {
    throw new Error("audit down");
  };
  await assert.rejects(
    deleteRegisteredDocument({
      documentId: note.documentId,
      expectedUpdatedAt: note.updatedAt,
      actor: "a",
      documents,
      generations,
      audits,
    }),
    /audit down/,
  );
  assert.deepEqual(await list(), ["note"]);
});
