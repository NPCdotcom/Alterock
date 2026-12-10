import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  answerDraftPath,
  fetchLatestAnswerDraft,
  generateAnswerDraftPath,
  latestAnswerDraftPath,
  patchEditAnswerDraft,
  postGenerateAnswerDraft,
  postReviewAnswerDraft,
  postSubmitAnswerDraft,
  reviewAnswerDraftPath,
  submitAnswerDraftPath,
} from "./answerDraftClient.ts";

const sampleDraft = {
  draftId: "draft-1",
  inquiryId: "inq-1",
  tenantId: "alterbooth",
  status: "draft" as const,
  title: "Re: Login bug",
  segments: [
    {
      segmentId: "seg-1",
      kind: "inference" as const,
      text: "推定テキスト",
      citationDocumentIds: [],
    },
  ],
  searchCriteriaLabelKeys: ["area.auth"],
  createdBy: "user:alice",
  updatedBy: "user:alice",
  createdAt: "2026-12-10T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
};

test("AC1 client paths target answer-draft API", () => {
  assert.equal(
    generateAnswerDraftPath("abc/def"),
    "/api/inquiries/abc%2Fdef/answer-drafts/generate",
  );
  assert.equal(
    latestAnswerDraftPath("inq-1"),
    "/api/inquiries/inq-1/answer-drafts/latest",
  );
  assert.equal(answerDraftPath("draft/1"), "/api/answer-drafts/draft%2F1");
  assert.equal(
    submitAnswerDraftPath("draft-1"),
    "/api/answer-drafts/draft-1/submit",
  );
  assert.equal(
    reviewAnswerDraftPath("draft-1"),
    "/api/answer-drafts/draft-1/review",
  );
});

test("AC2 generate and load latest via client", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes("/answer-drafts/generate")) {
      return new Response(
        JSON.stringify({
          status: "generated",
          created: true,
          draft: sampleDraft,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(JSON.stringify(sampleDraft), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const generated = await postGenerateAnswerDraft(
    { inquiryId: "inq-1", actor: "user:alice" },
    fetchImpl,
  );
  assert.equal(generated.ok, true);
  if (generated.ok) {
    assert.equal(generated.body.draft.status, "draft");
  }

  const latest = await fetchLatestAnswerDraft("inq-1", fetchImpl);
  assert.equal(latest.ok, true);
  assert.equal(calls[0]?.init?.method, "POST");
  assert.ok(String(calls[0]?.url).endsWith("/answer-drafts/generate"));
  assert.ok(String(calls[1]?.url).endsWith("/answer-drafts/latest"));
});

test("AC3 edit title via client", async () => {
  const fetchImpl: typeof fetch = async (_input, init) => {
    assert.equal(init?.method, "PATCH");
    const payload = JSON.parse(String(init?.body)) as {
      actor: string;
      title: string;
    };
    assert.equal(payload.title, "Edited");
    return new Response(
      JSON.stringify({
        status: "edited",
        draft: { ...sampleDraft, title: "Edited" },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const edited = await patchEditAnswerDraft(
    { draftId: "draft-1", actor: "user:alice", title: "Edited" },
    fetchImpl,
  );
  assert.equal(edited.ok, true);
  if (edited.ok) {
    assert.equal(edited.body.draft.title, "Edited");
  }
});

test("AC4 submit and review via client", async () => {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(`${init?.method ?? "GET"} ${url}`);
    if (url.endsWith("/submit")) {
      return new Response(
        JSON.stringify({
          status: "submitted",
          draft: { ...sampleDraft, status: "in_review" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({
        status: "approved",
        draft: {
          ...sampleDraft,
          status: "approved",
          decidedBy: "user:bob",
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const submitted = await postSubmitAnswerDraft(
    { draftId: "draft-1", actor: "user:alice" },
    fetchImpl,
  );
  assert.equal(submitted.ok, true);
  if (submitted.ok) {
    assert.equal(submitted.body.draft.status, "in_review");
  }

  const approved = await postReviewAnswerDraft(
    { draftId: "draft-1", actor: "user:bob", decision: "approve" },
    fetchImpl,
  );
  assert.equal(approved.ok, true);
  if (approved.ok) {
    assert.equal(approved.body.status, "approved");
  }
  assert.ok(calls[0]?.includes("/submit"));
  assert.ok(calls[1]?.includes("/review"));
});

test("AC5 AnswerDraftPanel is wired in App", () => {
  const appPath = join(dirname(fileURLToPath(import.meta.url)), "App.tsx");
  const source = readFileSync(appPath, "utf8");
  assert.match(source, /AnswerDraftPanel/);
  assert.match(source, /from '\.\/AnswerDraftPanel\.tsx'/);
});
