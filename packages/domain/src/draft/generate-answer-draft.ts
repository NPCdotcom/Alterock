import { randomUUID } from "node:crypto";
import type { KnowledgeGenerationRepository } from "../knowledge/types.js";
import type { IntakeWorkerRepository } from "../intake/types.js";
import {
  searchDocumentsForInquiry,
  type SourceOf,
} from "../retrieval/search-documents-by-labels.js";
import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import type { TaxonomyRepository } from "../taxonomy/types.js";
import {
  MockAnswerDraftComposer,
  type AnswerDraftComposer,
} from "./answer-draft-composer.js";
import type { AnswerLesson } from "./answer-lessons.js";
import { draftHistoryRecord } from "./draft-history.js";
import type { AnswerDraftRecord, AnswerDraftRepository } from "./types.js";

export type GenerateAnswerDraftResult =
  | { kind: "generated"; draft: AnswerDraftRecord; created: boolean }
  | { kind: "not_found"; inquiryId: string }
  | { kind: "not_confirmed"; inquiryId: string }
  /** Someone changed the draft while the AI was writing. */
  | { kind: "stale"; draftId: string }
  | { kind: "rejected"; reason: string };

export async function generateAnswerDraft(input: {
  inquiryId: string;
  actor: string;
  inquiryRepository: IntakeWorkerRepository;
  documentRepository: KnowledgeDocumentRepository;
  generationRepository: KnowledgeGenerationRepository;
  draftRepository: AnswerDraftRepository;
  taxonomyRepository?: TaxonomyRepository;
  sourceOf?: SourceOf;
  composer?: AnswerDraftComposer;
  /** Asked each time, so a stopped lesson is out of the next reply. */
  lessonsOf?: () => Promise<readonly AnswerLesson[]>;
  homeId?: string;
  limit?: number;
  now?: string;
}): Promise<GenerateAnswerDraftResult> {
  if (!input.actor?.trim()) {
    return { kind: "rejected", reason: "actor is required" };
  }
  if (!input.inquiryId) {
    return { kind: "rejected", reason: "inquiryId is required" };
  }

  const search = await searchDocumentsForInquiry({
    inquiryId: input.inquiryId,
    inquiryRepository: input.inquiryRepository,
    documentRepository: input.documentRepository,
    generationRepository: input.generationRepository,
    taxonomyRepository: input.taxonomyRepository,
    sourceOf: input.sourceOf,
    homeId: input.homeId,
    limit: input.limit,
  });

  if ("kind" in search) {
    if (search.kind === "not_found") {
      return { kind: "not_found", inquiryId: search.inquiryId };
    }
    if (search.kind === "not_confirmed") {
      return { kind: "not_confirmed", inquiryId: search.inquiry.inquiryId };
    }
    return { kind: "rejected", reason: search.reason };
  }

  const inquiry = await input.inquiryRepository.getInquiry(input.inquiryId);
  if (!inquiry) {
    return { kind: "not_found", inquiryId: input.inquiryId };
  }

  const now = input.now ?? new Date().toISOString();
  const existing = await input.draftRepository.getLatestDraftForInquiry(
    input.inquiryId,
  );
  if (existing?.status === "approved") {
    return {
      kind: "rejected",
      reason: "approved draft already exists; create a new review cycle first",
    };
  }
  if (existing?.status === "in_review") {
    return {
      kind: "rejected",
      reason: "draft is in_review; decide or wait before regenerating",
    };
  }

  const revision = existing && (await revisionOf(existing, input.draftRepository));
  const composer = input.composer ?? new MockAnswerDraftComposer();
  const composed = await composer.compose({
    inquiry,
    hits: search.hits,
    lessons: await input.lessonsOf?.(),
    ...(revision && { revision }),
  });
  const draft: AnswerDraftRecord = {
    draftId: existing?.draftId ?? randomUUID(),
    inquiryId: inquiry.inquiryId,
    tenantId: inquiry.tenantId,
    status: "draft",
    title: `Re: ${inquiry.title}`,
    segments: composed.segments,
    searchCriteriaLabelKeys: [...search.criteria.labelKeys],
    createdBy: existing?.createdBy ?? input.actor.trim(),
    updatedBy: input.actor.trim(),
    composerMode: composed.composerMode,
    promptVersion: composed.promptVersion,
    modelDeployment: composed.modelDeployment,
    lessonIds: composed.lessonIds,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  const generated = draftHistoryRecord("generated", draft, input.actor.trim(), now);
  if (existing) {
    const saved = await input.draftRepository.saveDraft(draft, {
      // Writing takes many seconds: an edit or a decision made meanwhile stays.
      expectedUpdatedAt: existing.updatedAt,
      history: [
        draftHistoryRecord("replaced", existing, input.actor.trim(), now),
        generated,
      ],
    });
    if (!saved) {
      return { kind: "stale", draftId: existing.draftId };
    }
    return { kind: "generated", draft: saved, created: false };
  }

  const created = await input.draftRepository.createDraft(draft, [generated]);
  return { kind: "generated", draft: created, created: true };
}

const MAX_COMMENTS = 10;

/** What reviewers asked to change. Undefined when nobody wrote anything. */
async function revisionOf(
  draft: AnswerDraftRecord,
  repository: AnswerDraftRepository,
): Promise<{ previousReply: string; comments: string[] } | undefined> {
  const comments = (await repository.listReviewComments(draft.inquiryId))
    .map((comment) => comment.body.trim())
    .filter(Boolean)
    .slice(-MAX_COMMENTS);
  const note = draft.decisionNote?.trim();
  if (note) comments.push(note);
  if (comments.length === 0) return undefined;
  return {
    previousReply: draft.segments.map((segment) => segment.text).join("\n\n"),
    comments,
  };
}
