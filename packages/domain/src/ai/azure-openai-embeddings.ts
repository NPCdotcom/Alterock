import { httpError, type AzureOpenAIConfig } from "./azure-openai-json.js";

/** Turns texts into vectors, in the same order. */
export type Embed = (texts: string[]) => Promise<number[][]>;

const BATCH = 50;
const TIMEOUT_MS = 30_000;

const isBusy = (status: number) => status === 429 || status >= 500;

export function createEmbed(
  config: AzureOpenAIConfig,
  /** A worker comes back by itself, so only long trials try again. */
  { tries = 1 }: { tries?: number } = {},
): Embed {
  const url = `${config.endpoint.replace(/\/$/, "")}/openai/deployments/${encodeURIComponent(config.deployment)}/embeddings?api-version=${encodeURIComponent(config.apiVersion ?? "2024-10-21")}`;
  return async (texts) => {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH) {
      const input = texts.slice(start, start + BATCH);
      const send = () =>
        (config.fetchImpl ?? fetch)(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "api-key": config.apiKey },
          body: JSON.stringify({ input }),
          signal: AbortSignal.timeout(config.timeoutMs ?? TIMEOUT_MS),
        });
      let response = await send();
      for (let tried = 1; tried < tries && isBusy(response.status); tried += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5_000 * tried));
        response = await send();
      }
      if (!response.ok) throw await httpError(response);
      const { data } = (await response.json()) as {
        data: Array<{ index: number; embedding: number[] }>;
      };
      if (data.length !== input.length) throw new Error("embeddings are incomplete");
      for (const { index, embedding } of data) vectors[start + index] = embedding;
    }
    return vectors;
  };
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let lengthA = 0;
  let lengthB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i]! * b[i]!;
    lengthA += a[i]! ** 2;
    lengthB += b[i]! ** 2;
  }
  return dot / (Math.sqrt(lengthA * lengthB) || 1);
}
