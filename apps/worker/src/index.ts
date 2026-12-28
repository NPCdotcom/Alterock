import { app, InvocationContext, Timer } from "@azure/functions";
import { createMaintenanceJob } from "@alterock/knowledge-maintenance";
import { closeSharedPools } from "@alterock/persistence";
import {
  handleFetchCanonicalIssueMessage,
  type FetchCanonicalIssueQueueMessage,
} from "./fetch-canonical-issue-handler.js";
import {
  handleEnsureGitHubLinkMessage,
  type EnsureGitHubLinkQueueMessage,
} from "./ensure-github-link-handler.js";
import { handleClassifyQueueMessage } from "./classify-queue-handler.js";
import { handleReclassifyQueueMessage } from "./reclassify-queue-handler.js";
import { runOutboxRelay } from "./outbox-relay.js";
import { runLabelDocuments, runSourceCheck } from "./label-document-handler.js";
import { runTaxonomyProposals } from "./taxonomy-proposal-handler.js";
import { parseQueueMessage } from "./parse-queue-message.js";

app.hook.appTerminate(closeSharedPools);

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

app.timer("outboxRelay", {
  schedule: "*/10 * * * * *",
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const result = await runOutboxRelay();
    context.log("outbox relay", result);
  },
});

app.timer("taxonomyProposals", {
  schedule: "*/10 * * * * *",
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const result = await runTaxonomyProposals();
    if (result.kind !== "idle") {
      context.log("taxonomy proposal", {
        kind: result.kind,
        ...("proposal" in result && {
          error: result.proposal.error,
          changes: result.proposal.changes.length,
          dropped: JSON.stringify(result.dropped ?? []),
        }),
      });
    }
  },
});

app.timer("labelDocuments", {
  schedule: "5/10 * * * * *",
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const result = await runLabelDocuments();
    if (result.kind !== "idle") {
      context.log("label document", {
        kind: result.kind,
        ...("document" in result && {
          labelKey: result.document.labelKey,
          error: result.document.error,
          sections: result.document.draft?.sections.length,
        }),
      });
    }
  },
});

// Hourly, but each document is compared with its files once a day.
app.timer("sourceChanges", {
  schedule: "0 15 * * * *",
  handler: async (_timer: Timer, context: InvocationContext): Promise<void> => {
    const result = await runSourceCheck();
    if (result.checked > 0) context.log("source changes", result);
  },
});

app.storageQueue("classifyQueue", {
  queueName: "alterock-classify",
  connection: "AzureWebJobsStorage",
  handler: async (queueItem: unknown, context: InvocationContext): Promise<void> => {
    const message = parseQueueMessage<{
      outboxId: string;
      eventType: string;
      schemaVersion: string;
      inquiryId: string;
    }>(queueItem);
    const result = await handleClassifyQueueMessage(message);
    context.log("classify result", {
      kind: result.kind,
      inquiryId:
        result.kind === "classified" || result.kind === "already_classified"
          ? result.inquiry.inquiryId
          : undefined,
    });
  },
});

app.storageQueue("fetchCanonicalIssueQueue", {
  queueName: "alterock-fetch-canonical-issue",
  connection: "AzureWebJobsStorage",
  handler: async (queueItem: unknown, context: InvocationContext): Promise<void> => {
    const message = parseQueueMessage<FetchCanonicalIssueQueueMessage>(queueItem);
    const result = await handleFetchCanonicalIssueMessage(message);
    context.log("fetch-canonical-issue result", {
      jobId: message.jobId,
      kind: result.kind,
    });
  },
});

app.storageQueue("ensureGitHubLinkQueue", {
  queueName: "alterock-ensure-github-link",
  connection: "AzureWebJobsStorage",
  handler: async (queueItem: unknown, context: InvocationContext): Promise<void> => {
    const message = parseQueueMessage<EnsureGitHubLinkQueueMessage>(queueItem);
    const result = await handleEnsureGitHubLinkMessage(message);
    context.log("ensure-github-link result", {
      jobId: message.jobId,
      kind: result.kind,
    });
  },
});

app.storageQueue("reclassifyQueue", {
  queueName: "alterock-reclassify",
  connection: "AzureWebJobsStorage",
  handler: async (queueItem: unknown, context: InvocationContext): Promise<void> => {
    const result = await handleReclassifyQueueMessage(queueItem);
    context.log("reclassify result", {
      kind: result.kind,
      inquiryId:
        result.kind === "reclassified"
          ? result.inquiry.inquiryId
          : "inquiryId" in result
            ? result.inquiryId
            : undefined,
    });
  },
});
