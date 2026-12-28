import {
  AddedLessonsResponseSchema,
  AddLessonRequestSchema,
  DecideLessonRequestSchema,
  LessonFileSchema,
  LessonsResponseSchema,
  LessonTestRequestSchema,
  LessonTrialResponseSchema,
  OperationSummaryResponseSchema,
  ProductToolsResponseSchema,
  type AddedLessonsResponse,
  type LessonsResponse,
  type OperationSummaryResponse,
  type ProductToolsResponse,
} from "@alterock/contracts";
import {
  addCandidate,
  decideLesson,
  exportLessons,
  failureReason,
  findProductTools,
  lessonSetKey,
  listAdoptedLessons,
  listLessons,
  listRegisteredDocuments,
  OFFICIAL_TOOLS,
  productDataOf,
  proposeLessons,
  recordLessonTest,
  summarizeOperation,
  trialOf,
  type AnswerDraftRepository,
  type AzureOpenAIConfig,
  type IntakeWorkerRepository,
  type KnowledgeDocumentRepository,
  type KnowledgeGenerationRepository,
  type LessonRepository,
  type LessonText,
  type ProductDataFinding,
  type ProductSourceReader,
  type SourceOf,
  type TenantProductCatalogRepository,
} from "@alterock/domain";

export type LessonDeps = {
  lessons: LessonRepository;
  defaultTenantId: string;
  /** The model that writes the replies now. */
  model?: string;
};

/** Everything a lesson is counted from and checked against. */
export type OperationDeps = LessonDeps & {
  catalog: Pick<TenantProductCatalogRepository, "getCatalog">;
  inquiries: Pick<IntakeWorkerRepository, "listInquiries">;
  drafts: AnswerDraftRepository;
  documents: KnowledgeDocumentRepository;
  generations: KnowledgeGenerationRepository;
};

const failure = <S extends 400 | 404 | 409 | 422 | 502 | 503>(
  status: S,
  error: string,
  message: string,
) => ({ status, body: { error, category: error, message } });

async function lessonsView(deps: LessonDeps): Promise<LessonsResponse> {
  const lessons = await listLessons(deps.lessons, deps.defaultTenantId);
  return LessonsResponseSchema.parse({
    lessons: lessons.map(({ decision, added, ...lesson }) => ({
      ...lesson,
      decision: decision && {
        decisionId: decision.decisionId,
        actor: decision.actor,
        decidedAt: decision.decidedAt,
      },
      added: added && {
        source: added.source,
        createdBy: added.createdBy,
        createdAt: added.createdAt,
        test: added.test && {
          ...added.test,
          current:
            added.test.model === deps.model &&
            added.test.base ===
              lessonSetKey(trialOf(lessons, lesson.lessonId)!.A),
        },
      },
    })),
  });
}

export async function handleListLessons(
  deps: LessonDeps,
): Promise<{ status: 200; body: LessonsResponse }> {
  return { status: 200, body: await lessonsView(deps) };
}

export async function handleDecideLesson(
  lessonId: string,
  rawBody: unknown,
  actor: string,
  deps: LessonDeps,
) {
  const parsed = DecideLessonRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "status is required");
  }
  const { kind } = await decideLesson({
    repository: deps.lessons,
    tenantId: deps.defaultTenantId,
    lessonId,
    status: parsed.data.status,
    previousId: parsed.data.previousDecisionId,
    actor,
    model: deps.model,
  });
  switch (kind) {
    case "not_found":
      return failure(404, "not_found", "lesson not found");
    case "conflict":
      return failure(409, "conflict", "the lesson changed after it was shown");
    case "untested":
      return failure(422, "untested", "no test covers the lessons in use now");
    case "too_many":
      return failure(422, "too_many", "too many added lessons are in use");
    case "decided":
      return handleListLessons(deps);
  }
}

async function readOperation(deps: OperationDeps) {
  const catalog = await deps.catalog.getCatalog();
  const tenants = catalog?.tenants ?? [];
  const products = catalog?.products ?? [];
  const homes = [
    ...tenants.map(({ tenantId }) => ({ tenantId, homeId: "_company" })),
    ...products.map(({ tenantId, productId }) => ({
      tenantId,
      homeId: productId,
    })),
  ];
  const [inquiries, history, comments, documents] = await Promise.all([
    Promise.all(
      tenants.map(({ tenantId }) => deps.inquiries.listInquiries({ tenantId })),
    ).then((lists) => lists.flat()),
    deps.drafts.listAllHistory(),
    deps.drafts.listAllReviewComments(),
    Promise.all(
      homes.map(async (home) => {
        const generation = await deps.generations.getActiveGeneration(
          home,
          "label_index",
        );
        return generation
          ? deps.documents.listVisibleDocuments({
              ...home,
              generationId: generation.generationId,
            })
          : [];
      }),
    ).then((lists) => lists.flat()),
  ]);
  return { products, inquiries, history, comments, documents };
}

type Operation = Awaited<ReturnType<typeof readOperation>>;

const summaryOf = (operation: Operation) =>
  summarizeOperation({
    ...operation,
    products: operation.products.filter(({ status }) => status === "active"),
  });

async function productDataFrom(operation: Operation, deps: OperationDeps) {
  // Replies from before the history was kept are only here.
  const latest = await deps.drafts.listReviewSummaries(
    operation.inquiries.map(({ inquiryId }) => inquiryId),
  );
  return productDataOf({
    ...operation,
    drafts: [...latest.values()].flatMap(({ draft }) => draft ?? []),
  });
}

export async function handleOperationSummary(
  deps: OperationDeps,
): Promise<{ status: 200; body: OperationSummaryResponse }> {
  return {
    status: 200,
    body: OperationSummaryResponseSchema.parse(
      summaryOf(await readOperation(deps)),
    ),
  };
}

async function addAll(
  lessons: Array<LessonText & { lessonId?: string }>,
  source: "operation" | "import",
  actor: string,
  operation: Operation,
  deps: OperationDeps,
): Promise<{ status: 200; body: AddedLessonsResponse }> {
  const productData = await productDataFrom(operation, deps);
  const counts = { added: 0, known: 0 };
  const refused: AddedLessonsResponse["refused"] = [];
  for (const lesson of lessons) {
    const result = await addCandidate({
      repository: deps.lessons,
      tenantId: deps.defaultTenantId,
      lesson,
      source,
      actor,
      productData,
    });
    if (result.kind === "product_data") {
      refused.push({ title: lesson.title, findings: result.findings });
    } else {
      counts[result.kind] += 1;
    }
  }
  return {
    status: 200,
    body: AddedLessonsResponseSchema.parse({
      ...(await lessonsView(deps)),
      ...counts,
      refused,
    }),
  };
}

/** Asks the AI for lessons. It is given the counts and nothing else. */
export async function handleProposeLessons(
  actor: string,
  deps: OperationDeps & { ai: AzureOpenAIConfig | null },
) {
  if (!deps.ai) return failure(503, "ai_unavailable", "the AI is not set up");
  const operation = await readOperation(deps);
  const { patterns } = summaryOf(operation);
  if (patterns.length === 0) {
    return failure(422, "no_patterns", "no problem is shared by products yet");
  }
  let proposed: LessonText[];
  try {
    proposed = await proposeLessons(deps.ai, {
      patterns,
      lessons: await listAdoptedLessons(deps.lessons, deps.defaultTenantId),
    });
  } catch (error) {
    console.warn("proposing lessons failed", { reason: failureReason(error) });
    return failure(502, "ai_failed", "the AI gave no usable answer");
  }
  return addAll(proposed, "operation", actor, operation, deps);
}

export async function handleAddLesson(
  rawBody: unknown,
  actor: string,
  deps: OperationDeps,
) {
  const parsed = AddLessonRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "situation, title and text are required");
  }
  const result = await addCandidate({
    repository: deps.lessons,
    tenantId: deps.defaultTenantId,
    lesson: parsed.data,
    source: "person",
    actor,
    productData: await productDataFrom(await readOperation(deps), deps),
  });
  if (result.kind === "known") {
    return failure(409, "known", "a lesson with this text exists");
  }
  if (result.kind === "product_data") return productDataFailure(result.findings);
  return handleListLessons(deps);
}

const productDataFailure = (findings: ProductDataFinding[]) => ({
  status: 422 as const,
  body: {
    error: "product_data",
    category: "product_data",
    message: `product data: ${findings.map(({ found }) => found).join(", ")}`,
  },
});

export async function handleLessonTrial(lessonId: string, deps: LessonDeps) {
  const trial = trialOf(
    await listLessons(deps.lessons, deps.defaultTenantId),
    lessonId,
  );
  return trial
    ? { status: 200 as const, body: LessonTrialResponseSchema.parse(trial) }
    : failure(404, "not_found", "lesson not found");
}

export async function handleRecordLessonTest(
  lessonId: string,
  rawBody: unknown,
  deps: LessonDeps,
) {
  const parsed = LessonTestRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "this is not a result of the test tool");
  }
  const { kind } = await recordLessonTest({
    repository: deps.lessons,
    tenantId: deps.defaultTenantId,
    lessonId,
    result: parsed.data,
    model: deps.model,
  });
  if (kind === "not_found") return failure(404, "not_found", "lesson not found");
  if (kind === "other_test") {
    return failure(422, "other_test", "the test is not about the lessons in use now");
  }
  if (kind === "not_better") {
    return failure(422, "not_better", "the replies did not get better");
  }
  return handleListLessons(deps);
}

export async function handleExportLessons(deps: OperationDeps) {
  const result = await exportLessons({
    repository: deps.lessons,
    tenantId: deps.defaultTenantId,
    productData: await productDataFrom(await readOperation(deps), deps),
  });
  return result.kind === "exported"
    ? { status: 200 as const, body: LessonFileSchema.parse(result.file) }
    : productDataFailure(result.findings);
}

export async function handleImportLessons(
  rawBody: unknown,
  actor: string,
  deps: OperationDeps,
) {
  const parsed = LessonFileSchema.safeParse(rawBody);
  if (!parsed.success) {
    return failure(400, "invalid_input", "this is not a lesson file");
  }
  // The test was made elsewhere, so it does not count here.
  const lessons = parsed.data.lessons.map(({ test: _test, ...lesson }) => lesson);
  return addAll(lessons, "import", actor, await readOperation(deps), deps);
}

const withoutQuery = (url: string) => url.split("?")[0];

/** Tools with official pages, and which of them the product uses. */
export async function handleListProductTools(
  query: { tenantId?: string; homeId?: string },
  deps: {
    documents: KnowledgeDocumentRepository;
    generations: KnowledgeGenerationRepository;
    defaultTenantId: string;
    sourceOf: SourceOf;
    files: ProductSourceReader;
  },
): Promise<{ status: 200; body: ProductToolsResponse }> {
  const tenantId = query.tenantId?.trim() || deps.defaultTenantId;
  const homeId = query.homeId?.trim() || "_company";
  const [tools, ...registered] = await Promise.all([
    deps
      .sourceOf({ tenantId, homeId })
      .then((source) => findProductTools(source, deps.files)),
    ...[...new Set([homeId, "_company"])].map((id) =>
      listRegisteredDocuments({ home: { tenantId, homeId: id }, ...deps }),
    ),
  ]);
  const urls = new Set(
    registered
      .flat()
      .filter((document) => document.source.type === "web")
      .map((document) => withoutQuery(document.source.url ?? "")),
  );
  return {
    status: 200,
    body: ProductToolsResponseSchema.parse({
      search: tools.kind,
      tools: OFFICIAL_TOOLS.map(({ toolId, name, pages }) => ({
        toolId,
        name,
        foundIn: tools.kind === "read" ? tools.foundIn.get(toolId) : undefined,
        pages: pages.map((page) => ({
          ...page,
          registered: urls.has(withoutQuery(page.url)),
        })),
      })),
    }),
  };
}
