import { createHash } from "node:crypto";
import { checkLabelDocument } from "./check-label-document.js";
import {
  canHaveLabelDocument,
  collectLabelMaterials,
  type LabelMaterials,
} from "./collect-label-materials.js";
import type { LabelDocumentDraft } from "./types.js";

export type DraftLabelDocumentResult =
  | {
      kind: "drafted";
      draft: LabelDocumentDraft;
      materials: LabelMaterials;
      /** Same inputs give the same value; used to tell when a document is outdated. */
      inputHash: string;
      model: string;
      promptVersion: string;
      commit?: string;
    }
  | { kind: "rejected"; reason: string };

/** Writes a draft and stores nothing. Publishing is a separate, human step. */
export async function draftLabelDocument(
  input: Parameters<typeof collectLabelMaterials>[0],
): Promise<DraftLabelDocumentResult> {
  if (!canHaveLabelDocument(input.label.key)) {
    return { kind: "rejected", reason: "this label gathers unrelated topics" };
  }
  const collected = await collectLabelMaterials(input);
  const { questions, materials } = collected;
  if (questions.length === 0) {
    return { kind: "rejected", reason: "no questions use this label" };
  }
  if (materials.length === 0) {
    return { kind: "rejected", reason: "no materials to base the document on" };
  }
  const raw = await input.writer.write({ label: input.label, questions, materials });
  return {
    kind: "drafted",
    draft: checkLabelDocument({ raw, label: input.label, questions, materials }),
    materials: collected,
    inputHash: createHash("sha256")
      .update(
        JSON.stringify([
          input.label,
          questions,
          materials,
          input.writer.model,
          input.writer.promptVersion,
        ]),
      )
      .digest("hex"),
    model: input.writer.model,
    promptVersion: input.writer.promptVersion,
    commit: input.source?.config.commit,
  };
}
