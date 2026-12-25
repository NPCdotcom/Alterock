import type { GithubTarget, IntakeWorkerRepository } from "./types.js";

/** Marks inquiries that have no Backlog issue behind them. */
export const IMPORT_SPACE_KEY = "import";

export type ImportInquiryItem = { externalId: string; title: string; body: string };

/**
 * Registers inquiries for trying things out. Unlike Backlog intake, nothing is
 * copied to GitHub and the AI is not called. Known ids are left untouched.
 */
export async function importInquiries(input: {
  tenantId: string;
  homeId: string;
  githubTarget: GithubTarget;
  items: ImportInquiryItem[];
  actor: string;
  repository: IntakeWorkerRepository;
  now?: string;
}): Promise<{ created: number; skipped: number }> {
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
  return { created, skipped: input.items.length - created };
}
