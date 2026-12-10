import type { AnswerDraftRecord } from "../draft/types.js";
import type { InquiryRecord } from "../intake/types.js";

/** Deterministic render of approved draft for Backlog reflection. */
export function composeReflectionBody(input: {
  draft: AnswerDraftRecord;
  inquiry: InquiryRecord;
}): string {
  const lines: string[] = [
    `# ${input.draft.title}`,
    "",
    `Inquiry: ${input.inquiry.issueKey}`,
    `Draft: ${input.draft.draftId}`,
    `Approved by: ${input.draft.decidedBy ?? "unknown"}`,
    "",
  ];

  const facts = input.draft.segments.filter((segment) => segment.kind === "fact");
  const inferences = input.draft.segments.filter(
    (segment) => segment.kind === "inference",
  );
  const missing = input.draft.segments.filter(
    (segment) => segment.kind === "missing",
  );

  lines.push("## fact");
  if (facts.length === 0) {
    lines.push("(none)");
  } else {
    for (const segment of facts) {
      lines.push(`- ${segment.text}`);
    }
  }
  lines.push("", "## inference");
  if (inferences.length === 0) {
    lines.push("(none)");
  } else {
    for (const segment of inferences) {
      lines.push(`- ${segment.text}`);
    }
  }
  lines.push("", "## missing");
  if (missing.length === 0) {
    lines.push("(none)");
  } else {
    for (const segment of missing) {
      lines.push(`- ${segment.text}`);
    }
  }

  return lines.join("\n");
}
