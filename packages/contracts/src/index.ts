import { z } from "zod";

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  service: z.string(),
  tenantId: z.string(),
  vectorSearchEnabled: z.boolean(),
});

export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const IngestWebhookSchema = z.object({
  tenantId: z.string().min(1).default("alterbooth"),
  backlogProject: z.string().min(1),
  backlogIssueKey: z.string().min(1),
  title: z.string().min(1),
  body: z.string().default(""),
  sourceEventId: z.string().optional(),
});

export type IngestWebhookInput = z.infer<typeof IngestWebhookSchema>;

export const ApproveDraftSchema = z.object({
  inquiryId: z.string().uuid(),
  draftId: z.string().uuid(),
  approverId: z.string().min(1),
});

export type ApproveDraftInput = z.infer<typeof ApproveDraftSchema>;
