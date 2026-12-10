import type {
  IntakeRuntimeConfig,
  ResolvedRouting,
  ValidatedSourceEvent,
} from "./types.js";

export type ResolveSourceRoutingResult =
  | { ok: true; routing: ResolvedRouting }
  | { ok: false; httpStatus: 403 | 409; category: "unauthorized_source" | "ambiguous_routing"; message: string };

export function resolveSourceRouting(input: {
  event: ValidatedSourceEvent;
  config: IntakeRuntimeConfig;
}): ResolveSourceRoutingResult {
  const matches = input.config.allowlist.filter(
    (entry) =>
      entry.spaceKey === input.event.spaceKey && entry.projectKey === input.event.projectKey,
  );

  if (matches.length === 0) {
    return {
      ok: false,
      httpStatus: 403,
      category: "unauthorized_source",
      message: "source project is not allowlisted",
    };
  }

  if (matches.length > 1 || matches.some((entry) => entry.ambiguous)) {
    return {
      ok: false,
      httpStatus: 409,
      category: "ambiguous_routing",
      message: "source routing is ambiguous",
    };
  }

  const entry = matches[0]!;
  const githubTarget = entry.githubTarget ?? input.config.companyGithubDefault;

  return {
    ok: true,
    routing: {
      productIds: [...(entry.productIds ?? [])],
      githubTarget,
      routingKey: `${input.event.tenantId}:${entry.spaceKey}:${entry.projectKey}`,
    },
  };
}
