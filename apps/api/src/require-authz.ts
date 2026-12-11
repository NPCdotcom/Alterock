import type { HttpRequest, HttpResponseInit } from "@azure/functions";
import {
  authorizeSwaRequest,
  type AuthzDecision,
} from "./swa-principal.js";

export type AuthzRequirement = "authenticated" | "agent" | "approver";

export function requireAuthz(
  request: HttpRequest,
  required: AuthzRequirement,
): { denied: HttpResponseInit; decision?: undefined } | { denied?: undefined; decision: AuthzDecision & { ok: true } } {
  const decision = authorizeSwaRequest({
    principalHeader: request.headers.get("x-ms-client-principal"),
    required,
  });
  if (!decision.ok) {
    return {
      denied: {
        status: decision.status,
        jsonBody: {
          error:
            decision.status === 401 ? "unauthenticated" : "forbidden",
          category:
            decision.status === 401 ? "unauthenticated" : "forbidden",
          message: decision.message,
        },
      },
    };
  }
  return { decision };
}
