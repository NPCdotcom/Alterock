export type Sensitivity = "public" | "internal" | "confidential" | "restricted";

export type Role = "agent" | "approver";

export type InquiryStatus =
  | "received"
  | "labeling"
  | "transferred"
  | "drafting"
  | "in_review"
  | "approved"
  | "reflected"
  | "needs_human"
  | "failed";

export interface InquiryRef {
  id: string;
  tenantId: string;
  backlogProject: string;
  backlogIssueKey: string;
  githubIssueNumber?: number;
  status: InquiryStatus;
  sensitivity: Sensitivity;
}

export interface TaxonomyLabel {
  id: string;
  key: string;
  displayName: string;
  aliases: string[];
  status: "active" | "deprecated" | "merged";
}

export type JobKind =
  | "ingest"
  | "classify"
  | "reclassify"
  | "embed"
  | "reindex"
  | "purge"
  | "draft"
  | "reflect";

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "poison";

export interface MaintenanceJob {
  id: string;
  tenantId: string;
  kind: JobKind;
  status: JobStatus;
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export function inquiryIdempotencyKey(
  tenantId: string,
  backlogProject: string,
  backlogIssueKey: string,
): string {
  return `${tenantId}:${backlogProject}:${backlogIssueKey}`;
}
