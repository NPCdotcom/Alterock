import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { QueueServiceClient } from "@azure/storage-queue";
import {
  createAzureJobQueueTransport,
  createAzureJobQueueTransportFromEnv,
} from "./azure-job-queue-transport.js";
import {
  AZURITE_CONNECTION_STRING,
  AZURITE_QUEUE_HOST,
  AZURITE_QUEUE_PORT,
} from "./azurite-connection.js";

const require = createRequire(import.meta.url);

async function azuriteReady(): Promise<boolean> {
  try {
    const client = QueueServiceClient.fromConnectionString(AZURITE_CONNECTION_STRING);
    await client.getQueueClient("alterock-smoke-probe").exists();
    return true;
  } catch {
    return false;
  }
}

async function waitUntilReady(timeoutMs: number): Promise<boolean> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await azuriteReady()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

async function killStrayAzurite(): Promise<void> {
  // Best-effort: previous smoke runs may leave Azurite holding :10001.
  if (process.platform === "win32") {
    await new Promise<void>((resolve) => {
      const killer = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'azurite[/\\\\]dist[/\\\\]src[/\\\\]azurite\\.js' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
        ],
        { stdio: "ignore" },
      );
      killer.on("exit", () => resolve());
      killer.on("error", () => resolve());
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

async function startAzurite(): Promise<{
  process: ChildProcess;
  location: string;
}> {
  await killStrayAzurite();
  const location = await mkdtemp(join(tmpdir(), "alterock-azurite-"));
  const azuriteEntry = require.resolve("azurite/dist/src/azurite.js");
  const child = spawn(
    process.execPath,
    [
      azuriteEntry,
      "--silent",
      "--skipApiVersionCheck",
      "--location",
      location,
      "--blobHost",
      "127.0.0.1",
      "--blobPort",
      "10000",
      "--queueHost",
      AZURITE_QUEUE_HOST,
      "--queuePort",
      String(AZURITE_QUEUE_PORT),
      "--tableHost",
      "127.0.0.1",
      "--tablePort",
      "10002",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const ready = await waitUntilReady(25_000);
  if (!ready) {
    const stderr = child.stderr.read()?.toString?.() ?? "";
    child.kill("SIGTERM");
    await rm(location, { recursive: true, force: true });
    throw new Error(`Azurite did not become ready within 25s. ${stderr}`);
  }

  return { process: child, location };
}

let azurite: { process: ChildProcess; location: string } | null = null;
let startedByTest = false;

test.before(async () => {
  if (await azuriteReady()) {
    return;
  }
  azurite = await startAzurite();
  startedByTest = true;
});

test.after(async () => {
  if (!startedByTest || !azurite) {
    return;
  }
  azurite.process.kill("SIGTERM");
  await new Promise((resolve) => setTimeout(resolve, 300));
  if (!azurite.process.killed) {
    azurite.process.kill("SIGKILL");
  }
  await killStrayAzurite();
  await rm(azurite.location, { recursive: true, force: true });
});

test("AC4/AC5 Azurite env factory is non-null (self-start covers offline case)", () => {
  const transport = createAzureJobQueueTransportFromEnv({
    AzureWebJobsStorage: AZURITE_CONNECTION_STRING,
  });
  assert.ok(transport);
});

test("AC1 Azurite accepts queue create + send", async () => {
  const transport = createAzureJobQueueTransport({
    connectionString: AZURITE_CONNECTION_STRING,
  });
  const queueName = `alterock-smoke-${Date.now()}`;
  await transport.send({
    queueName,
    message: {
      jobId: "11111111-1111-1111-1111-111111111111",
      jobType: "fetch-canonical-issue",
      schemaVersion: "IntakeJobQueue.v1",
    },
    visibilityTimeoutSeconds: 0,
  });

  const service = QueueServiceClient.fromConnectionString(AZURITE_CONNECTION_STRING);
  const queue = service.getQueueClient(queueName);
  const props = await queue.getProperties();
  assert.ok((props.approximateMessagesCount ?? 0) >= 1);
});

test("AC2 peek returns JSON schemaVersion", async () => {
  const transport = createAzureJobQueueTransport({
    connectionString: AZURITE_CONNECTION_STRING,
  });
  const queueName = `alterock-smoke-read-${Date.now()}`;
  await transport.send({
    queueName,
    message: {
      outboxId: "22222222-2222-2222-2222-222222222222",
      eventType: "InquiryAccepted.v1",
      schemaVersion: "InquiryAcceptedQueue.v1",
      inquiryId: "33333333-3333-3333-3333-333333333333",
    },
    visibilityTimeoutSeconds: 0,
  });

  const service = QueueServiceClient.fromConnectionString(AZURITE_CONNECTION_STRING);
  const queue = service.getQueueClient(queueName);
  const peeked = await queue.peekMessages({ numberOfMessages: 1 });
  const raw = peeked.peekedMessageItems[0]?.messageText;
  assert.ok(raw);
  let parsed: { schemaVersion?: string };
  try {
    parsed = JSON.parse(raw) as { schemaVersion?: string };
  } catch {
    parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as {
      schemaVersion?: string;
    };
  }
  assert.equal(parsed.schemaVersion, "InquiryAcceptedQueue.v1");
});

test("AC3 visibilityTimeoutSeconds=5 send succeeds", async () => {
  const transport = createAzureJobQueueTransport({
    connectionString: AZURITE_CONNECTION_STRING,
  });
  const queueName = `alterock-smoke-vis-${Date.now()}`;
  await transport.send({
    queueName,
    message: {
      jobId: "44444444-4444-4444-4444-444444444444",
      jobType: "ensure-github-link",
      schemaVersion: "IntakeJobQueue.v1",
    },
    visibilityTimeoutSeconds: 5,
  });

  const service = QueueServiceClient.fromConnectionString(AZURITE_CONNECTION_STRING);
  const queue = service.getQueueClient(queueName);
  const immediate = await queue.receiveMessages({ numberOfMessages: 1 });
  assert.equal(immediate.receivedMessageItems.length, 0);
});
