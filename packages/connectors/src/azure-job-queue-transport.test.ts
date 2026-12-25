import assert from "node:assert/strict";
import test from "node:test";
import {
  AzureJobQueueTransport,
  createAzureJobQueueTransportFromEnv,
  type AzureQueueSender,
} from "./azure-job-queue-transport.js";

function createFakeSender() {
  const calls: Array<{
    queueName: string;
    messageText: string;
    visibilityTimeout?: number;
  }> = [];
  const created: string[] = [];

  const senders = new Map<string, AzureQueueSender>();
  const resolve = async (queueName: string): Promise<AzureQueueSender> => {
    let sender = senders.get(queueName);
    if (!sender) {
      sender = {
        async createIfNotExists() {
          created.push(queueName);
        },
        async sendMessage(messageText, options) {
          calls.push({
            queueName,
            messageText,
            visibilityTimeout: options?.visibilityTimeout,
          });
        },
      };
      senders.set(queueName, sender);
    }
    return sender;
  };

  return { resolve, calls, created };
}

test("AC1 send posts base64 JSON, as Functions triggers expect", async () => {
  const fake = createFakeSender();
  const transport = new AzureJobQueueTransport(fake.resolve);

  await transport.send({
    queueName: "alterock-fetch-canonical-issue",
    message: {
      jobId: "11111111-1111-1111-1111-111111111111",
      jobType: "fetch-canonical-issue",
      schemaVersion: "IntakeJobQueue.v1",
    },
    visibilityTimeoutSeconds: 0,
  });

  assert.equal(fake.calls.length, 1);
  assert.equal(fake.calls[0]?.queueName, "alterock-fetch-canonical-issue");
  const text = Buffer.from(fake.calls[0]!.messageText, "base64").toString("utf8");
  assert.deepEqual(JSON.parse(text), {
    jobId: "11111111-1111-1111-1111-111111111111",
    jobType: "fetch-canonical-issue",
    schemaVersion: "IntakeJobQueue.v1",
  });
});

test("AC2 visibilityTimeoutSeconds is forwarded to sendMessage", async () => {
  const fake = createFakeSender();
  const transport = new AzureJobQueueTransport(fake.resolve, {
    ensureQueues: false,
  });

  await transport.send({
    queueName: "alterock-ensure-github-link",
    message: {
      jobId: "22222222-2222-2222-2222-222222222222",
      jobType: "ensure-github-link",
      schemaVersion: "IntakeJobQueue.v1",
    },
    visibilityTimeoutSeconds: 30,
  });

  assert.equal(fake.calls[0]?.visibilityTimeout, 30);

  await transport.send({
    queueName: "alterock-ensure-github-link",
    message: {
      jobId: "33333333-3333-3333-3333-333333333333",
      jobType: "ensure-github-link",
      schemaVersion: "IntakeJobQueue.v1",
    },
    visibilityTimeoutSeconds: 0,
  });
  assert.equal(fake.calls[1]?.visibilityTimeout, 0);
});

test("AC3 createIfNotExists runs once per queue when ensureQueues", async () => {
  const fake = createFakeSender();
  const transport = new AzureJobQueueTransport(fake.resolve, {
    ensureQueues: true,
  });

  const message = {
    jobId: "44444444-4444-4444-4444-444444444444",
    jobType: "fetch-canonical-issue" as const,
    schemaVersion: "IntakeJobQueue.v1" as const,
  };

  await transport.send({
    queueName: "q-a",
    message,
    visibilityTimeoutSeconds: 0,
  });
  await transport.send({
    queueName: "q-a",
    message,
    visibilityTimeoutSeconds: 0,
  });
  await transport.send({
    queueName: "q-b",
    message,
    visibilityTimeoutSeconds: 0,
  });

  assert.deepEqual(fake.created, ["q-a", "q-b"]);
});

test("AC4 factory prefers account URL, else connection string, else null", () => {
  assert.equal(createAzureJobQueueTransportFromEnv({}), null);

  const fromUrl = createAzureJobQueueTransportFromEnv({
    AZURE_STORAGE_QUEUE_ACCOUNT_URL: "https://example.queue.core.windows.net",
  });
  assert.ok(fromUrl);

  const fromConn = createAzureJobQueueTransportFromEnv({
    AzureWebJobsStorage:
      "DefaultEndpointsProtocol=https;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;QueueEndpoint=http://127.0.0.1:10001/devstoreaccount1;",
  });
  assert.ok(fromConn);

  const prefersUrl = createAzureJobQueueTransportFromEnv({
    AZURE_STORAGE_QUEUE_ACCOUNT_URL: "https://example.queue.core.windows.net",
    AzureWebJobsStorage: "UseDevelopmentStorage=true",
  });
  assert.ok(prefersUrl);
});
