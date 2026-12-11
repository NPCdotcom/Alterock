/**
 * Azure Static Web Apps client principal (x-ms-client-principal).
 * @see https://learn.microsoft.com/azure/static-web-apps/user-information
 */

export type SwaClientPrincipal = {
  identityProvider: string;
  userId: string;
  userDetails: string;
  userRoles: string[];
};

export type AuthzDecision =
  | { ok: true; principal: SwaClientPrincipal | null; actorHint?: string }
  | { ok: false; status: 401 | 403; message: string };

const ROLE_AGENT = "agent";
const ROLE_APPROVER = "approver";

export function parseSwaClientPrincipalHeader(
  headerValue: string | null | undefined,
): SwaClientPrincipal | null {
  if (!headerValue?.trim()) {
    return null;
  }
  try {
    const json = Buffer.from(headerValue, "base64").toString("utf8");
    const raw = JSON.parse(json) as Record<string, unknown>;
    const identityProvider =
      typeof raw.identityProvider === "string" ? raw.identityProvider : "";
    const userId = typeof raw.userId === "string" ? raw.userId : "";
    const userDetails =
      typeof raw.userDetails === "string" ? raw.userDetails : "";
    const userRoles = Array.isArray(raw.userRoles)
      ? raw.userRoles.filter((role): role is string => typeof role === "string")
      : [];
    if (!userId) {
      return null;
    }
    return { identityProvider, userId, userDetails, userRoles };
  } catch {
    return null;
  }
}

export function principalHasAnyRole(
  principal: SwaClientPrincipal | null,
  roles: string[],
): boolean {
  if (!principal) {
    return false;
  }
  const set = new Set(principal.userRoles.map((role) => role.toLowerCase()));
  return roles.some((role) => set.has(role.toLowerCase()));
}

export function actorHintFromPrincipal(
  principal: SwaClientPrincipal | null,
): string | undefined {
  if (!principal) {
    return undefined;
  }
  const detail = principal.userDetails.trim();
  if (detail) {
    return `user:${detail}`;
  }
  return `user:${principal.userId}`;
}

/**
 * Gate for operator mutations.
 * - When SWA auth is enforced at the edge, anonymous should not reach here.
 * - Allow bypass when ALTEROCK_AUTHZ_MODE=open (local/dev without SWA).
 * - Reflect / customer-facing require approver; other ops need agent or approver.
 */
/** Local/dev defaults to open; Azure Functions default to SWA enforcement. */
export function resolveAuthzMode(explicit?: string | null): string {
  const fromEnv = (explicit ?? process.env.ALTEROCK_AUTHZ_MODE ?? "").trim();
  if (fromEnv) {
    return fromEnv.toLowerCase();
  }
  return process.env.WEBSITE_SITE_NAME ? "swa" : "open";
}

export function authorizeSwaRequest(input: {
  principalHeader: string | null | undefined;
  required: "authenticated" | "agent" | "approver";
  authzMode?: string | null;
}): AuthzDecision {
  const mode = resolveAuthzMode(input.authzMode);
  if (mode === "open" || mode === "off" || mode === "disabled") {
    return { ok: true, principal: null };
  }

  const principal = parseSwaClientPrincipalHeader(input.principalHeader);
  if (!principal) {
    return {
      ok: false,
      status: 401,
      message: "authentication required (SWA client principal missing)",
    };
  }

  const roles = principal.userRoles.map((role) => role.toLowerCase());
  const authenticated =
    roles.includes("authenticated") ||
    roles.includes(ROLE_AGENT) ||
    roles.includes(ROLE_APPROVER);

  if (!authenticated) {
    return {
      ok: false,
      status: 401,
      message: "authentication required",
    };
  }

  if (input.required === "authenticated") {
    return {
      ok: true,
      principal,
      actorHint: actorHintFromPrincipal(principal),
    };
  }

  if (input.required === "approver") {
    if (!principalHasAnyRole(principal, [ROLE_APPROVER])) {
      return {
        ok: false,
        status: 403,
        message: "approver role required for customer-facing reflection",
      };
    }
    return {
      ok: true,
      principal,
      actorHint: actorHintFromPrincipal(principal),
    };
  }

  // agent
  if (!principalHasAnyRole(principal, [ROLE_AGENT, ROLE_APPROVER])) {
    return {
      ok: false,
      status: 403,
      message: "agent or approver role required",
    };
  }

  return {
    ok: true,
    principal,
    actorHint: actorHintFromPrincipal(principal),
  };
}

export const SWA_ROLES = {
  agent: ROLE_AGENT,
  approver: ROLE_APPROVER,
} as const;
