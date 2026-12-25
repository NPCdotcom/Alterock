import type { LabelAssigner } from "../classify/assign-labels.js";
import {
  findPastQaLabelHintsOrEmpty,
  type PastQaLabelHintsDeps,
} from "../classify/past-qa-label-hints.js";
import type { InquiryLabelAssignment, InquiryRecord } from "../intake/types.js";
import { ensureTaxonomyCatalog } from "./ensure-taxonomy-catalog.js";
import type { TaxonomyRepository } from "./types.js";
import { taxonomyHomeKey } from "./types.js";

export class CatalogLabelAssigner implements LabelAssigner {
  constructor(
    private readonly repository: TaxonomyRepository,
    private readonly pastQa?: PastQaLabelHintsDeps,
  ) {}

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
    const byKey = new Map(active.map((label) => [label.key, label]));
    const text = `${input.inquiry.title}\n${input.inquiry.body}`.toLowerCase();

    const matchedByKey = new Map<string, InquiryLabelAssignment>();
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
      matchedByKey.set(label.key, assignment);
    }

    if (this.pastQa) {
      const hints = await findPastQaLabelHintsOrEmpty({
        inquiry: input.inquiry,
        documentRepository: this.pastQa.documents,
        generationRepository: this.pastQa.generations,
        activeLabelKeys: new Set(byKey.keys()),
      });
      for (const hint of hints) {
        const hintConfidence = Math.min(0.85, 0.55 + hint.score * 0.3);
        for (const labelKey of hint.labelKeys) {
          if (labelKey === "topic.general") {
            continue;
          }
          const taxonomy = byKey.get(labelKey);
          if (!taxonomy) {
            continue;
          }
          const existing = matchedByKey.get(labelKey);
          if (!existing || hintConfidence > existing.confidence) {
            matchedByKey.set(labelKey, {
              labelId: taxonomy.labelId,
              labelKey: taxonomy.key,
              confidence: Number(hintConfidence.toFixed(2)),
            });
          }
        }
      }
    }

    const matched = [...matchedByKey.values()];
    if (general) {
      return [general, ...matched];
    }
    return matched;
  }
}
