import {
  DefaultAzureCredential,
  type TokenCredential,
} from "@azure/identity";
import {
  QueueClient,
  QueueServiceClient,
  type QueueSendMessageResponse,
} from "@azure/storage-queue";
import type {
  JobQueueTransport,
  QueueTransportMessage,
} from "@alterock/domain";

/** Minimal surface for unit tests without live Azure. */
export type AzureQueueSender = {
  createIfNotExists(): Promise<unknown>;
  sendMessage(
    messageText: string,
    options?: { visibilityTimeout?: number },
  ): Promise<QueueSendMessageResponse | unknown>;
};

export type AzureQueueSenderResolver = (
  queueName: string,
) => Promise<AzureQueueSender>;

export type AzureJobQueueTransportOptions = {
  ensureQueues?: boolean;
};

export class AzureJobQueueTransport implements JobQueueTransport {
  readonly #resolveSender: AzureQueueSenderResolver;
  readonly #ensureQueues: boolean;
  readonly #ensured = new Set<string>();

  constructor(
    resolveSender: AzureQueueSenderResolver,
    options?: AzureJobQueueTransportOptions,
  ) {
    this.#resolveSender = resolveSender;
    this.#ensureQueues = options?.ensureQueues ?? true;
  }

  async send(input: {
    queueName: string;
    message: QueueTransportMessage;
    visibilityTimeoutSeconds: number;
  }): Promise<void> {
    const sender = await this.#resolveSender(input.queueName);
    if (this.#ensureQueues && !this.#ensured.has(input.queueName)) {
      await sender.createIfNotExists();
      this.#ensured.add(input.queueName);
    }

    // Functions queue triggers expect base64 and the SDK sends text as it is.
    // Plain JSON goes to the poison queue without the function ever running.
    const text = Buffer.from(JSON.stringify(input.message)).toString("base64");
    await sender.sendMessage(text, {
      visibilityTimeout: input.visibilityTimeoutSeconds,
    });
  }
}

export type CreateAzureJobQueueTransportInput = {
  accountUrl?: string;
  connectionString?: string;
  credential?: TokenCredential;
  ensureQueues?: boolean;
};

/**
 * Prefer account URL + Managed Identity / DefaultAzureCredential.
 * Connection string is local/dev fallback only (Azurite / Functions local).
 */
export function createAzureJobQueueTransport(
  input: CreateAzureJobQueueTransportInput,
): AzureJobQueueTransport {
  const ensureQueues = input.ensureQueues ?? true;
  let service: QueueServiceClient;

  if (input.accountUrl) {
    service = new QueueServiceClient(
      input.accountUrl,
      input.credential ?? new DefaultAzureCredential(),
    );
  } else if (input.connectionString) {
    service = QueueServiceClient.fromConnectionString(input.connectionString);
  } else {
    throw new Error(
      "createAzureJobQueueTransport requires accountUrl or connectionString",
    );
  }

  const cache = new Map<string, QueueClient>();
  const resolveSender: AzureQueueSenderResolver = async (queueName) => {
    let client = cache.get(queueName);
    if (!client) {
      client = service.getQueueClient(queueName);
      cache.set(queueName, client);
    }
    return client;
  };

  return new AzureJobQueueTransport(resolveSender, { ensureQueues });
}

export type AzureQueueEnv = {
  AZURE_STORAGE_QUEUE_ACCOUNT_URL?: string;
  AZURE_STORAGE_CONNECTION_STRING?: string;
  AzureWebJobsStorage?: string;
};

/**
 * Returns null when no Azure Queue config is present (caller keeps in-memory).
 */
export function createAzureJobQueueTransportFromEnv(
  env: AzureQueueEnv = process.env,
): AzureJobQueueTransport | null {
  const accountUrl = env.AZURE_STORAGE_QUEUE_ACCOUNT_URL?.trim();
  if (accountUrl) {
    return createAzureJobQueueTransport({ accountUrl });
  }

  const connectionString =
    env.AZURE_STORAGE_CONNECTION_STRING?.trim() ||
    env.AzureWebJobsStorage?.trim();
  if (connectionString) {
    return createAzureJobQueueTransport({ connectionString });
  }

  return null;
}
