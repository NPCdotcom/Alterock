import { createHash } from "node:crypto";
import { appendAuditRecord } from "../audit/append-audit-record.js";
import type { AuditRepository } from "../audit/types.js";
import type { TaxonomyHomeKey } from "../taxonomy/types.js";
import { MAX_FILE_CHARS } from "./collect-label-materials.js";
import type { LabelDocumentRepository, ReceivedMaterial } from "./store-types.js";

export type SaveReceivedMaterialResult =
  | { kind: "saved"; material: ReceivedMaterial }
  | { kind: "rejected"; reason: string };

/**
 * Keeps text the product team handed over. Drafts of label documents may quote
 * it; search never finds it, so no answer rests on it unread.
 */
export async function saveReceivedMaterial(input: {
  labelDocuments: LabelDocumentRepository;
  home: TaxonomyHomeKey;
  title: string;
  body: string;
  givenBy: string;
  /** YYYY-MM-DD */
  givenOn: string;
  actor: string;
  now?: string;
}): Promise<SaveReceivedMaterialResult> {
  const title = input.title.trim();
  const body = input.body.trim();
  const givenBy = input.givenBy.trim();
  if (input.home.homeId === "_company") {
    return { kind: "rejected", reason: "choose a product" };
  }
  if (!title || !body || !givenBy) {
    return { kind: "rejected", reason: "write the title, the text and who gave it" };
  }
  if (body.length > MAX_FILE_CHARS) {
    return { kind: "rejected", reason: `write at most ${MAX_FILE_CHARS} characters` };
  }
  const day = new Date(`${input.givenOn}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== input.givenOn) {
    return { kind: "rejected", reason: "givenOn must be a date" };
  }
  const material = await input.labelDocuments.saveReceivedMaterial({
    home: input.home,
    title,
    body,
    givenBy,
    givenOn: input.givenOn,
    savedBy: input.actor,
    savedAt: input.now ?? new Date().toISOString(),
  });
  return { kind: "saved", material };
}

/** The record tells what was deleted, and nothing of what it said. */
export async function deleteReceivedMaterial(input: {
  labelDocuments: LabelDocumentRepository;
  audits: AuditRepository;
  home: TaxonomyHomeKey;
  materialId: string;
  actor: string;
  now?: string;
}): Promise<{ kind: "deleted" | "not_found" } | { kind: "rejected"; reason: string }> {
  const { home, materialId } = input;
  const material = (await input.labelDocuments.listReceivedMaterials(home)).find(
    (item) => item.materialId === materialId,
  );
  if (!material) return { kind: "not_found" };
  const { title, givenBy, givenOn, body } = material;
  const recorded = await appendAuditRecord({
    repository: input.audits,
    tenantId: home.tenantId,
    // Audit rows need an inquiry id. A material has none, so its own id stands in.
    inquiryId: materialId,
    correlationId: materialId,
    category: "decision",
    action: "received_material.deleted",
    actor: input.actor,
    objectType: "ReceivedMaterial",
    objectId: materialId,
    productIds: [home.homeId],
    detail: {
      homeId: home.homeId,
      title,
      givenBy,
      givenOn,
      bodySha256: createHash("sha256").update(body).digest("hex"),
    },
    now: input.now,
  });
  if (recorded.kind === "rejected") return recorded;
  await input.labelDocuments.deleteReceivedMaterial(materialId);
  return { kind: "deleted" };
}
