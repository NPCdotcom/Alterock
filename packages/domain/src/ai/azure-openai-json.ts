export type AzureOpenAIConfig = {
  endpoint: string;
  apiKey: string;
  deployment: string;
  apiVersion?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
};

/** Null when the AI is not configured. */
export function azureOpenAIConfigFromEnv(env: {
  AZURE_OPENAI_ENDPOINT?: string;
  AZURE_OPENAI_API_KEY?: string;
  AZURE_OPENAI_DEPLOYMENT?: string;
  AZURE_OPENAI_API_VERSION?: string;
}): AzureOpenAIConfig | null {
  const endpoint = env.AZURE_OPENAI_ENDPOINT?.trim();
  const apiKey = env.AZURE_OPENAI_API_KEY?.trim();
  const deployment = env.AZURE_OPENAI_DEPLOYMENT?.trim();
  return endpoint && apiKey && deployment
    ? {
        endpoint,
        apiKey,
        deployment,
        apiVersion: env.AZURE_OPENAI_API_VERSION?.trim() || undefined,
      }
    : null;
}

export async function httpError(response: Response): Promise<Error> {
  const failure = (await response.json().catch(() => null)) as {
    error?: { code?: string };
  } | null;
  return new Error(
    failure?.error?.code === "content_filter"
      ? "azure openai safety filter refused the text (content_filter)"
      : `azure openai http ${response.status}`,
  );
}

/** For logs. A parse error quotes the reply, which may hold product data. */
export function failureReason(error: unknown): string {
  if (error instanceof SyntaxError) return "the reply is not valid JSON";
  return error instanceof Error ? error.message : "unknown error";
}

/** Asks for one JSON object. Throws instead of returning a partial answer. */
export async function askAzureOpenAIForJson(
  config: AzureOpenAIConfig,
  input: { system: string; user: string; maxTokens: number },
): Promise<Record<string, unknown>> {
  const url = `${config.endpoint.replace(/\/$/, "")}/openai/deployments/${encodeURIComponent(config.deployment)}/chat/completions?api-version=${encodeURIComponent(config.apiVersion ?? "2024-10-21")}`;
  const response = await (config.fetchImpl ?? fetch)(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": config.apiKey },
    body: JSON.stringify({
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
      temperature: 0.1,
      max_tokens: input.maxTokens,
    }),
    signal: AbortSignal.timeout(config.timeoutMs ?? 120_000),
  });
  if (!response.ok) {
    throw await httpError(response);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ finish_reason?: string; message?: { content?: string } }>;
  };
  const choice = payload.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new Error("azure openai answer was cut off");
  }
  const content = choice?.message?.content ?? "";
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end < start) {
    throw new Error("azure openai response missing JSON object");
  }
  return JSON.parse(content.slice(start, end + 1)) as Record<string, unknown>;
}
