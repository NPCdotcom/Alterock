import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelPoisonJobPath,
  fetchOperationsInquiries,
  operationsInquiriesPath,
  postCancelPoisonJob,
  postRetryPoisonJob,
  retryPoisonJobPath,
} from "./operationsDashboardClient.ts";

test("AC1 paths point to operations APIs", () => {
  assert.equal(operationsInquiriesPath(), "/api/operations/inquiries");
  assert.equal(
    operationsInquiriesPath({ productId: "prod-a", focus: "attention" }),
    "/api/operations/inquiries?productId=prod-a&focus=attention",
  );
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
