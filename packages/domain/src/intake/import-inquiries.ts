import type { LabelDocumentRepository } from "../documents/store-types.js";
import type { GithubTarget, IntakeWorkerRepository } from "./types.js";

/** Marks inquiries that have no Backlog issue behind them. */
export const IMPORT_SPACE_KEY = "import";

export type ImportInquiryItem = { externalId: string; title: string; body: string; answer?: string };

/**
 * Registers inquiries for trying things out. Unlike Backlog intake, nothing is
 * copied to GitHub and the AI is not called. Known ids are left untouched, except
 * that an answer in the file replaces the one saved before.
 */
export async function importInquiries(input: {
  tenantId: string;
  homeId: string;
  githubTarget: GithubTarget;
  items: ImportInquiryItem[];
  actor: string;
  repository: IntakeWorkerRepository;
  answers: LabelDocumentRepository;
  now?: string;
}): Promise<{ created: number; skipped: number; answers: number }> {
  const now = input.now ?? new Date().toISOString();
  let created = 0;
  for (const item of input.items) {
    const outcome = await input.repository.importInquiry({
      inquiry: {
        tenantId: input.tenantId,
        spaceKey: IMPORT_SPACE_KEY,
        projectKey: input.homeId,
        issueKey: item.externalId,
        productIds: input.homeId === "_company" ? [] : [input.homeId],
        githubTarget: input.githubTarget,
        title: item.title,
        body: item.body,
      },
      actor: input.actor,
      now,
    });
    if (outcome === "created") created += 1;
  }
  const home = { tenantId: input.tenantId, homeId: input.homeId };
  const answerById = new Map(
    input.items.flatMap((item) => (item.answer ? [[item.externalId, item.answer]] : [])),
  );
  let answers: Array<{ inquiryId: string; answer: string }> = [];
  if (answerById.size > 0) {
    const inquiries = await input.repository.listInquiries({ tenantId: input.tenantId });
    answers = inquiries.flatMap(({ inquiryId, spaceKey, projectKey, issueKey }) => {
      const answer = answerById.get(issueKey);
      return answer && spaceKey === IMPORT_SPACE_KEY && projectKey === input.homeId
        ? [{ inquiryId, answer }]
        : [];
    });
    await input.answers.saveReferenceAnswers({ home, answers, actor: input.actor, now });
  }
  return {
    created,
    skipped: input.items.length - created,
    answers: answers.length,
  };
}
