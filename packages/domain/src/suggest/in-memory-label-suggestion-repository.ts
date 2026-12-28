import type { InquiryRecord } from "../intake/types.js";
import type {
  DocumentVector,
  LabelSuggestionRecord,
  LabelSuggestionRepository,
} from "./types.js";

type Home = { tenantId: string; homeId: string };

const labelsAtOf = (inquiry: InquiryRecord) => inquiry.updatedAt ?? inquiry.createdAt;

export class InMemoryLabelSuggestionRepository implements LabelSuggestionRepository {
  readonly suggestions: LabelSuggestionRecord[] = [];
  readonly vectors = new Map<string, DocumentVector>();

  constructor(
    private readonly inquiries: () => Iterable<InquiryRecord>,
    /** Undefined when the document is gone. */
    private readonly homeOf: (documentId: string) => Home | undefined,
  ) {}

  async listPending({ model, limit }: { model: string; limit: number }) {
    return [...this.inquiries()]
      .filter(
        (inquiry) =>
          inquiry.labelConfirmationStatus === "proposed" &&
          !this.suggestions.some(
            (item) =>
              item.inquiryId === inquiry.inquiryId &&
              item.model === model &&
              item.labelsAt === labelsAtOf(inquiry),
          ),
      )
      .sort((a, b) => (labelsAtOf(a) < labelsAtOf(b) ? 1 : -1))
      .slice(0, limit)
      .map((inquiry) => ({
        inquiryId: inquiry.inquiryId,
        tenantId: inquiry.tenantId,
        productIds: inquiry.productIds,
        title: inquiry.title,
        body: inquiry.body,
        labelKeys: inquiry.labels.map(({ labelKey }) => labelKey),
        labelsAt: labelsAtOf(inquiry),
      }));
  }

  async saveSuggestion(record: LabelSuggestionRecord) {
    const known = this.suggestions.some(
      (item) =>
        item.inquiryId === record.inquiryId &&
        item.model === record.model &&
        item.labelsAt === record.labelsAt,
    );
    if (!known) this.suggestions.push(record);
  }

  async listSuggestions(home: Home) {
    return this.suggestions.filter(
      (item) => item.tenantId === home.tenantId && item.homeId === home.homeId,
    );
  }

  async listVectors(home: Home) {
    return [...this.vectors.values()].filter(({ documentId }) => {
      const found = this.homeOf(documentId);
      return found?.tenantId === home.tenantId && found.homeId === home.homeId;
    });
  }

  async saveVectors(vectors: DocumentVector[]) {
    for (const vector of vectors) {
      if (this.homeOf(vector.documentId)) this.vectors.set(vector.documentId, vector);
    }
  }

  async deleteVectors(documentIds: string[]) {
    documentIds.forEach((documentId) => this.vectors.delete(documentId));
  }
}
