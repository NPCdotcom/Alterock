import assert from "node:assert/strict";
import test from "node:test";
import {
  applyRoleOverrides,
  authorizeSwaRequest,
  isPlatformAuthEnforced,
  parseSwaClientPrincipalHeader,
  resolveSwaPrincipalFromHeaders,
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

test("resolveSwaPrincipalFromHeaders reads client principal", () => {
  const headers = new Map<string, string>([
    ["x-ms-client-principal", encodePrincipal(["authenticated", "agent"])],
  ]);
  const principal = resolveSwaPrincipalFromHeaders({
    get: (name) => headers.get(name.toLowerCase()) ?? headers.get(name) ?? null,
  });
  assert.ok(principal);
  assert.deepEqual(principal.userRoles, ["authenticated", "agent"]);
});

test("applyRoleOverrides merges env map by userDetails", () => {
  const previous = process.env.ALTEROCK_SWA_ROLE_OVERRIDES;
  process.env.ALTEROCK_SWA_ROLE_OVERRIDES = JSON.stringify({
    alice: ["agent", "approver"],
  });
  try {
    const principal = applyRoleOverrides({
      identityProvider: "github",
      userId: "uid-1",
      userDetails: "alice",
      userRoles: ["authenticated"],
    });
    assert.ok(principal.userRoles.includes("agent"));
    assert.ok(principal.userRoles.includes("approver"));
  } finally {
    if (previous === undefined) {
      delete process.env.ALTEROCK_SWA_ROLE_OVERRIDES;
    } else {
      process.env.ALTEROCK_SWA_ROLE_OVERRIDES = previous;
    }
  }
});

test("authorize via headers + overrides grants agent", () => {
  const previous = process.env.ALTEROCK_SWA_ROLE_OVERRIDES;
  process.env.ALTEROCK_SWA_ROLE_OVERRIDES = JSON.stringify({
    alice: ["agent"],
  });
  try {
    const headers = new Map<string, string>([
      ["x-ms-client-principal", encodePrincipal(["authenticated"])],
    ]);
    const decision = authorizeSwaRequest({
      headers: {
        get: (name) =>
          headers.get(name.toLowerCase()) ?? headers.get(name) ?? null,
      },
      required: "agent",
      authzMode: "swa",
    });
    assert.equal(decision.ok, true);
  } finally {
    if (previous === undefined) {
      delete process.env.ALTEROCK_SWA_ROLE_OVERRIDES;
    } else {
      process.env.ALTEROCK_SWA_ROLE_OVERRIDES = previous;
    }
  }
});

test("unsigned JWT headers grant nothing", () => {
  const payload = Buffer.from(
    JSON.stringify({ sub: "x", name: "alice", roles: ["approver"] }),
  ).toString("base64url");
  const jwt = `Bearer e30.${payload}.forged`;
  const only = new Map([
    ["authorization", jwt],
    ["x-ms-auth-token", jwt],
  ]);
  assert.equal(
    resolveSwaPrincipalFromHeaders({ get: (n) => only.get(n.toLowerCase()) ?? null }),
    null,
  );
  const mixed = new Map([
    ...only,
    ["x-ms-client-principal", encodePrincipal(["authenticated", "agent"])],
  ] as Array<[string, string]>);
  const decision = authorizeSwaRequest({
    headers: { get: (n) => mixed.get(n.toLowerCase()) ?? null },
    required: "approver",
    authzMode: "swa",
  });
  assert.equal(decision.ok, false);
});

test("on Azure, identity headers need App Service authentication", () => {
  assert.equal(isPlatformAuthEnforced({}), true);
  assert.equal(isPlatformAuthEnforced({ WEBSITE_SITE_NAME: "f" }), false);
  assert.equal(
    isPlatformAuthEnforced({ WEBSITE_SITE_NAME: "f", WEBSITE_AUTH_ENABLED: "True" }),
    true,
  );
  assert.equal(
    isPlatformAuthEnforced({
      WEBSITE_SITE_NAME: "f",
      ALTEROCK_PLATFORM_AUTH: "enforced",
    }),
    true,
  );
});
