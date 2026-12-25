import {
  GetCatalogResponseSchema,
  RegisterBacklogAllowRequestSchema,
  RegisterBacklogAllowResponseSchema,
  RegisterCredentialRefRequestSchema,
  RegisterCredentialRefResponseSchema,
  RegisterProductRequestSchema,
  RegisterProductResponseSchema,
  type GetCatalogResponse,
  type RegisterBacklogAllowResponse,
  type RegisterCredentialRefResponse,
  type RegisterProductResponse,
} from "@alterock/contracts";
import {
  ensureTenantProductCatalog,
  listCatalogProducts,
  listCatalogTenants,
  registerBacklogProjectAllow,
  registerConnectorCredentialRef,
  registerProduct,
  resolveActor,
  resolveCatalogScope,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

export type CatalogHandlerDeps = {
  catalog: TenantProductCatalogRepository;
  defaultTenantId: string;
  defaultServiceActor?: string;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

export async function handleGetCatalog(
  deps: CatalogHandlerDeps,
  query?: { tenantId?: string },
): Promise<
  | { status: 200; body: GetCatalogResponse }
  | { status: 400; body: ErrorBody }
> {
  const ensured = await ensureTenantProductCatalog({
    repository: deps.catalog,
    now: deps.now,
  });

  // Everything below answers from this one read; each read is a slow round trip.
  const loaded = { getCatalog: async () => ensured.catalog };
  const scope = await resolveCatalogScope({
    repository: loaded,
    tenantId: deps.defaultTenantId,
  });
  if (scope.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_config",
        category: "invalid_input",
        message: scope.reason,
      },
    };
  }

  const filterTenantId = query?.tenantId?.trim() || undefined;
  if (filterTenantId) {
    const filtered = await resolveCatalogScope({
      repository: loaded,
      tenantId: filterTenantId,
    });
    if (filtered.kind === "rejected") {
      return {
        status: 400,
        body: {
          error: "invalid_input",
          category: "invalid_input",
          message: filtered.reason,
        },
      };
    }
  }

  const tenants = await listCatalogTenants({ repository: loaded });
  const products = await listCatalogProducts({
    repository: loaded,
    tenantId: filterTenantId,
  });
  const backlogProjectAllows = ensured.catalog.backlogProjectAllows.filter(
    (allow) => !filterTenantId || allow.tenantId === filterTenantId,
  );
  const connectorCredentialRefs =
    ensured.catalog.connectorCredentialRefs.filter(
      (ref) => !filterTenantId || ref.tenantId === filterTenantId,
    );

  const body = GetCatalogResponseSchema.parse({
    catalogId: ensured.catalog.catalogId,
    defaultTenantId: deps.defaultTenantId,
    tenants,
    products,
    backlogProjectAllows,
    connectorCredentialRefs,
  });

  return { status: 200, body };
}

export async function handleRegisterProduct(
  deps: CatalogHandlerDeps,
  rawBody: unknown,
): Promise<
  | { status: 200; body: RegisterProductResponse }
  | { status: 400; body: ErrorBody }
> {
  await ensureTenantProductCatalog({
    repository: deps.catalog,
    now: deps.now,
  });

  const parsed = RegisterProductRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: parsed.error.issues[0]?.message ?? "invalid body",
      },
    };
  }

  const actor = resolveActor({
    explicitActor: parsed.data.actor,
    defaultServiceActor: deps.defaultServiceActor,
  });

  const result = await registerProduct({
    repository: deps.catalog,
    tenantId: parsed.data.tenantId,
    productId: parsed.data.productId,
    displayName: parsed.data.displayName,
    githubRepository: parsed.data.githubRepository,
    actor,
    now: deps.now,
  });

  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }

  return {
    status: 200,
    body: RegisterProductResponseSchema.parse({
      status: result.kind,
      product: result.product,
      actor: result.actor,
    }),
  };
}

export async function handleRegisterBacklogAllow(
  deps: CatalogHandlerDeps,
  rawBody: unknown,
): Promise<
  | { status: 200; body: RegisterBacklogAllowResponse }
  | { status: 400; body: ErrorBody }
> {
  await ensureTenantProductCatalog({
    repository: deps.catalog,
    now: deps.now,
  });
  const parsed = RegisterBacklogAllowRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: parsed.error.issues[0]?.message ?? "invalid body",
      },
    };
  }
  const actor = resolveActor({
    explicitActor: parsed.data.actor,
    defaultServiceActor: deps.defaultServiceActor,
  });
  const result = await registerBacklogProjectAllow({
    repository: deps.catalog,
    tenantId: parsed.data.tenantId,
    spaceKey: parsed.data.spaceKey,
    projectKey: parsed.data.projectKey,
    productIds: parsed.data.productIds,
    githubRepository: parsed.data.githubRepository,
    actor,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: RegisterBacklogAllowResponseSchema.parse({
      status: result.kind,
      allow: result.allow,
      actor: result.actor,
    }),
  };
}

export async function handleRegisterCredentialRef(
  deps: CatalogHandlerDeps,
  rawBody: unknown,
): Promise<
  | { status: 200; body: RegisterCredentialRefResponse }
  | { status: 400; body: ErrorBody }
> {
  await ensureTenantProductCatalog({
    repository: deps.catalog,
    now: deps.now,
  });
  const parsed = RegisterCredentialRefRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: parsed.error.issues[0]?.message ?? "invalid body",
      },
    };
  }
  const actor = resolveActor({
    explicitActor: parsed.data.actor,
    defaultServiceActor: deps.defaultServiceActor,
  });
  const result = await registerConnectorCredentialRef({
    repository: deps.catalog,
    tenantId: parsed.data.tenantId,
    credentialKind: parsed.data.kind,
    kvSecretName: parsed.data.kvSecretName,
    actor,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return {
      status: 400,
      body: {
        error: "invalid_input",
        category: "invalid_input",
        message: result.reason,
      },
    };
  }
  return {
    status: 200,
    body: RegisterCredentialRefResponseSchema.parse({
      status: result.kind,
      credentialRef: result.credentialRef,
      actor: result.actor,
    }),
  };
}
