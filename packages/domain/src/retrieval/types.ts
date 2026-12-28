export type KnowledgeShareScope = "company";

export type KnowledgeDocumentSource = {
  /** "generated": drafted by the AI, then checked and published by a person. */
  type: "manual" | "backlog" | "github" | "wiki" | "generated" | "web";
  externalId?: string;
  url?: string;
  title?: string;
};

export type KnowledgeDocumentRecord = {
  documentId: string;
  naturalKey: string;
  tenantId: string;
  homeId: string;
  generationId: string;
  title: string;
  body: string;
  /** Empty for a reference page: any inquiry may use it. */
  labelKeys: string[];
  shareScope: KnowledgeShareScope;
  sensitivity: "internal" | "confidential";
  source: KnowledgeDocumentSource;
  createdAt: string;
  updatedAt: string;
};

export type DocumentShareBasis = {
  scope: KnowledgeShareScope;
  reason: "company_share_default";
};

export type LabelSearchCriteria = {
  mode: "label_any";
  tenantId: string;
  homeId?: string;
  generationId: string;
  labelKeys: string[];
  limit: number;
};

export type LabelSearchHit = {
  document: KnowledgeDocumentRecord;
  matchedLabels: string[];
  score: number;
  citation: {
    documentId: string;
    title: string;
    source: KnowledgeDocumentSource;
    excerpt: string;
  };
  shareBasis: DocumentShareBasis;
};

export type LabelSearchResult = {
  criteria: LabelSearchCriteria;
  hits: LabelSearchHit[];
};

export type KnowledgeDocumentRepository = {
  getByNaturalKey(naturalKey: string): Promise<KnowledgeDocumentRecord | null>;
  getById(documentId: string): Promise<KnowledgeDocumentRecord | null>;
  upsertDocument(input: {
    naturalKey: string;
    tenantId: string;
    homeId: string;
    generationId: string;
    title: string;
    body: string;
    labelKeys: string[];
    shareScope: KnowledgeShareScope;
    sensitivity: KnowledgeDocumentRecord["sensitivity"];
    source: KnowledgeDocumentSource;
    now: string;
  }): Promise<{ outcome: "created" | "updated"; document: KnowledgeDocumentRecord }>;
  deleteByNaturalKey(naturalKey: string): Promise<boolean>;
  listVisibleDocuments(input: {
    tenantId: string;
    homeId?: string;
    generationId: string;
  }): Promise<KnowledgeDocumentRecord[]>;
};
