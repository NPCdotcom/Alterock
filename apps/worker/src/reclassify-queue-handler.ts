import {
  processReclassifyInquiry,
  type AnswerDraftRepository,
  type ReclassifyInquiryResult,
} from "@alterock/domain";
import { createAnswerDraftRepository } from "@alterock/persistence";
import {
  getClassifyQueueDeps,
  type ClassifyQueueHandlerDeps,
} from "./classify-queue-handler.js";
import { parseQueueMessage } from "./parse-queue-message.js";

export type ReclassifyQueueHandlerDeps = ClassifyQueueHandlerDeps & {
  drafts: AnswerDraftRepository;
};

let draftsPromise: Promise<AnswerDraftRepository> | null = null;

async function getDrafts(): Promise<AnswerDraftRepository> {
  draftsPromise ??= createAnswerDraftRepository({
    databaseUrl: process.env.DATABASE_URL,
  }).then((created) => created.repository);
  try {
    return await draftsPromise;
  } catch (error) {
    draftsPromise = null;
    throw error;
  }
}

/** `queueItem` is the raw trigger input (object, string or bytes). */
export async function handleReclassifyQueueMessage(
  queueItem: unknown,
  deps?: ReclassifyQueueHandlerDeps,
): Promise<ReclassifyInquiryResult> {
  const message = parseQueueMessage(queueItem);
  const resolvedDeps = deps ?? {
    ...(await getClassifyQueueDeps()),
    drafts: await getDrafts(),
  };
  const result = await processReclassifyInquiry({
    message,
    repository: resolvedDeps.repository,
    draftRepository: resolvedDeps.drafts,
    assigner: resolvedDeps.assigner,
    auditRepository: resolvedDeps.audits,
    now: resolvedDeps.now,
  });

  if (result.kind === "rejected") {
    throw new Error(`reclassify message rejected: ${result.reason}`);
  }
  if (result.kind === "not_found") {
    throw new Error(`reclassify inquiry not found: ${result.inquiryId}`);
  }
  // blocked / conflict: do not throw. A queue retry would overwrite the change
  // that a person just made.
  return result;
}
