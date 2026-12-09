import { app, InvocationContext, Timer } from "@azure/functions";
import { createMaintenanceJob } from "@alterock/knowledge-maintenance";

app.timer("driftScan", {
  schedule: "0 */30 * * * *",
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const job = createMaintenanceJob({
      tenantId: process.env.TENANT_ID ?? "alterbooth",
      kind: "reindex",
      idempotencyKey: `drift-scan:${new Date().toISOString().slice(0, 13)}`,
    });
    context.log(`queued maintenance job ${job.id} (${job.kind})`);
  },
});

app.storageQueue("classifyQueue", {
  queueName: "alterock-classify",
  connection: "AzureWebJobsStorage",
  handler: async (queueItem: unknown, context: InvocationContext): Promise<void> => {
    context.log("classify queue item", queueItem);
  },
});
