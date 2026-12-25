export type OperationsJobView = {
  jobId: string;
  type: "fetch-canonical-issue" | "ensure-github-link";
  state:
    | "queued"
    | "claimed"
    | "succeeded"
    | "retry_wait"
    | "poison"
    | "cancelled";
  attempts: number;
  lastErrorCategory?: string;
  nextAttemptAt?: string;
};

export type OperationsInquiryRow = {
  inquiryId: string;
  tenantId: string;
  issueKey: string;
  title: string;
  state: string;
  classificationStatus: "pending" | "classified" | "failed";
  labelConfirmationStatus: "none" | "proposed" | "confirmed";
  productIds: string[];
  attention: "none" | "stuck" | "failed";
  answer?: {
    draftId: string;
    status: "draft" | "in_review" | "approved" | "rejected";
    excerpt: string;
    citationCount: number;
    decidedBy?: string;
    updatedAt: string;
  };
  commentCount?: number;
  jobs: OperationsJobView[];
  createdAt: string;
  updatedAt?: string;
};

export type ListOperationsInquiriesResponse = {
  tenantId: string;
  productId?: string;
  focus: "all" | "attention";
  rows: OperationsInquiryRow[];
  /** "mock": approved answers are not really posted to Backlog. */
  backlogReplyMode?: "mock" | "live";
  serverTime?: string;
};

export type RetryPoisonJobResponse = {
  status: "retried" | "not_poison";
  job: OperationsJobView;
};

export type CatalogTenant = {
  tenantId: string;
  displayName: string;
  kind: "production" | "debug";
  status: "active" | "disabled";
};

export type CatalogProduct = {
  productId: string;
  tenantId: string;
  displayName: string;
  status: "active" | "disabled";
  githubRepository?: string;
};

export type GetCatalogResponse = {
  catalogId: string;
  defaultTenantId: string;
  tenants: CatalogTenant[];
  products: CatalogProduct[];
};

export function catalogPath(input?: { tenantId?: string }): string {
  const params = new URLSearchParams();
  if (input?.tenantId) {
    params.set("tenantId", input.tenantId);
  }
  const query = params.toString();
  return query ? `/api/catalog?${query}` : "/api/catalog";
}

export function registerProductPath(): string {
  return "/api/catalog/products";
}

export type RegisterProductResponse = {
  status: "created" | "updated";
  product: CatalogProduct;
  actor: string;
};

export function operationsInquiriesPath(input?: {
  tenantId?: string;
  productId?: string;
  focus?: "all" | "attention";
}): string {
  const params = new URLSearchParams();
  if (input?.tenantId) {
    params.set("tenantId", input.tenantId);
  }
  if (input?.productId) {
    params.set("productId", input.productId);
  }
  if (input?.focus && input.focus !== "all") {
    params.set("focus", input.focus);
  }
  const query = params.toString();
  return query ? `/api/operations/inquiries?${query}` : "/api/operations/inquiries";
}

export function retryPoisonJobPath(jobId: string): string {
  return `/api/operations/jobs/${encodeURIComponent(jobId)}/retry`;
}

export function cancelPoisonJobPath(jobId: string): string {
  return `/api/operations/jobs/${encodeURIComponent(jobId)}/cancel`;
}

export function visibleCatalogTenants(
  tenants: CatalogTenant[],
  debugMode: boolean,
): CatalogTenant[] {
  return tenants.filter(
    (tenant) =>
      tenant.status === "active" &&
      (debugMode || tenant.kind !== "debug"),
  );
}

export function pickDefaultTenantId(
  tenants: CatalogTenant[],
  preferredTenantId: string,
  debugMode: boolean,
): string {
  const visible = visibleCatalogTenants(tenants, debugMode);
  if (visible.some((tenant) => tenant.tenantId === preferredTenantId)) {
    return preferredTenantId;
  }
  const production = visible.find((tenant) => tenant.kind === "production");
  return production?.tenantId ?? visible[0]?.tenantId ?? preferredTenantId;
}

/** Scope products from a full catalog payload — avoids a second GET on tenant switch. */
export function productsForTenant(
  products: CatalogProduct[],
  tenantId: string,
): CatalogProduct[] {
  if (!tenantId) {
    return [];
  }
  return products.filter((product) => product.tenantId === tenantId);
}

export async function fetchCatalog(
  input?: { tenantId?: string; signal?: AbortSignal },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: GetCatalogResponse }
  | { ok: false; status: number; message: string }
> {
  try {
    const response = await fetchImpl(catalogPath(input), {
      signal: input?.signal,
    });
    const body = await readJsonSafe<GetCatalogResponse>(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: body?.message ?? `GET catalog failed (${response.status})`,
      };
    }
    if (!body) {
      return {
        ok: false,
        status: response.status,
        message: `GET catalog failed (${response.status})`,
      };
    }
    return { ok: true, body };
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return { ok: false, status: 0, message: "aborted" };
    }
    return {
      ok: false,
      status: 0,
      message: error instanceof Error ? error.message : "GET catalog failed",
    };
  }
}

async function readJsonSafe<T>(
  response: Response,
): Promise<(T & { message?: string }) | null> {
  const text = await response.text();
  if (!text.trim()) {
    return null;
  }
  try {
    return JSON.parse(text) as T & { message?: string };
  } catch {
    return null;
  }
}

export async function fetchOperationsInquiries(
  input?: { tenantId?: string; productId?: string; focus?: "all" | "attention" },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: ListOperationsInquiriesResponse }
  | { ok: false; status: number; message: string }
> {
  try {
    const response = await fetchImpl(operationsInquiriesPath(input));
    const body = await readJsonSafe<ListOperationsInquiriesResponse>(response);
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        message: body?.message ?? `GET failed (${response.status})`,
      };
    }
    if (!body) {
      return {
        ok: false,
        status: response.status,
        message: `GET failed (${response.status})`,
      };
    }
    return { ok: true, body };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      message: error instanceof Error ? error.message : "GET failed",
    };
  }
}

export async function postRegisterProduct(
  input: {
    tenantId: string;
    productId: string;
    displayName: string;
    githubRepository?: string;
    actor?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: RegisterProductResponse }
  | { ok: false; status: number; message: string }
> {
  const response = await fetchImpl(registerProductPath(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      tenantId: input.tenantId,
      productId: input.productId,
      displayName: input.displayName,
      githubRepository: input.githubRepository || undefined,
      actor: input.actor || undefined,
    }),
  });
  const body = (await response.json()) as RegisterProductResponse & {
    message?: string;
  };
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST register product failed (${response.status})`,
    };
  }
  return { ok: true, body };
}

export async function postRetryPoisonJob(
  input: { jobId: string; actor?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: RetryPoisonJobResponse }
  | { ok: false; status: number; message: string }
> {
  const response = await fetchImpl(retryPoisonJobPath(input.jobId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...(input.actor?.trim() ? { actor: input.actor.trim() } : {}),
    }),
  });
  const body = (await response.json()) as RetryPoisonJobResponse & {
    message?: string;
  };
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST failed (${response.status})`,
    };
  }
  return { ok: true, body };
}

export type CancelPoisonJobResponse = {
  status: "cancelled" | "not_poison";
  job: OperationsJobView;
};

export async function postCancelPoisonJob(
  input: { jobId: string; actor?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<
  | { ok: true; body: CancelPoisonJobResponse }
  | { ok: false; status: number; message: string }
> {
  const response = await fetchImpl(cancelPoisonJobPath(input.jobId), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      ...(input.actor?.trim() ? { actor: input.actor.trim() } : {}),
    }),
  });
  const body = (await response.json()) as CancelPoisonJobResponse & {
    message?: string;
  };
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: body.message ?? `POST failed (${response.status})`,
    };
  }
  return { ok: true, body };
}
