/** A question tells which headings are needed. It is never evidence for a fact. */
export type LabelDocumentQuestion = {
  ref: string;
  inquiryId: string;
  title: string;
  body: string;
};

/** Text a statement may quote: a checked answer, a product file, or text we were given. */
export type LabelDocumentMaterial = {
  ref: string;
  kind: "answer" | "file" | "received";
  title: string;
  text: string;
  url?: string;
  /** Only for text we were given. */
  materialId?: string;
};

export type LabelDocumentStatement = {
  text: string;
  citations: Array<{ ref: string; quote: string }>;
};

export type LabelDocumentSection = {
  heading: string;
  statements: LabelDocumentStatement[];
  questionRefs: string[];
  /** Places where the materials disagree. A person decides. */
  conflicts: string[];
  /** Failed checks. A section with problems cannot be published as it is. */
  problems: string[];
};

export type LabelDocumentDraft = {
  labelKey: string;
  title: string;
  sections: LabelDocumentSection[];
  /** Questions the materials cannot answer. */
  unanswered: Array<{ questionRef: string; missing: string }>;
};

/** sha changes when the content does. */
export type ProductSourceFile = { path: string; size: number; sha?: string };

/** Reads one repository at one fixed commit. */
export type ProductSourceReader = {
  latestCommit(repository: string): Promise<string>;
  listFiles(input: { repository: string; commit: string }): Promise<ProductSourceFile[]>;
  readFile(input: {
    repository: string;
    commit: string;
    path: string;
  }): Promise<{ text: string; url: string }>;
};

/** Registered by a person: only these folders and files are read. */
export type ProductSourceConfig = {
  repository: string;
  commit: string;
  include: string[];
};

/** Raw AI output. Callers must check it before showing or using it. */
export type LabelDocumentWriter = {
  model: string;
  promptVersion: string;
  selectFiles(input: {
    label: { key: string; displayName: string };
    questions: LabelDocumentQuestion[];
    paths: string[];
    limit: number;
  }): Promise<unknown>;
  write(input: {
    label: { key: string; displayName: string };
    questions: LabelDocumentQuestion[];
    materials: LabelDocumentMaterial[];
  }): Promise<unknown>;
};
