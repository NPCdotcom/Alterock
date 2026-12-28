/**
 * Vectors are as confidential as the text they come from, so one never outlives
 * its document. REAL[] needs no extension and turns into a pgvector column later.
 */
export const LABEL_SUGGESTION_TABLES = {
  knowledge_document_vectors: `
CREATE TABLE knowledge_document_vectors (
  document_id UUID PRIMARY KEY
    REFERENCES knowledge_documents (document_id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  embedding REAL[],
  updated_at TIMESTAMPTZ NOT NULL
);
`,
  label_suggestions: `
CREATE TABLE label_suggestions (
  suggestion_id UUID PRIMARY KEY,
  inquiry_id UUID NOT NULL,
  tenant_id TEXT NOT NULL,
  home_id TEXT NOT NULL,
  model TEXT NOT NULL,
  proposed JSONB NOT NULL,
  candidates JSONB NOT NULL,
  labels_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  UNIQUE (inquiry_id, model, labels_at)
);
`,
};
