import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";

export type LabelAssigner = {
  assignLabels(input: {
    inquiry: InquiryRecord;
    /** Told who chose the labels, for the record. AI failures choose without AI. */
    onSource?: (source: LabelSource) => void;
  }): Promise<InquiryLabelAssignment[]>;
};

export type LabelSource = { promptVersion: string; model: string };

/** Deterministic mock assigner for S1 — keyword hints only, no AI. */
export class MockLabelAssigner implements LabelAssigner {
  async assignLabels(input: {
    inquiry: InquiryRecord;
  }): Promise<InquiryLabelAssignment[]> {
    const text = `${input.inquiry.title}\n${input.inquiry.body}`.toLowerCase();
    const labels: InquiryLabelAssignment[] = [
      {
        labelId: "label:topic.general",
        labelKey: "topic.general",
        confidence: 0.5,
      },
    ];

    if (/bug|不具合|障害|error/.test(text)) {
      labels.push({
        labelId: "label:topic.defect",
        labelKey: "topic.defect",
        confidence: 0.9,
      });
    }
    if (/login|認証|auth|password/.test(text)) {
      labels.push({
        labelId: "label:area.auth",
        labelKey: "area.auth",
        confidence: 0.85,
      });
    }
    if (/請求|billing|invoice|支払/.test(text)) {
      labels.push({
        labelId: "label:area.billing",
        labelKey: "area.billing",
        confidence: 0.85,
      });
    }

    return labels;
  }
}
