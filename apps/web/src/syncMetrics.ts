/** How fast the screen feels, how fast the database confirms, how fast others see it. */
export type MetricKind = 'react' | 'commit' | 'spread'

export const METRIC_TARGET_MS: Record<MetricKind, number> = {
  react: 100,
  commit: 1000,
  spread: 15_000,
}

export type MetricSummary = {
  kind: MetricKind
  count: number
  medianMs: number
  p95Ms: number
  targetMs: number
}

const MAX_SAMPLES = 200
const samples: Record<MetricKind, number[]> = { react: [], commit: [], spread: [] }

/** Kept in this browser tab only; nothing is sent anywhere. */
export function recordMetric(kind: MetricKind, ms: number): void {
  const list = samples[kind]
  list.push(Math.max(0, ms))
  if (list.length > MAX_SAMPLES) {
    list.shift()
  }
}

function percentile(sorted: number[], ratio: number): number {
  return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] ?? 0
}

export function summarizeMetrics(): MetricSummary[] {
  return (Object.keys(samples) as MetricKind[]).map((kind) => {
    const sorted = [...samples[kind]].sort((a, b) => a - b)
    return {
      kind,
      count: sorted.length,
      medianMs: Math.round(percentile(sorted, 0.5)),
      p95Ms: Math.round(percentile(sorted, 0.95)),
      targetMs: METRIC_TARGET_MS[kind],
    }
  })
}

export function resetMetrics(): void {
  for (const list of Object.values(samples)) {
    list.length = 0
  }
}

/** Call when the person acts; records when the next picture is on screen. */
export function measureReaction(): void {
  if (document.visibilityState !== 'visible') {
    return
  }
  const started = performance.now()
  requestAnimationFrame(() => {
    setTimeout(() => recordMetric('react', performance.now() - started))
  })
}

/** Records how long the server took to confirm a change. */
export async function timeCommit<T>(action: () => Promise<T>): Promise<T> {
  const started = performance.now()
  const result = await action()
  recordMetric('commit', performance.now() - started)
  return result
}
