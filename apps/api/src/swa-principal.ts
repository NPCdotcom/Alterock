/**
 * Azure Static Web Apps client principal (x-ms-client-principal).
 * These headers are not signed. They are trusted only because App Service
 * authentication ("Easy Auth", set up when SWA links the Function App) rejects
 * requests that did not come through SWA. See isPlatformAuthEnforced.
 * @see https://learn.microsoft.com/azure/static-web-apps/user-information
 */

export type SwaClientPrincipal = {
  identityProvider: string;
  userId: string;
  userDetails: string;
  userRoles: string[];
};

export type HeaderReader = {
  get(name: string): string | null;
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
    const json = Buffer.from(headerValue.trim(), "base64").toString("utf8");
    return normalizePrincipal(JSON.parse(json) as Record<string, unknown>);
  } catch {
    return null;
  }
}

function normalizePrincipal(
  raw: Record<string, unknown>,
): SwaClientPrincipal | null {
  const identityProvider =
    typeof raw.identityProvider === "string"
      ? raw.identityProvider
      : typeof raw.auth_typ === "string"
        ? raw.auth_typ
        : typeof raw.idp === "string"
          ? raw.idp
          : "";
  const userId =
    typeof raw.userId === "string"
      ? raw.userId
      : typeof raw.user_id === "string"
        ? raw.user_id
        : typeof raw.sub === "string"
          ? raw.sub
          : "";
  const userDetails =
    typeof raw.userDetails === "string"
      ? raw.userDetails
      : typeof raw.user_details === "string"
        ? raw.user_details
        : typeof raw.name === "string"
          ? raw.name
          : typeof raw.preferred_username === "string"
            ? raw.preferred_username
            : "";
  const userRoles = collectRoles(raw);
  if (!userId && !userDetails) {
    return null;
  }
  return {
    identityProvider: identityProvider || "unknown",
    userId: userId || userDetails,
    userDetails: userDetails || userId,
    userRoles,
  };
}

function collectRoles(raw: Record<string, unknown>): string[] {
  const buckets: unknown[] = [];
  if (Array.isArray(raw.userRoles)) buckets.push(...raw.userRoles);
  if (Array.isArray(raw.roles)) buckets.push(...raw.roles);
  if (Array.isArray(raw.claims)) {
    for (const claim of raw.claims) {
      if (!claim || typeof claim !== "object") continue;
      const record = claim as Record<string, unknown>;
      const typ = typeof record.typ === "string" ? record.typ : "";
      const val = typeof record.val === "string" ? record.val : "";
      if (
        val &&
        (typ === "roles" ||
          typ === "role" ||
          typ.endsWith("/roles") ||
          typ === "http://schemas.microsoft.com/ws/2008/06/identity/claims/role")
      ) {
        buckets.push(val);
      }
    }
  }
  return [
    ...new Set(
      buckets.filter((role): role is string => typeof role === "string" && role.length > 0),
    ),
  ];
}

/**
 * Resolve SWA / Easy Auth principal from BYO Function request headers.
 * Bearer / x-ms-auth-token JWTs are ignored: their signature is not verified here.
 * Always applies ALTEROCK_SWA_ROLE_OVERRIDES (BYO custom-role gap).
 */
export function resolveSwaPrincipalFromHeaders(
  headers: HeaderReader,
): SwaClientPrincipal | null {
  const principalHeader =
    headers.get("x-ms-client-principal") ??
    headers.get("X-MS-CLIENT-PRINCIPAL");
  const fromPrincipal = parseSwaClientPrincipalHeader(principalHeader);

  if (fromPrincipal) {
    return applyRoleOverrides(fromPrincipal);
  }

  const userId =
    headers.get("x-ms-client-principal-id") ??
    headers.get("X-MS-CLIENT-PRINCIPAL-ID");
  const userDetails =
    headers.get("x-ms-client-principal-name") ??
    headers.get("X-MS-CLIENT-PRINCIPAL-NAME");
  const identityProvider =
    headers.get("x-ms-client-principal-idp") ??
    headers.get("X-MS-CLIENT-PRINCIPAL-IDP") ??
    "";
  if (!userId && !userDetails) {
    return null;
  }
  return applyRoleOverrides({
    identityProvider,
    userId: userId || userDetails || "",
    userDetails: userDetails || userId || "",
    userRoles: ["authenticated"],
  });
}

/**
 * Optional escape hatch when SWA custom roles do not reach BYO Functions.
 * ALTEROCK_SWA_ROLE_OVERRIDES='{"NPCdotcom":["agent","approver"],"1523…":["agent"]}'
 */
export function applyRoleOverrides(
  principal: SwaClientPrincipal,
): SwaClientPrincipal {
  const raw = (process.env.ALTEROCK_SWA_ROLE_OVERRIDES ?? "").trim();
  if (!raw) {
    return principal;
  }
  try {
    const map = JSON.parse(raw) as Record<string, unknown>;
    const keys = [principal.userDetails, principal.userId].filter(Boolean);
    const extra: string[] = [];
    for (const key of keys) {
      const value = map[key];
      if (Array.isArray(value)) {
        extra.push(
          ...value.filter((role): role is string => typeof role === "string"),
        );
      } else if (typeof value === "string" && value.trim()) {
        extra.push(
          ...value
            .split(",")
            .map((role) => role.trim())
            .filter(Boolean),
        );
      }
    }
    if (!extra.length) {
      return principal;
    }
    return {
      ...principal,
      userRoles: [
        ...new Set([...principal.userRoles, ...extra, "authenticated"]),
      ],
    };
  } catch {
    return principal;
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

/**
 * On Azure, identity headers are forgeable unless Easy Auth is in front.
 * WEBSITE_AUTH_ENABLED is set by the platform; ALTEROCK_PLATFORM_AUTH=enforced is
 * an operator's statement for hosts that do not expose it.
 */
export function isPlatformAuthEnforced(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!env.WEBSITE_SITE_NAME) {
    return true;
  }
  return (
    env.WEBSITE_AUTH_ENABLED?.trim().toLowerCase() === "true" ||
    env.ALTEROCK_PLATFORM_AUTH?.trim().toLowerCase() === "enforced"
  );
}

export function authorizeSwaRequest(input: {
  principalHeader?: string | null | undefined;
  headers?: HeaderReader;
  required: "authenticated" | "agent" | "approver";
  authzMode?: string | null;
}): AuthzDecision {
  const mode = resolveAuthzMode(input.authzMode);
  if (mode === "open" || mode === "off" || mode === "disabled") {
    return { ok: true, principal: null };
  }

  if (!isPlatformAuthEnforced()) {
    return {
      ok: false,
      status: 401,
      message: "App Service authentication is not enabled; identity headers are not trusted",
    };
  }

  const principal = input.headers
    ? resolveSwaPrincipalFromHeaders(input.headers)
    : parseSwaClientPrincipalHeader(input.principalHeader);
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
        message: "approver role required",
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
