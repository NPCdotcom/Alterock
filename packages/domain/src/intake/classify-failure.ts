import type { WorkerFailureCategory } from "./types.js";

export type ClassifyFailureResult = {
  nextState: "retry_wait" | "poison";
  nextAttemptAt?: string;
  delayMs?: number;
};

export function computeBackoffDelayMs(input: {
  attempts: number;
  baseMs?: number;
  maxMs?: number;
  jitterRatio?: number;
  random?: () => number;
}): number {
  const baseMs = input.baseMs ?? 1_000;
  const maxMs = input.maxMs ?? 60_000;
  const attempt = Math.max(1, input.attempts);
  const exponential = Math.min(maxMs, baseMs * 2 ** (attempt - 1));
  const jitterRatio = input.jitterRatio ?? 0.2;
  const random = input.random ?? Math.random;
  const jitter = exponential * jitterRatio * (random() * 2 - 1);
  return Math.max(0, Math.round(exponential + jitter));
}

export function isRetryableWorkerFailure(category: WorkerFailureCategory): boolean {
  return (
    category === "transient_dependency" ||
    category === "destination_throttled" ||
    category === "source_throttled" ||
    category === "unknown_outcome" ||
    category === "conflict"
  );
}

export function classifyFetchFailure(input: {
  category: WorkerFailureCategory;
  attempts: number;
  now: string;
  maxAttempts?: number;
  baseMs?: number;
  maxMs?: number;
  jitterRatio?: number;
  random?: () => number;
}): ClassifyFailureResult {
  const maxAttempts = input.maxAttempts ?? 5;
  if (isRetryableWorkerFailure(input.category) && input.attempts < maxAttempts) {
    const delayMs = computeBackoffDelayMs({
      attempts: input.attempts,
      baseMs: input.baseMs,
      maxMs: input.maxMs,
      jitterRatio: input.jitterRatio,
      random: input.random,
    });
    return {
      nextState: "retry_wait",
      delayMs,
      nextAttemptAt: new Date(Date.parse(input.now) + delayMs).toISOString(),
    };
  }
  return { nextState: "poison" };
}
