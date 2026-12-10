/** Well-known Azurite / Storage Emulator credentials (local only). */
export const AZURITE_ACCOUNT_NAME = "devstoreaccount1";
export const AZURITE_ACCOUNT_KEY =
  "Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==";

export const AZURITE_QUEUE_HOST = "127.0.0.1";
export const AZURITE_QUEUE_PORT = 10_001;

export const AZURITE_CONNECTION_STRING =
  `DefaultEndpointsProtocol=http;AccountName=${AZURITE_ACCOUNT_NAME};AccountKey=${AZURITE_ACCOUNT_KEY};QueueEndpoint=http://${AZURITE_QUEUE_HOST}:${AZURITE_QUEUE_PORT}/${AZURITE_ACCOUNT_NAME};`;
