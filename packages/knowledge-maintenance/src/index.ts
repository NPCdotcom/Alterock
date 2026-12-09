import type { JobKind, MaintenanceJob } from "@alterock/domain";

export type GenerationState = "building" | "ready" | "active" | "retired";

export interface KnowledgeGeneration {
  id: string;
  tenantId: string;
  state: GenerationState;
  taxonomyVersion: string;
  promptVersion: string;
  embeddingModelVersion: string;
  chunkerVersion: string;
}

/** Create a queued maintenance job record. Activation of generations stays explicit. */
export function createMaintenanceJob(input: {
  tenantId: string;
  kind: JobKind;
  idempotencyKey: string;
  now?: Date;
}): MaintenanceJob {
  const now = (input.now ?? new Date()).toISOString();
  return {
    id: globalThis.crypto.randomUUID(),
    tenantId: input.tenantId,
    kind: input.kind,
    status: "queued",
    idempotencyKey: input.idempotencyKey,
    createdAt: now,
    updatedAt: now,
  };
}

export function canActivateGeneration(generation: KnowledgeGeneration): boolean {
  return generation.state === "ready";
}
