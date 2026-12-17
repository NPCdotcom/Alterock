import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelPoisonJobPath,
  catalogPath,
  fetchCatalog,
  fetchOperationsInquiries,
  operationsInquiriesPath,
  pickDefaultTenantId,
  postCancelPoisonJob,
  postRetryPoisonJob,
  productsForTenant,
  retryPoisonJobPath,
  visibleCatalogTenants,
} from "./operationsDashboardClient.ts";

test("productsForTenant scopes without a second catalog fetch", () => {
  const products = [
    {
      productId: "portal",
      tenantId: "alterbooth",
      displayName: "Portal",
      status: "active" as const,
    },
    {
      productId: "sikuttar",
      tenantId: "debug",
      displayName: "Sikuttar",
      status: "active" as const,
    },
  ];
  assert.deepEqual(
    productsForTenant(products, "alterbooth").map((p) => p.productId),
    ["portal"],
  );
  assert.deepEqual(
    productsForTenant(products, "debug").map((p) => p.productId),
    ["sikuttar"],
  );
  assert.deepEqual(productsForTenant(products, ""), []);
});

test("debug tenants stay hidden unless debug mode is on", () => {
  const tenants = [
    {
      tenantId: "alterbooth",
      displayName: "Alterbooth",
      kind: "production" as const,
      status: "active" as const,
    },
    {
      tenantId: "debug",
      displayName: "Debug (dummy)",
      kind: "debug" as const,
      status: "active" as const,
    },
  ];
  assert.deepEqual(
    visibleCatalogTenants(tenants, false).map((t) => t.tenantId),
    ["alterbooth"],
  );
  assert.equal(
    pickDefaultTenantId(tenants, "debug", false),
    "alterbooth",
  );
  assert.deepEqual(
    visibleCatalogTenants(tenants, true).map((t) => t.tenantId),
    ["alterbooth", "debug"],
  );
  assert.equal(pickDefaultTenantId(tenants, "debug", true), "debug");
});

test("AC1 paths point to operations APIs", () => {
  assert.equal(operationsInquiriesPath(), "/api/operations/inquiries");
  assert.equal(
    operationsInquiriesPath({
      tenantId: "debug",
      productId: "sikuttar",
      focus: "attention",
    }),
    "/api/operations/inquiries?tenantId=debug&productId=sikuttar&focus=attention",
  );
  assert.equal(catalogPath(), "/api/catalog");
  assert.equal(catalogPath({ tenantId: "debug" }), "/api/catalog?tenantId=debug");
  assert.equal(
    retryPoisonJobPath("job-1"),
    "/api/operations/jobs/job-1/retry",
  );
  assert.equal(
    cancelPoisonJobPath("job-1"),
    "/api/operations/jobs/job-1/cancel",
  );
});

test("AC2/AC3 fetch list and retry via client", async () => {
  const list = await fetchOperationsInquiries(
    { focus: "attention" },
    async (input) => {
      assert.equal(String(input), "/api/operations/inquiries?focus=attention");
      return new Response(
        JSON.stringify({
          tenantId: "alterbooth",
          focus: "attention",
          rows: [
            {
              inquiryId: "inq-1",
              tenantId: "alterbooth",
              issueKey: "SUPPORT-1",
              title: "t",
              state: "classified",
              classificationStatus: "classified",
              labelConfirmationStatus: "proposed",
              productIds: ["prod-a"],
              attention: "failed",
              jobs: [
                {
                  jobId: "job-1",
                  type: "ensure-github-link",
                  state: "poison",
                  attempts: 5,
                },
              ],
              createdAt: "2026-12-10T00:00:00.000Z",
            },
          ],
        }),
        { status: 200 },
      );
    },
  );
  assert.equal(list.ok, true);
  if (!list.ok) {
    return;
  }
  assert.equal(list.body.rows[0]?.attention, "failed");

  const retried = await postRetryPoisonJob(
    { jobId: "job-1", actor: "user:ops" },
    async (input, init) => {
      assert.equal(String(input), "/api/operations/jobs/job-1/retry");
      assert.equal(init?.method, "POST");
      return new Response(
        JSON.stringify({
          status: "retried",
          job: {
            jobId: "job-1",
            type: "ensure-github-link",
            state: "queued",
            attempts: 5,
          },
        }),
        { status: 200 },
      );
    },
  );
  assert.equal(retried.ok, true);
  if (!retried.ok) {
    return;
  }
  assert.equal(retried.body.job.state, "queued");

  const cancelled = await postCancelPoisonJob(
    { jobId: "job-1", actor: "user:ops" },
    async (input, init) => {
      assert.equal(String(input), "/api/operations/jobs/job-1/cancel");
      assert.equal(init?.method, "POST");
      return new Response(
        JSON.stringify({
          status: "cancelled",
          job: {
            jobId: "job-1",
            type: "ensure-github-link",
            state: "cancelled",
            attempts: 5,
          },
        }),
        { status: 200 },
      );
    },
  );
  assert.equal(cancelled.ok, true);
  if (!cancelled.ok) {
    return;
  }
  assert.equal(cancelled.body.job.state, "cancelled");
});

test("AC4 failure response becomes message", async () => {
  const failed = await fetchOperationsInquiries(undefined, async () => {
    return new Response(JSON.stringify({ message: "boom" }), { status: 500 });
  });
  assert.equal(failed.ok, false);
  if (failed.ok) {
    return;
  }
  assert.equal(failed.message, "boom");
});

test("AC5 OperationsDashboardPanel is wired in App", async () => {
  const source = await import("node:fs/promises").then((fs) =>
    fs.readFile(new URL("./App.tsx", import.meta.url), "utf8"),
  );
  assert.match(source, /OperationsDashboardPanel/);
});

test("fetchCatalog surfaces non-JSON gateway failures", async () => {
  const catalog = await fetchCatalog(undefined, async () => {
    return new Response("", { status: 502, statusText: "Bad Gateway" });
  });
  assert.equal(catalog.ok, false);
  if (catalog.ok) {
    return;
  }
  assert.equal(catalog.status, 502);
});

test("AC5 fetchCatalog returns tenants/products", async () => {
  const catalog = await fetchCatalog(undefined, async (input) => {
    assert.equal(String(input), "/api/catalog");
    return new Response(
      JSON.stringify({
        catalogId: "catalog-1",
        defaultTenantId: "alterbooth",
        tenants: [
          {
            tenantId: "alterbooth",
            displayName: "Alterbooth",
            kind: "production",
            status: "active",
          },
          {
            tenantId: "debug",
            displayName: "Debug",
            kind: "debug",
            status: "active",
          },
        ],
        products: [
          {
            productId: "sikuttar",
            tenantId: "debug",
            displayName: "Sikuttar",
            status: "active",
            githubRepository: "NPCdotcom/Sikuttar",
          },
        ],
      }),
      { status: 200 },
    );
  });
  assert.equal(catalog.ok, true);
  if (!catalog.ok) {
    return;
  }
  assert.equal(catalog.body.tenants.length, 2);
  assert.equal(catalog.body.products[0]?.productId, "sikuttar");
});
