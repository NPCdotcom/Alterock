import type { LabelAssigner } from "../classify/assign-labels.js";
import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";
import { ensureTaxonomyCatalog } from "./ensure-taxonomy-catalog.js";
import type { TaxonomyRepository } from "./types.js";
import { taxonomyHomeKey } from "./types.js";

export class CatalogLabelAssigner implements LabelAssigner {
  constructor(private readonly repository: TaxonomyRepository) {}

  async assignLabels(input: {
    inquiry: InquiryRecord;
  }): Promise<InquiryLabelAssignment[]> {
    const home = taxonomyHomeKey({
      tenantId: input.inquiry.tenantId,
      productIds: input.inquiry.productIds,
    });
    const ensured = await ensureTaxonomyCatalog({
      home,
      repository: this.repository,
    });
    const active = ensured.catalog.labels.filter((label) => label.status === "active");
    const text = `${input.inquiry.title}\n${input.inquiry.body}`.toLowerCase();

    const matched: InquiryLabelAssignment[] = [];
    let general: InquiryLabelAssignment | null = null;

    for (const label of active) {
      const assignment: InquiryLabelAssignment = {
        labelId: label.labelId,
        labelKey: label.key,
        confidence: 0.5,
      };

      if (label.key === "topic.general") {
        general = assignment;
        continue;
      }

      const needles = [
        label.key.toLowerCase(),
        ...label.aliases.map((alias) => alias.toLowerCase()),
        ...label.matchHints.map((hint) => hint.toLowerCase()),
      ].filter((needle) => needle.length > 0);

      const hit = needles.find((needle) => text.includes(needle));
      if (!hit) {
        continue;
      }
      assignment.confidence = label.matchHints.some((hint) =>
        text.includes(hint.toLowerCase()),
      )
        ? 0.9
        : 0.75;
      matched.push(assignment);
    }

    if (general) {
      return [general, ...matched];
    }
    return matched;
  }
}
