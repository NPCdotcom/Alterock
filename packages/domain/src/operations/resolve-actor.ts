/** Default C2 service operator for tenant ops commands. */
export const DEFAULT_SERVICE_OPERATOR_ACTOR = "service:alterock-operator";

/**
 * C2 by default; C1 when an explicit human/service override is provided.
 */
export function resolveActor(input?: {
  explicitActor?: string | null;
  defaultServiceActor?: string;
}): string {
  const explicit = input?.explicitActor?.trim();
  if (explicit) {
    return explicit;
  }
  const fallback = input?.defaultServiceActor?.trim();
  return fallback || DEFAULT_SERVICE_OPERATOR_ACTOR;
}
