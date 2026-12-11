import type {
  CatalogEntityStatus,
  ConnectorCredentialRefRecord,
  CredentialKind,
  TenantProductCatalogRepository,
} from "./types.js";

const KINDS: CredentialKind[] = [
  "backlog_api_key",
  "backlog_webhook_secret",
  "github_pat",
  "azure_openai_key",
];

export type RegisterCredentialRefResult =
  | {
      kind: "created" | "updated";
      credentialRef: ConnectorCredentialRefRecord;
      actor: string;
    }
  | { kind: "rejected"; reason: string };

export async function registerConnectorCredentialRef(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  credentialKind: CredentialKind;
  kvSecretName: string;
  status?: CatalogEntityStatus;
  actor: string;
  now?: string;
}): Promise<RegisterCredentialRefResult> {
  const actor = input.actor.trim();
  if (!actor) {
    return { kind: "rejected", reason: "actor is required" };
  }
  const tenantId = input.tenantId.trim();
  const kvSecretName = input.kvSecretName.trim();
  if (!tenantId || !kvSecretName) {
    return {
      kind: "rejected",
      reason: "tenantId and kvSecretName are required",
    };
  }
  if (!KINDS.includes(input.credentialKind)) {
    return { kind: "rejected", reason: "unknown credential kind" };
  }

  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }
  const tenant = catalog.tenants.find((row) => row.tenantId === tenantId);
  if (!tenant || tenant.status !== "active") {
    return { kind: "rejected", reason: "tenant is unknown or disabled" };
  }

  const credentialRefId = `${tenantId}:${input.credentialKind}`;
  const existing = catalog.connectorCredentialRefs.find(
    (ref) => ref.credentialRefId === credentialRefId,
  );
  const credentialRef: ConnectorCredentialRefRecord = {
    credentialRefId,
    tenantId,
    kind: input.credentialKind,
    kvSecretName,
    status: input.status ?? "active",
  };
  const now = input.now ?? new Date().toISOString();
  await input.repository.upsertConnectorCredentialRef({
    credentialRef,
    now,
  });
  return {
    kind: existing ? "updated" : "created",
    credentialRef,
    actor,
  };
}
