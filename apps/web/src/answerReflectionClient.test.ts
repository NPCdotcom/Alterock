import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  fetchLatestAnswerReflection,
  latestAnswerReflectionPath,
  postReflectAnswerDraft,
  reflectAnswerDraftPath,
} from "./answerReflectionClient.ts";

const sampleReflection = {
  reflectionId: "refl-1",
  naturalKey: "alterbooth:backlog:ALTER:SUPPORT:SUPPORT-1:draft:draft-1",
  draftId: "draft-1",
  inquiryId: "inq-1",
  tenantId: "alterbooth",
  target: "backlog" as const,
  status: "succeeded" as const,
  body: "## fact\n- a\n\n## inference\n- b\n\n## missing\n(none)",
  actor: "user:carol",
  externalCommentId: "comment-1",
  attemptCount: 1,
  createdAt: "2026-12-10T00:00:00.000Z",
  updatedAt: "2026-12-10T00:00:00.000Z",
};

test("AC1 client paths target reflection API", () => {
  assert.equal(
    reflectAnswerDraftPath("draft/1"),
    "/api/answer-drafts/draft%2F1/reflect",
  );
  assert.equal(
    latestAnswerReflectionPath("draft-1"),
    "/api/answer-drafts/draft-1/reflection",
  );
});

test("AC2 reflect via client", async () => {
  const fetchImpl: typeof fetch = async (input, init) => {
    assert.equal(init?.method, "POST");
    assert.ok(String(input).endsWith("/reflect"));
    return new Response(
      JSON.stringify({
        status: "reflected",
        created: true,
        reflection: sampleReflection,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const result = await postReflectAnswerDraft(
    { draftId: "draft-1", actor: "user:carol" },
    fetchImpl,
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.body.status, "reflected");
    assert.equal(result.body.reflection.status, "succeeded");
  }
});

test("AC3 load latest via client", async () => {
  const fetchImpl: typeof fetch = async (input) => {
    assert.ok(String(input).endsWith("/reflection"));
    return new Response(JSON.stringify(sampleReflection), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const result = await fetchLatestAnswerReflection("draft-1", fetchImpl);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.body.draftId, "draft-1");
  }
});

test("AC4 failed reflect body is surfaced", async () => {
  const fetchImpl: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        status: "failed",
        reflection: {
          ...sampleReflection,
          status: "failed",
          lastError: "backlog down",
          externalCommentId: undefined,
        },
      }),
      { status: 502, headers: { "content-type": "application/json" } },
    );

  const result = await postReflectAnswerDraft(
    { draftId: "draft-1", actor: "user:carol" },
    fetchImpl,
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.body.status, "failed");
    assert.equal(result.body.reflection.lastError, "backlog down");
  }

  const missing: typeof fetch = async () =>
    new Response(JSON.stringify({ message: "not found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  const err = await fetchLatestAnswerReflection("missing", missing);
  assert.equal(err.ok, false);
  if (!err.ok) {
    assert.equal(err.status, 404);
    assert.match(err.message, /not found/i);
  }
});

test("AC5 AnswerReflectionPanel is wired in App", () => {
  const appPath = join(dirname(fileURLToPath(import.meta.url)), "App.tsx");
  const source = readFileSync(appPath, "utf8");
  assert.match(source, /AnswerReflectionPanel/);
  assert.match(source, /from '\.\/AnswerReflectionPanel\.tsx'/);
});
