import type { KnowledgeDocumentRepository } from "../retrieval/types.js";
import type { TaxonomyHomeKey } from "../taxonomy/types.js";
import type { LabelDocumentDraft, LabelDocumentMaterial } from "./types.js";

export type LabelDocumentState =
  | "queued"
  | "running"
  | "ready"
  | "failed"
  | "dismissed"
  /** Drafts for inquiries may use it. At most one per label. */
  | "published"
  /** Replaced by a newer one. Undo brings it back. */
  | "superseded"
  /** Taken back by a person. */
  | "withdrawn";

export type PublishedSection = {
  sectionId: string;
  heading: string;
  body: string;
  /** A person changed the text, so the quotes may not cover all of it. */
  edited: boolean;
};

export type LabelDocumentEvent = {
  action: "requested" | "published" | "superseded" | "withdrawn" | "restored" | "dismissed" | "text_deleted" | "confirmed";
  actor: string;
  at: string;
};

/** What was found when the files were last compared. */
export type SourceCheck = {
  at: string;
  /** Files that differ from what the document was written from. */
  changed: string[];
  /** The version of the repository that was looked at. */
  commit?: string;
  /** There is no file to compare, or it may not be read. */
  unavailable?: true;
  error?: string;
};

/** Text the product team handed over. Never evidence by itself. */
export type ReceivedMaterial = {
  materialId: string;
  home: TaxonomyHomeKey;
  title: string;
  body: string;
  givenBy: string;
  /** YYYY-MM-DD */
  givenOn: string;
  savedBy: string;
  savedAt: string;
};

export type LabelDocumentRecord = {
  documentId: string;
  home: TaxonomyHomeKey;
  labelKey: string;
  state: LabelDocumentState;
  /** Bumped on every write; guards against two people or workers at once. */
  version: number;
  attempts: number;
  leaseUntil?: string;
  /** Folders and files of the product repository that the AI may read. */
  include: string[];
  excludedInquiryIds: string[];
  /** Received materials the AI may read. */
  receivedIds?: string[];
  draft?: LabelDocumentDraft;
  questions: Array<{ ref: string; inquiryId: string; title: string }>;
  materials: Array<Omit<LabelDocumentMaterial, "text">>;
  notes: string[];
  /** Questions and answers the draft was made from; tells when it is outdated. */
  questionsHash?: string;
  inputHash?: string;
  commit?: string;
  taxonomyVersionId?: string;
  model?: string;
  promptVersion?: string;
  error?: string;
  published: PublishedSection[];
  sourceCheck?: SourceCheck;
  /** Files are compared with this version once a person confirmed the text. */
  confirmedCommit?: string;
  events: LabelDocumentEvent[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type LabelDocumentUpdate = Partial<
  Omit<
    LabelDocumentRecord,
    "documentId" | "home" | "labelKey" | "version" | "createdBy" | "createdAt" | "updatedAt"
  >
>;

export type KnowledgeDocumentInput = Omit<
  Parameters<KnowledgeDocumentRepository["upsertDocument"]>[0],
  "now"
>;

/** An answer a person confirmed. Documents may state it as a fact. */
export type ReferenceAnswer = { inquiryId: string; answer: string };

export type LabelDocumentRepository = {
  /** Only one open draft per label; returns that one when it exists. */
  createDocument(input: {
    home: TaxonomyHomeKey;
    labelKey: string;
    include: string[];
    excludedInquiryIds: string[];
    receivedIds?: string[];
    createdBy: string;
    now: string;
  }): Promise<{ outcome: "created" | "existing"; document: LabelDocumentRecord }>;
  getDocument(documentId: string): Promise<LabelDocumentRecord | null>;
  /** Newest first. */
  listDocuments(home: TaxonomyHomeKey): Promise<LabelDocumentRecord[]>;
  /** Oldest one waiting, or left behind by a worker that stopped. */
  findWaitingDocument(now: string): Promise<LabelDocumentRecord | null>;
  /** Published, and not compared with its files since then. */
  findDocumentToCheck(before: string): Promise<LabelDocumentRecord | null>;
  /** Null when someone else changed it first. Not for publishing. */
  updateDocument(input: {
    documentId: string;
    fromVersion: number;
    update: LabelDocumentUpdate;
    now: string;
  }): Promise<LabelDocumentRecord | null>;
  /**
   * Changes what is published and what search finds in one step. False, with
   * nothing changed, when someone else changed either document first.
   */
  switchPublished(input: {
    retire?: {
      documentId: string;
      fromVersion: number;
      update: LabelDocumentUpdate & { state: "superseded" | "withdrawn" };
    };
    publish?: {
      documentId: string;
      fromVersion: number;
      update: LabelDocumentUpdate & { state: "published" };
    };
    removeNaturalKeys: string[];
    add: KnowledgeDocumentInput[];
    now: string;
  }): Promise<boolean>;
  /** Replaces the earlier answer to the same inquiry. */
  saveReferenceAnswers(input: {
    home: TaxonomyHomeKey;
    answers: ReferenceAnswer[];
    actor: string;
    now: string;
  }): Promise<void>;
  listReferenceAnswers(home: TaxonomyHomeKey): Promise<ReferenceAnswer[]>;
  saveReceivedMaterial(input: Omit<ReceivedMaterial, "materialId">): Promise<ReceivedMaterial>;
  /** Newest first. */
  listReceivedMaterials(home: TaxonomyHomeKey): Promise<ReceivedMaterial[]>;
  deleteReceivedMaterial(materialId: string): Promise<void>;
};

export function isOpenLabelDocument(state: LabelDocumentState): boolean {
  return state === "queued" || state === "running" || state === "ready";
}
