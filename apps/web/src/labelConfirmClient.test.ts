import assert from "node:assert/strict";
import test from "node:test";
import {
  confirmLabelsPath,
  fetchInquiryLabels,
  inquiryLabelsPath,
  postConfirmLabels,
} from "./labelConfirmClient.ts";

test("AC5 client paths target confirm API", () => {
  assert.equal(
    inquiryLabelsPath("abc/def"),
    "/api/inquiries/abc%2Fdef",
  );
  assert.equal(
    confirmLabelsPath("inq-1"),
    "/api/inquiries/inq-1/labels/confirm",
  );
});

test("AC5 client calls GET and POST confirm endpoints", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("/labels/confirm")) {
      return new Response(
        JSON.stringify({
          status: "confirmed",
          revised: false,
          inquiry: {
            inquiryId: "inq-1",
            tenantId: "alterbooth",
            issueKey: "SUPPORT-1",
            title: "t",
            body: "question",
            classificationStatus: "classified",
            labelConfirmationStatus: "confirmed",
            state: "labels_confirmed",
            labels: [],
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        inquiryId: "inq-1",
        tenantId: "alterbooth",
        issueKey: "SUPPORT-1",
        title: "t",
        body: "question",
        classificationStatus: "classified",
        labelConfirmationStatus: "proposed",
        state: "classified",
        labels: [{ labelId: "l1", labelKey: "topic.defect", displayName: "不具合", confidence: 0.9 }],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const loaded = await fetchInquiryLabels("inq-1", fetchImpl);
  assert.equal(loaded.ok, true);
  if (loaded.ok) {
    assert.equal(loaded.body.labelConfirmationStatus, "proposed");
  }

  const confirmed = await postConfirmLabels(
    { inquiryId: "inq-1", actor: "user:alice" },
    fetchImpl,
  );
  assert.equal(confirmed.ok, true);
  assert.equal(calls[1]?.init?.method, "POST");
  assert.ok(String(calls[1]?.url).endsWith("/labels/confirm"));
});
