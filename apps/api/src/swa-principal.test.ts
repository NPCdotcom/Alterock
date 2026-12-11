import assert from "node:assert/strict";
import test from "node:test";
import {
  authorizeSwaRequest,
  parseSwaClientPrincipalHeader,
} from "./swa-principal.js";

function encodePrincipal(roles: string[], details = "alice"): string {
  return Buffer.from(
    JSON.stringify({
      identityProvider: "github",
      userId: "uid-1",
      userDetails: details,
      userRoles: roles,
    }),
    "utf8",
  ).toString("base64");
}

test("parseSwaClientPrincipalHeader decodes roles", () => {
  const principal = parseSwaClientPrincipalHeader(
    encodePrincipal(["authenticated", "agent"]),
  );
  assert.ok(principal);
  assert.equal(principal.userDetails, "alice");
  assert.deepEqual(principal.userRoles, ["authenticated", "agent"]);
});

test("authorize open mode skips principal", () => {
  const decision = authorizeSwaRequest({
    principalHeader: null,
    required: "approver",
    authzMode: "open",
  });
  assert.equal(decision.ok, true);
});

test("authorize requires principal in swa mode", () => {
  const decision = authorizeSwaRequest({
    principalHeader: null,
    required: "agent",
    authzMode: "swa",
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.status, 401);
  }
});

test("authorize agent allows approver", () => {
  const decision = authorizeSwaRequest({
    principalHeader: encodePrincipal(["authenticated", "approver"]),
    required: "agent",
    authzMode: "swa",
  });
  assert.equal(decision.ok, true);
  if (decision.ok) {
    assert.equal(decision.actorHint, "user:alice");
  }
});

test("authorize approver rejects agent-only", () => {
  const decision = authorizeSwaRequest({
    principalHeader: encodePrincipal(["authenticated", "agent"]),
    required: "approver",
    authzMode: "swa",
  });
  assert.equal(decision.ok, false);
  if (!decision.ok) {
    assert.equal(decision.status, 403);
  }
});
