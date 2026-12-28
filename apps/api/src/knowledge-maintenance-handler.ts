import {
  ActivateKnowledgeGenerationRequestSchema,
  ActivateKnowledgeGenerationResponseSchema,
  AddTaxonomyLabelRequestSchema,
  AlignKnowledgeGenerationLabelsResponseSchema,
  CreateKnowledgeGenerationSuccessorRequestSchema,
  CreateKnowledgeGenerationSuccessorResponseSchema,
  DeprecateTaxonomyLabelRequestSchema,
  EditTaxonomyResponseSchema,
  GetTaxonomyResponseSchema,
  ListKnowledgeGenerationsResponseSchema,
  MergeTaxonomyLabelsRequestSchema,
  ReindexKnowledgeGenerationRequestSchema,
  ReindexKnowledgeGenerationResponseSchema,
  RollbackKnowledgeGenerationRequestSchema,
  RollbackKnowledgeGenerationResponseSchema,
  type EditTaxonomyResponse,
  type GetTaxonomyResponse,
} from "@alterock/contracts";
import {
  activateKnowledgeGeneration,
  addTaxonomyLabel,
  alignGenerationDocumentLabels,
  createKnowledgeGenerationSuccessor,
  deprecateTaxonomyLabel,
  ensureKnowledgeGeneration,
  ensureTaxonomyCatalog,
  mergeTaxonomyLabels,
  reindexDocumentsIntoGeneration,
  rollbackKnowledgeGeneration,
  type AuditRepository,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRecord,
  type KnowledgeGenerationRepository,
  type TaxonomyCatalogSnapshot,
  type TaxonomyRepository,
} from "@alterock/domain";

export type KnowledgeMaintenanceDeps = {
  taxonomy: TaxonomyRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
  defaultTenantId: string;
  now?: string;
};

type ErrorBody = { error: string; category: string; message: string };

function invalid(message: string): { status: 400; body: ErrorBody } {
  return {
    status: 400,
    body: { error: "invalid_input", category: "invalid_input", message },
  };
}

function toTaxonomyView(catalog: TaxonomyCatalogSnapshot): GetTaxonomyResponse {
  return GetTaxonomyResponseSchema.parse({
    tenantId: catalog.home.tenantId,
    homeId: catalog.home.homeId,
    taxonomyVersionId: catalog.version.taxonomyVersionId,
    version: catalog.version.version,
    labels: catalog.labels.map((label) => ({
      key: label.key,
      displayName: label.displayName,
      status: label.status,
      mergedIntoKey: label.mergedIntoKey,
    })),
  });
}

function toGenerationView(generation: KnowledgeGenerationRecord) {
  return {
    generationId: generation.generationId,
    tenantId: generation.tenantId,
    homeId: generation.homeId,
    kind: generation.kind,
    version: generation.version,
    state: generation.state,
  };
}

function homeFrom(input: {
  tenantId?: string;
  homeId?: string;
  defaultTenantId: string;
}) {
  return {
    tenantId: input.tenantId?.trim() || input.defaultTenantId,
    homeId: input.homeId?.trim() || "_company",
  };
}

export async function handleGetTaxonomy(
  query: { tenantId?: string; homeId?: string },
  deps: KnowledgeMaintenanceDeps,
): Promise<{ status: 200; body: GetTaxonomyResponse }> {
  const home = homeFrom({ ...query, defaultTenantId: deps.defaultTenantId });
  const ensured = await ensureTaxonomyCatalog({
    home,
    repository: deps.taxonomy,
    now: deps.now,
  });
  return { status: 200, body: toTaxonomyView(ensured.catalog) };
}

export async function handleAddTaxonomyLabel(
  rawBody: unknown,
  actor: string,
  deps: KnowledgeMaintenanceDeps & { audits: AuditRepository },
): Promise<
  | { status: 200; body: EditTaxonomyResponse }
  | { status: 400; body: ErrorBody }
> {
  const parsed = AddTaxonomyLabelRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalid("labelKey and displayName are required");
  }
  const { labelKey, displayName, aliases } = parsed.data;
  const result = await addTaxonomyLabel({
    home: homeFrom({ ...parsed.data, defaultTenantId: deps.defaultTenantId }),
    labelKey,
    displayName,
    aliases,
    actor,
    repository: deps.taxonomy,
    audits: deps.audits,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: EditTaxonomyResponseSchema.parse({
      status: result.kind,
      taxonomy: toTaxonomyView(result.catalog),
    }),
  };
}

export async function handleDeprecateTaxonomyLabel(
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | { status: 200; body: EditTaxonomyResponse }
  | { status: 400; body: ErrorBody }
> {
  const parsed = DeprecateTaxonomyLabelRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalid("labelKey is required");
  }
  const home = homeFrom({
    ...parsed.data,
    defaultTenantId: deps.defaultTenantId,
  });
  const result = await deprecateTaxonomyLabel({
    home,
    labelKey: parsed.data.labelKey,
    repository: deps.taxonomy,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: EditTaxonomyResponseSchema.parse({
      status: result.kind,
      taxonomy: toTaxonomyView(result.catalog),
    }),
  };
}

export async function handleMergeTaxonomyLabels(
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | { status: 200; body: EditTaxonomyResponse }
  | { status: 400; body: ErrorBody }
> {
  const parsed = MergeTaxonomyLabelsRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return invalid("fromKey and intoKey are required");
  }
  const home = homeFrom({
    ...parsed.data,
    defaultTenantId: deps.defaultTenantId,
  });
  const result = await mergeTaxonomyLabels({
    home,
    fromKey: parsed.data.fromKey,
    intoKey: parsed.data.intoKey,
    repository: deps.taxonomy,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: EditTaxonomyResponseSchema.parse({
      status: result.kind,
      taxonomy: toTaxonomyView(result.catalog),
    }),
  };
}

export async function handleListKnowledgeGenerations(
  query: { tenantId?: string; homeId?: string },
  deps: KnowledgeMaintenanceDeps,
): Promise<{
  status: 200;
  body: ReturnType<typeof ListKnowledgeGenerationsResponseSchema.parse>;
}> {
  const home = homeFrom({ ...query, defaultTenantId: deps.defaultTenantId });
  await ensureKnowledgeGeneration({
    home,
    repository: deps.generations,
    now: deps.now,
  });
  const generations = await deps.generations.listGenerations(home, "label_index");
  return {
    status: 200,
    body: ListKnowledgeGenerationsResponseSchema.parse({
      tenantId: home.tenantId,
      homeId: home.homeId,
      generations: generations.map(toGenerationView),
    }),
  };
}

export async function handleCreateKnowledgeGenerationSuccessor(
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | {
      status: 200;
      body: ReturnType<
        typeof CreateKnowledgeGenerationSuccessorResponseSchema.parse
      >;
    }
  | { status: 400; body: ErrorBody }
> {
  const parsed = CreateKnowledgeGenerationSuccessorRequestSchema.safeParse(
    rawBody ?? {},
  );
  if (!parsed.success) {
    return invalid("homeId must be a non-empty string when provided");
  }
  const home = homeFrom({
    ...parsed.data,
    defaultTenantId: deps.defaultTenantId,
  });
  const result = await createKnowledgeGenerationSuccessor({
    home,
    repository: deps.generations,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: CreateKnowledgeGenerationSuccessorResponseSchema.parse({
      status: result.kind,
      generation: toGenerationView(result.generation),
    }),
  };
}

export async function handleReindexKnowledgeGeneration(
  generationId: string,
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | {
      status: 200;
      body: ReturnType<typeof ReindexKnowledgeGenerationResponseSchema.parse>;
    }
  | { status: 400 | 404; body: ErrorBody }
> {
  if (!generationId) {
    return invalid("generationId is required");
  }
  const parsed = ReindexKnowledgeGenerationRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return invalid("sourceGenerationId must be a non-empty string when provided");
  }
  const target = await deps.generations.getGeneration(generationId);
  if (!target) {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `generation not found: ${generationId}`,
      },
    };
  }
  const sourceGenerationId =
    parsed.data.sourceGenerationId ??
    (
      await deps.generations.getActiveGeneration(
        { tenantId: target.tenantId, homeId: target.homeId },
        target.kind,
      )
    )?.generationId;
  if (!sourceGenerationId) {
    return invalid("no active generation to reindex from");
  }
  const result = await reindexDocumentsIntoGeneration({
    sourceGenerationId,
    targetGenerationId: generationId,
    documentRepository: deps.documents,
    generationRepository: deps.generations,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: ReindexKnowledgeGenerationResponseSchema.parse({
      status: "reindexed",
      sourceGenerationId: result.sourceGenerationId,
      targetGenerationId: result.targetGenerationId,
      copied: result.copied,
      updated: result.updated,
    }),
  };
}

export async function handleAlignKnowledgeGenerationLabels(
  generationId: string,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | {
      status: 200;
      body: ReturnType<typeof AlignKnowledgeGenerationLabelsResponseSchema.parse>;
    }
  | { status: 400; body: ErrorBody }
> {
  if (!generationId) {
    return invalid("generationId is required");
  }
  const result = await alignGenerationDocumentLabels({
    generationId,
    documentRepository: deps.documents,
    generationRepository: deps.generations,
    taxonomyRepository: deps.taxonomy,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: AlignKnowledgeGenerationLabelsResponseSchema.parse({
      status: "aligned",
      generationId: result.generationId,
      updated: result.updated,
      unchanged: result.unchanged,
      skipped: result.skipped,
      skippedDocuments: result.skippedDocuments,
    }),
  };
}

export async function handleActivateKnowledgeGeneration(
  generationId: string,
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | {
      status: 200;
      body: ReturnType<typeof ActivateKnowledgeGenerationResponseSchema.parse>;
    }
  | { status: 400 | 404; body: ErrorBody }
  | {
      status: 409;
      body: ErrorBody & { missingTitles: string[]; unlabeledTitles: string[] };
    }
> {
  if (!generationId) {
    return invalid("generationId is required");
  }
  const parsed = ActivateKnowledgeGenerationRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return invalid("force must be a boolean when provided");
  }
  const result = await activateKnowledgeGeneration({
    generationId,
    repository: deps.generations,
    documentRepository: deps.documents,
    taxonomyRepository: deps.taxonomy,
    force: parsed.data.force,
    now: deps.now,
  });
  if (result.kind === "incomplete") {
    return {
      status: 409,
      body: {
        error: "generation_incomplete",
        category: "conflict",
        message:
          "activation would hide documents from search; reindex or relabel them, or send force=true",
        missingTitles: result.missingTitles,
        unlabeledTitles: result.unlabeledTitles,
      },
    };
  }
  if (result.kind === "not_found") {
    return {
      status: 404,
      body: {
        error: "not_found",
        category: "not_found",
        message: `generation not found: ${generationId}`,
      },
    };
  }
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: ActivateKnowledgeGenerationResponseSchema.parse({
      status: result.kind,
      generation: toGenerationView(result.generation),
    }),
  };
}

export async function handleRollbackKnowledgeGeneration(
  rawBody: unknown,
  deps: KnowledgeMaintenanceDeps,
): Promise<
  | {
      status: 200;
      body: ReturnType<typeof RollbackKnowledgeGenerationResponseSchema.parse>;
    }
  | { status: 400; body: ErrorBody }
> {
  const parsed = RollbackKnowledgeGenerationRequestSchema.safeParse(rawBody ?? {});
  if (!parsed.success) {
    return invalid("homeId must be a non-empty string when provided");
  }
  const home = homeFrom({
    ...parsed.data,
    defaultTenantId: deps.defaultTenantId,
  });
  const result = await rollbackKnowledgeGeneration({
    home,
    generationId: parsed.data.generationId,
    repository: deps.generations,
    now: deps.now,
  });
  if (result.kind === "rejected") {
    return invalid(result.reason);
  }
  return {
    status: 200,
    body: RollbackKnowledgeGenerationResponseSchema.parse({
      status: "rolled_back",
      generation: toGenerationView(result.generation),
    }),
  };
}
