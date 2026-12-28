import { createHash } from "node:crypto";
import type { InquirySubject } from "./understand-inquiry.js";

/**
 * When a lesson is used: always, by what the inquiry was read to be about, or
 * when it tells too little to find out why something fails (vague).
 */
export const LESSON_SITUATIONS = [
  "always",
  "product",
  "tool",
  "both",
  "vague",
] as const;

export type LessonSituation = (typeof LESSON_SITUATIONS)[number];

/**
 * How to write a reply, whatever the product is. It is data: people can stop a
 * lesson, and test another set, without a change to the program.
 */
export type AnswerLesson = {
  lessonId: string;
  situation: LessonSituation;
  /** For the people who decide about it. */
  title: string;
  /** What the AI is told. Names no product and no feature of one model. */
  text: string;
};

/**
 * What debugging taught us so far. The rules on the output format, on evidence
 * and on safety are not here: they stay in the prompt and cannot be stopped.
 */
export const ANSWER_LESSONS: readonly AnswerLesson[] = [
  {
    lessonId: "answer-first",
    situation: "always",
    title: "知りたいことから先に答える",
    text: "Answer what the asker needs, from their side: start with the direct answer, then what to do first and where to look. Answer every part of the question. Explain in your own words instead of copying evidence sentences, and explain terms a beginner may not know.",
  },
  {
    lessonId: "no-restating",
    situation: "always",
    title: "質問を言い直さない",
    text: "Never restate, summarize or describe the inquiry. The asker already knows what they wrote.",
  },
  {
    lessonId: "ask-when-vague",
    situation: "always",
    title: "情報が足りないときは聞き返す",
    text: "If the inquiry is too vague to identify the cause, use kind=missing to ask for the specific details needed, such as the exact error text, the steps taken, and the environment. Do not pick one cause. If they only say something is difficult, also give one useful first step.",
  },
  {
    lessonId: "only-helpful-evidence",
    situation: "always",
    title: "関係のある資料だけを使う",
    text: "Use only evidence that helps answer this inquiry. Leave out evidence about other topics.",
  },
  {
    lessonId: "steps-in-order",
    situation: "always",
    title: "手順は順番に書く",
    text: "When they ask how to do something, or whether an operation comes first, give the steps in order with the exact buttons and commands the evidence states.",
  },
  {
    lessonId: "as-a-user",
    situation: "always",
    title: "使う人の立場で書く",
    text: "When they ask what the product does or how to use it, answer for a person using it. Leave out installing it for development, starting its servers, source code and deployment, unless they ask about those.",
  },
  {
    lessonId: "stop-when-answered",
    situation: "always",
    title: "答えたら終わる",
    text: "Stop when the question is answered. Each segment must say something the earlier ones do not: never give the same advice or name the same page to read twice. One to three segments are usually enough. Leave out advice nobody asked for.",
  },
  {
    lessonId: "teach-the-tool",
    situation: "tool",
    title: "製品以外の道具は、最初の手順から教える",
    text: "The question is about a general tool, not the product. Do not explain the product, and do not say that the material does not cover it. Teach the first steps yourself: use evidence as kind=fact, and well-known basics as kind=inference.",
  },
  {
    lessonId: "tool-only-as-needed",
    situation: "both",
    title: "製品と道具の両方なら、必要な分だけ道具を説明する",
    text: "Answer the question itself. Explain the tool only as far as that answer needs, as kind=inference, and do not define it if they did not ask.",
  },
  {
    lessonId: "ask-before-explaining",
    situation: "vague",
    title: "情報が足りない失敗の報告には、先に聞く",
    text: "Begin with a kind=missing segment that asks for the exact error or status shown, what they did or sent, and at which point it went wrong. After it, give at most one first check. Do not explain the normal way to use the feature.",
  },
];

export type LessonStatus = "adopted" | "stopped";

/** One decision about a lesson. The latest one counts; none is ever changed. */
export type LessonDecision = {
  decisionId: string;
  tenantId: string;
  lessonId: string;
  status: LessonStatus;
  actor: string;
  decidedAt: string;
};

/** A comparison in which the replies got better with the lesson. */
export type LessonTest = {
  model: string;
  runs: number;
  questions: number;
  points: { before: number; after: number };
  /** The lessons it was compared with. It says nothing about any other set. */
  base: string;
  testedAt: string;
};

/** A lesson that did not come with the program. Its text never changes. */
export type AddedLesson = AnswerLesson & {
  tenantId: string;
  /** operation: written by the AI from counts. */
  source: "operation" | "person" | "import";
  createdBy: string;
  createdAt: string;
  test?: LessonTest;
};

export type LessonRepository = {
  /** Newest first. */
  listDecisions(tenantId: string): Promise<LessonDecision[]>;
  /** False when someone else decided about the lesson since previousId. */
  addDecision(
    decision: LessonDecision,
    previousId: string | undefined,
  ): Promise<boolean>;
  /** Oldest first. */
  listAdded(tenantId: string): Promise<AddedLesson[]>;
  /** False when the id is taken. */
  addLesson(lesson: AddedLesson): Promise<boolean>;
  saveTest(tenantId: string, lessonId: string, test: LessonTest): Promise<void>;
};

export type LessonState = AnswerLesson & {
  /** candidate: added, and nobody has decided about it. */
  status: LessonStatus | "candidate";
  /** Absent while it is as delivered. */
  decision?: LessonDecision;
  added?: AddedLesson;
};

const lessonOf = ({ lessonId, situation, title, text }: AnswerLesson) => ({
  lessonId,
  situation,
  title,
  text,
});

export async function listLessons(
  repository: LessonRepository,
  tenantId: string,
): Promise<LessonState[]> {
  const [decisions, added] = await Promise.all([
    repository.listDecisions(tenantId),
    repository.listAdded(tenantId),
  ]);
  const decisionOn = (lessonId: string) =>
    decisions.find((item) => item.lessonId === lessonId);
  return [
    ...ANSWER_LESSONS.map((lesson) => {
      const decision = decisionOn(lesson.lessonId);
      return { ...lesson, status: decision?.status ?? "adopted", decision };
    }),
    ...added.map((lesson) => {
      const decision = decisionOn(lesson.lessonId);
      return {
        ...lessonOf(lesson),
        status: decision?.status ?? ("candidate" as const),
        decision,
        added: lesson,
      };
    }),
  ];
}

const adopted = (states: LessonState[]): AnswerLesson[] =>
  states.filter((lesson) => lesson.status === "adopted").map(lessonOf);

export async function listAdoptedLessons(
  repository: LessonRepository,
  tenantId: string,
): Promise<AnswerLesson[]> {
  return adopted(await listLessons(repository, tenantId));
}

/** Added lessons that one reply is written with at most. */
export const MAX_ADDED_PER_REPLY = 5;

/** The same lessons give the same value, in any order. */
export function lessonSetKey(lessons: readonly AnswerLesson[]): string {
  const parts = lessons.map((lesson) =>
    JSON.stringify([lesson.lessonId, lesson.situation, lesson.text]),
  );
  return createHash("sha256").update(parts.sort().join("\n")).digest("hex");
}

/** The two sets to compare: in use now, and the same with the lesson. */
export function trialOf(
  states: LessonState[],
  lessonId: string,
): { A: AnswerLesson[]; B: AnswerLesson[] } | null {
  const lesson = states.find((item) => item.added && item.lessonId === lessonId);
  if (!lesson) return null;
  const A = adopted(states).filter((item) => item.lessonId !== lessonId);
  return { A, B: [...A, lessonOf(lesson)] };
}

export type DecideLessonResult =
  | "decided"
  | "not_found"
  | "conflict"
  /** No test shows that it helps the lessons in use now, with this model. */
  | "untested"
  | "too_many";

export async function decideLesson(input: {
  repository: LessonRepository;
  tenantId: string;
  lessonId: string;
  status: LessonStatus;
  /** The decision the person saw, if there was one. */
  previousId?: string;
  actor: string;
  /** The model that writes the replies now. */
  model?: string;
  now?: string;
}): Promise<{ kind: DecideLessonResult }> {
  const { lessonId, status, repository, tenantId } = input;
  const states = await listLessons(repository, tenantId);
  const lesson = states.find((item) => item.lessonId === lessonId);
  if (!lesson) return { kind: "not_found" };
  if (lesson.added && status === "adopted") {
    const { test } = lesson.added;
    const base = trialOf(states, lessonId)!.A;
    if (!test || test.model !== input.model || test.base !== lessonSetKey(base)) {
      return { kind: "untested" };
    }
    const inUse = states.filter(
      (item) =>
        item.added && item.status === "adopted" && item.lessonId !== lessonId,
    );
    const mostInOneReply = Math.max(
      ...(["product", "tool", "both"] as const)
        .flatMap((subject) => [
          { subject, vague: false },
          { subject, vague: true },
        ])
        .filter((read) => lessonsFor([lesson], read).length > 0)
        .map((read) => lessonsFor(inUse, read).length),
    );
    if (mostInOneReply >= MAX_ADDED_PER_REPLY) return { kind: "too_many" };
  }
  const added = await repository.addDecision(
    {
      decisionId: globalThis.crypto.randomUUID(),
      tenantId,
      lessonId,
      status,
      actor: input.actor,
      decidedAt: input.now ?? new Date().toISOString(),
    },
    input.previousId,
  );
  return { kind: added ? "decided" : "conflict" };
}

/** What the comparison tool found. Written by packages/evaluation. */
export type ComparisonResult = {
  runs: number;
  /** False when only some of the questions were asked. */
  complete: boolean;
  deployment: { A: string; B: string };
  lessons: { A: AnswerLesson[]; B: AnswerLesson[] };
  comparison: {
    verdict: "better" | "no_difference" | "worse" | "invalid";
    target: { questions: number; points: { A: number; B: number } };
  };
};

const MIN_RUNS = 3;

export async function recordLessonTest(input: {
  repository: LessonRepository;
  tenantId: string;
  lessonId: string;
  result: ComparisonResult;
  model?: string;
  now?: string;
}): Promise<{
  kind:
    | "recorded"
    | "not_found"
    /** Other lessons, another model, too few runs or questions. */
    | "other_test"
    | "not_better";
}> {
  const { repository, tenantId, lessonId, result } = input;
  const trial = trialOf(await listLessons(repository, tenantId), lessonId);
  if (!trial) return { kind: "not_found" };
  const base = lessonSetKey(trial.A);
  if (
    !result.complete ||
    result.runs < MIN_RUNS ||
    !input.model ||
    result.deployment.A !== input.model ||
    result.deployment.B !== input.model ||
    lessonSetKey(result.lessons.A) !== base ||
    lessonSetKey(result.lessons.B) !== lessonSetKey(trial.B)
  ) {
    return { kind: "other_test" };
  }
  const { verdict, target } = result.comparison;
  if (verdict !== "better") return { kind: "not_better" };
  await repository.saveTest(tenantId, lessonId, {
    model: input.model,
    runs: result.runs,
    questions: target.questions,
    points: { before: target.points.A, after: target.points.B },
    base,
    testedAt: input.now ?? new Date().toISOString(),
  });
  return { kind: "recorded" };
}

export class InMemoryLessonRepository implements LessonRepository {
  readonly decisions: LessonDecision[] = [];
  readonly added: AddedLesson[] = [];

  async listDecisions(tenantId: string): Promise<LessonDecision[]> {
    return this.decisions
      .filter((decision) => decision.tenantId === tenantId)
      .reverse();
  }

  async addDecision(
    decision: LessonDecision,
    previousId: string | undefined,
  ): Promise<boolean> {
    const latest = (await this.listDecisions(decision.tenantId)).find(
      (item) => item.lessonId === decision.lessonId,
    );
    if (latest?.decisionId !== previousId) return false;
    this.decisions.push(decision);
    return true;
  }

  async listAdded(tenantId: string): Promise<AddedLesson[]> {
    return structuredClone(
      this.added.filter((lesson) => lesson.tenantId === tenantId),
    );
  }

  async addLesson(lesson: AddedLesson): Promise<boolean> {
    if (this.added.some((item) => item.lessonId === lesson.lessonId)) {
      return false;
    }
    this.added.push(structuredClone(lesson));
    return true;
  }

  async saveTest(
    tenantId: string,
    lessonId: string,
    test: LessonTest,
  ): Promise<void> {
    const lesson = this.added.find(
      (item) => item.tenantId === tenantId && item.lessonId === lessonId,
    );
    if (lesson) lesson.test = structuredClone(test);
  }
}

/** The lessons for a reply to an inquiry that was read like this. */
export function lessonsFor<T extends AnswerLesson>(
  lessons: readonly T[],
  read: { subject?: InquirySubject; vague?: boolean },
): T[] {
  return lessons.filter(
    ({ situation }) =>
      situation === "always" ||
      situation === read.subject ||
      (situation === "vague" && read.vague),
  );
}
