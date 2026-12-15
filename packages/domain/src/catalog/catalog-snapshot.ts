import type {
  BacklogProjectAllowRecord,
  ConnectorCredentialRefRecord,
  ProductRecord,
  TenantProductCatalogRepository,
  TenantProductCatalogSnapshot,
  TenantRecord,
} from "./types.js";

export type CatalogSnapshotV1 = {
  schemaVersion: "CatalogSnapshot.v1";
  exportedAt: string;
  tenants: TenantRecord[];
  products: ProductRecord[];
  backlogProjectAllows: BacklogProjectAllowRecord[];
  connectorCredentialRefs: ConnectorCredentialRefRecord[];
};

export type ExportCatalogSnapshotResult =
  | { kind: "ok"; snapshot: CatalogSnapshotV1 }
  | { kind: "rejected"; reason: string };

export type ImportCatalogSnapshotResult =
  | {
      kind: "imported";
      tenants: number;
      products: number;
      allows: number;
      credentialRefs: number;
    }
  | { kind: "rejected"; reason: string };

/** B-B: export normalized catalog as a portable snapshot (正本 remains tables). */
export async function exportCatalogSnapshot(input: {
  repository: TenantProductCatalogRepository;
  tenantId?: string;
  now?: string;
}): Promise<ExportCatalogSnapshotResult> {
  const catalog = await input.repository.getCatalog();
  if (!catalog) {
    return { kind: "rejected", reason: "catalog is not initialized" };
  }
  const tenantId = input.tenantId?.trim();
  const tenants = tenantId
    ? catalog.tenants.filter((row) => row.tenantId === tenantId)
    : catalog.tenants;
  if (tenantId && tenants.length === 0) {
    return { kind: "rejected", reason: "tenant not found" };
  }
  const tenantIds = new Set(tenants.map((row) => row.tenantId));
  const products = catalog.products.filter((row) =>
    tenantIds.has(row.tenantId),
  );
  const backlogProjectAllows = catalog.backlogProjectAllows.filter((row) =>
    tenantIds.has(row.tenantId),
  );
  const connectorCredentialRefs = catalog.connectorCredentialRefs.filter(
    (row) => tenantIds.has(row.tenantId),
  );
  return {
    kind: "ok",
    snapshot: {
      schemaVersion: "CatalogSnapshot.v1",
      exportedAt: input.now ?? new Date().toISOString(),
      tenants,
      products,
      backlogProjectAllows,
      connectorCredentialRefs,
    },
  };
}

/** B-B: import snapshot into normalized tables (upsert; does not delete extras). */
export async function importCatalogSnapshot(input: {
  repository: TenantProductCatalogRepository;
  snapshot: unknown;
  now?: string;
}): Promise<ImportCatalogSnapshotResult> {
  const snapshot = parseSnapshot(input.snapshot);
  if ("error" in snapshot) {
    return { kind: "rejected", reason: snapshot.error };
  }
  const now = input.now ?? new Date().toISOString();
  for (const tenant of snapshot.tenants) {
    await input.repository.upsertTenant({ tenant, now });
  }
  for (const product of snapshot.products) {
    await input.repository.upsertProduct({ product, now });
  }
  for (const allow of snapshot.backlogProjectAllows) {
    await input.repository.upsertBacklogProjectAllow({ allow, now });
  }
  for (const credentialRef of snapshot.connectorCredentialRefs) {
    await input.repository.upsertConnectorCredentialRef({ credentialRef, now });
  }
  return {
    kind: "imported",
    tenants: snapshot.tenants.length,
    products: snapshot.products.length,
    allows: snapshot.backlogProjectAllows.length,
    credentialRefs: snapshot.connectorCredentialRefs.length,
  };
}

function parseSnapshot(
  raw: unknown,
): CatalogSnapshotV1 | { error: string } {
  if (!raw || typeof raw !== "object") {
    return { error: "snapshot must be an object" };
  }
  const record = raw as Partial<CatalogSnapshotV1> &
    Partial<TenantProductCatalogSnapshot>;
  if (record.schemaVersion !== "CatalogSnapshot.v1") {
    return { error: "unsupported schemaVersion" };
  }
  if (!Array.isArray(record.tenants) || !Array.isArray(record.products)) {
    return { error: "tenants and products arrays are required" };
  }
  return {
    schemaVersion: "CatalogSnapshot.v1",
    exportedAt:
      typeof record.exportedAt === "string"
        ? record.exportedAt
        : new Date().toISOString(),
    tenants: record.tenants,
    products: record.products,
    backlogProjectAllows: Array.isArray(record.backlogProjectAllows)
      ? record.backlogProjectAllows
      : [],
    connectorCredentialRefs: Array.isArray(record.connectorCredentialRefs)
      ? record.connectorCredentialRefs
      : [],
  };
}
