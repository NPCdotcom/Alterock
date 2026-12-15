import type {
  ConnectorCredentialRefRecord,
  CredentialKind,
  TenantProductCatalogRepository,
} from "./types.js";

export type ResolveCredentialRefResult =
  | { kind: "resolved"; credentialRef: ConnectorCredentialRefRecord }
  | { kind: "not_found"; tenantId: string; credentialKind: CredentialKind }
  | { kind: "rejected"; reason: string };

export async function resolveCredentialRef(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  kind: CredentialKind;
}): Promise<ResolveCredentialRefResult> {
  const tenantId = input.tenantId.trim();
  if (!tenantId) {
    return { kind: "rejected", reason: "tenantId is required" };
  }
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }
  const credentialRef = catalog.connectorCredentialRefs.find(
    (ref) =>
      ref.tenantId === tenantId &&
      ref.kind === input.kind &&
      ref.status === "active",
  );
  if (!credentialRef) {
    return { kind: "not_found", tenantId, credentialKind: input.kind };
  }
  return { kind: "resolved", credentialRef };
}

/** Secret loader port — values come from KV / env map; never stored in catalog. */
export type SecretValueLoader = {
  getSecret(kvSecretName: string): Promise<string | null>;
};

export type LoadConnectorSecretResult =
  | {
      kind: "loaded";
      credentialKind: CredentialKind;
      kvSecretName: string;
      value: string;
    }
  | { kind: "not_found"; tenantId: string; credentialKind: CredentialKind }
  | { kind: "missing_secret"; kvSecretName: string }
  | { kind: "rejected"; reason: string };

export async function loadConnectorSecret(input: {
  repository: TenantProductCatalogRepository;
  tenantId: string;
  kind: CredentialKind;
  secrets: SecretValueLoader;
}): Promise<LoadConnectorSecretResult> {
  const resolved = await resolveCredentialRef(input);
  if (resolved.kind === "rejected") {
    return resolved;
  }
  if (resolved.kind === "not_found") {
    return {
      kind: "not_found",
      tenantId: resolved.tenantId,
      credentialKind: resolved.credentialKind,
    };
  }
  const value = await input.secrets.getSecret(
    resolved.credentialRef.kvSecretName,
  );
  if (!value) {
    return {
      kind: "missing_secret",
      kvSecretName: resolved.credentialRef.kvSecretName,
    };
  }
  return {
    kind: "loaded",
    credentialKind: resolved.credentialRef.kind,
    kvSecretName: resolved.credentialRef.kvSecretName,
    value,
  };
}

/** Env/map loader: SECRET__{name} or exact name key (also tries _ / - aliases). */
export class EnvSecretValueLoader implements SecretValueLoader {
  constructor(private readonly env: Record<string, string | undefined>) {}

  async getSecret(kvSecretName: string): Promise<string | null> {
    for (const key of secretEnvCandidates(kvSecretName)) {
      const direct = this.env[key]?.trim();
      if (direct) return direct;
      const prefixed = this.env[`SECRET__${key}`]?.trim();
      if (prefixed) return prefixed;
    }
    return null;
  }
}

export function secretEnvCandidates(kvSecretName: string): string[] {
  const name = kvSecretName.trim();
  if (!name) return [];
  const underscored = name.replaceAll("-", "_");
  const hyphenated = name.replaceAll("_", "-");
  return [...new Set([name, underscored, hyphenated])];
}
