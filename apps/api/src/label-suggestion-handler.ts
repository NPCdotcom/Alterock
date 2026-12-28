import {
  LabelSuggestionSummarySchema,
  type LabelSuggestionSummary,
} from "@alterock/contracts";
import {
  summarizeLabelSuggestions,
  type AnswerDraftRepository,
  type AuditRepository,
  type LabelSuggestionRepository,
} from "@alterock/domain";

/** How well the notes match what people did. Counts only, of one product. */
export async function handleLabelSuggestionSummary(
  query: { tenantId?: string; homeId?: string },
  deps: {
    suggestions: Pick<LabelSuggestionRepository, "listSuggestions">;
    audits: Pick<AuditRepository, "listByInquiry">;
    drafts: Pick<AnswerDraftRepository, "listDraftHistory">;
    defaultTenantId: string;
  },
): Promise<{ status: 200; body: LabelSuggestionSummary }> {
  const suggestions = await deps.suggestions.listSuggestions({
    tenantId: query.tenantId?.trim() || deps.defaultTenantId,
    homeId: query.homeId?.trim() || "_company",
  });
  const audits = [];
  const history = [];
  // One after the other: the database allows few connections.
  for (const inquiryId of new Set(suggestions.map((item) => item.inquiryId))) {
    const found = await deps.audits.listByInquiry({ inquiryId });
    if (!found.some(({ action }) => action === "labels.confirmed")) continue;
    audits.push(...found);
    history.push(...(await deps.drafts.listDraftHistory(inquiryId)));
  }
  return {
    status: 200,
    body: LabelSuggestionSummarySchema.parse(
      summarizeLabelSuggestions({ suggestions, audits, history }),
    ),
  };
}
