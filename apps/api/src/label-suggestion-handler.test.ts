import assert from "node:assert/strict";
import test from "node:test";
import type { AuditRecord, LabelSuggestionRecord } from "@alterock/domain";
import { handleLabelSuggestionSummary } from "./label-suggestion-handler.js";

test("the summary holds counts of one product and nothing else", async () => {
  const asked: unknown[] = [];
  const result = await handleLabelSuggestionSummary(
    { homeId: "shop" },
    {
      defaultTenantId: "t",
      suggestions: {
        listSuggestions: async (home) => {
          asked.push(home);
          return [
            {
              inquiryId: "q1",
              proposed: ["a"],
              candidates: [{ labelKey: "b", score: 0.9, documentId: "d" }],
              createdAt: "2026-12-29T01:00:00.000Z",
            } as unknown as LabelSuggestionRecord,
          ];
        },
      },
      audits: {
        listByInquiry: async ({ inquiryId }) => [
          {
            inquiryId,
            action: "labels.confirmed",
            detail: { proposed: ["a"], confirmed: ["a", "b"] },
            createdAt: "2026-12-29T02:00:00.000Z",
          } as unknown as AuditRecord,
        ],
      },
      drafts: { listDraftHistory: async () => [] },
    },
  );
  assert.deepEqual(asked, [{ tenantId: "t", homeId: "shop" }]);
  assert.deepEqual(result.body, {
    confirmed: 1,
    added: 1,
    addedSuggested: 1,
    lackingReplies: 0,
    needless: 0,
    verdict: "waiting",
  });
});
