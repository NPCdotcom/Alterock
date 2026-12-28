/** An inquiry whose labels wait for a person, before any suggestion was noted. */
export type PendingInquiry = {
  inquiryId: string;
  tenantId: string;
  productIds: string[];
  title: string;
  body: string;
  labelKeys: string[];
  /** When the labels were proposed. Choosing them again asks for a new note. */
  labelsAt: string;
};

export type LabelCandidate = {
  labelKey: string;
  /** Of the closest document that has the label. */
  score: number;
  documentId: string;
};

/** What closeness would have suggested. Never shown; compared with what people did. */
export type LabelSuggestionRecord = {
  suggestionId: string;
  inquiryId: string;
  tenantId: string;
  homeId: string;
  model: string;
  proposed: string[];
  /** Labels the inquiry lacks, closest first, also those too far to suggest. */
  candidates: LabelCandidate[];
  labelsAt: string;
  createdAt: string;
};

export type DocumentVector = {
  documentId: string;
  model: string;
  /** Of the text the vector was made from. */
  textHash: string;
  /** Null when the AI refused the text. Tried again once the text changes. */
  embedding: number[] | null;
};

type Home = { tenantId: string; homeId: string };

export type LabelSuggestionRepository = {
  /** Newest first. */
  listPending(input: { model: string; limit: number }): Promise<PendingInquiry[]>;
  /** A second note for the same labels and model is dropped. */
  saveSuggestion(record: LabelSuggestionRecord): Promise<void>;
  listSuggestions(home: Home): Promise<LabelSuggestionRecord[]>;
  listVectors(home: Home): Promise<DocumentVector[]>;
  /** Skips documents that are gone. A vector never outlives its document. */
  saveVectors(vectors: DocumentVector[], now: string): Promise<void>;
  deleteVectors(documentIds: string[]): Promise<void>;
};
