import { app, HttpRequest, HttpResponseInit, InvocationContext } from "@azure/functions";
import { HealthResponseSchema, IngestWebhookSchema } from "@alterock/contracts";
import { inquiryIdempotencyKey } from "@alterock/domain";
import { MockBacklogConnector, MockGitHubConnector } from "@alterock/connectors";

const tenantId = process.env.TENANT_ID ?? "alterbooth";
const vectorSearchEnabled = process.env.ENABLE_VECTOR_SEARCH === "true";
const backlog = new MockBacklogConnector();
const github = new MockGitHubConnector();

app.http("health", {
  methods: ["GET"],
  authLevel: "anonymous",
  route: "health",
  handler: async (): Promise<HttpResponseInit> => {
    const body = HealthResponseSchema.parse({
      ok: true,
      service: "alterock-api",
      tenantId,
      vectorSearchEnabled,
    });
    return { status: 200, jsonBody: body };
  },
});

app.http("ingest", {
  methods: ["POST"],
  authLevel: "function",
  route: "ingest/backlog",
  handler: async (request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> => {
    const json = (await request.json()) as unknown;
    const parsed = IngestWebhookSchema.safeParse(json);
    if (!parsed.success) {
      return { status: 400, jsonBody: { error: "invalid_payload", details: parsed.error.flatten() } };
    }

    const input = parsed.data;
    const idempotencyKey = inquiryIdempotencyKey(
      input.tenantId,
      input.backlogProject,
      input.backlogIssueKey,
    );

    // Accept quickly; durable queue/worker handoff comes next.
    const issue = await github.ensureIssue({
      title: input.title,
      body: [
        `Backlog: ${input.backlogProject}/${input.backlogIssueKey}`,
        `Idempotency: ${idempotencyKey}`,
        "",
        input.body,
      ].join("\n"),
      labels: ["alterock", "ingest"],
    });

    context.log(`accepted ingest ${idempotencyKey} -> GitHub #${issue.number}`);
    void backlog;

    return {
      status: 202,
      jsonBody: {
        accepted: true,
        idempotencyKey,
        githubIssueNumber: issue.number,
        githubIssueUrl: issue.url,
      },
    };
  },
});

// Local/dev entry for `tsx` without Functions host.
if (process.env.ALTEROCK_API_STANDALONE === "1") {
  console.log("Alterock API handlers registered. Use Azure Functions Core Tools for HTTP host.");
}
