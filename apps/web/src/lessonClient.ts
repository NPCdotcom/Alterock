import {
  homeQuery,
  post,
  request,
  type LabelHome,
} from './labelMaintenanceClient.ts'

export type Lesson = {
  lessonId: string
  situation: 'always' | 'product' | 'tool' | 'both' | 'vague'
  title: string
  text: string
  status: 'adopted' | 'stopped' | 'candidate'
  /** Absent while it is as delivered. */
  decision?: { decisionId: string; actor: string; decidedAt: string }
  /** Absent on lessons that came with the program. */
  added?: {
    source: 'operation' | 'person' | 'import'
    createdBy: string
    createdAt: string
    test?: {
      model: string
      runs: number
      questions: number
      points: { before: number; after: number }
      /** False once the other lessons or the model changed. */
      current: boolean
    }
  }
}

export type LessonDraft = Pick<Lesson, 'situation' | 'title' | 'text'>

type Lessons = { lessons: Lesson[] }

export type AddedLessons = Lessons & {
  added: number
  known: number
  refused: Array<{ title: string; findings: Array<{ found: string }> }>
}

/** Codes and counts, never text of a product. */
export type LessonOperation = {
  patterns: Array<{
    subject: 'product' | 'tool' | 'both'
    vague: boolean
    saidMissing: boolean
    hadEvidence: boolean
    problem:
      | 'unsupported'
      | 'off_question'
      | 'amount'
      | 'should_ask'
      | 'wording'
      | 'rewritten'
    inquiries: number
  }>
  lessons: Array<{ lessonId: string; approved: number; rejected: number }>
}

export const fetchLessons = (fetchImpl?: typeof fetch) =>
  request<{ lessons: Lesson[] }>('/api/answer-lessons', undefined, fetchImpl)

/** Sends the decision on screen, so two people do not undo each other. */
export const decideLesson = (
  { lessonId, decision }: Lesson,
  status: 'adopted' | 'stopped',
  fetchImpl?: typeof fetch,
) =>
  post<{ lessons: Lesson[] }>(
    `/api/answer-lessons/${encodeURIComponent(lessonId)}/decisions`,
    { status, previousDecisionId: decision?.decisionId },
    fetchImpl,
  )

export const fetchLessonOperation = (fetchImpl?: typeof fetch) =>
  request<LessonOperation>('/api/answer-lesson-operation', undefined, fetchImpl)

export const proposeLessons = (fetchImpl?: typeof fetch) =>
  post<AddedLessons>('/api/answer-lesson-proposals', {}, fetchImpl)

export const addLesson = (lesson: LessonDraft, fetchImpl?: typeof fetch) =>
  post<Lessons>('/api/answer-lessons', lesson, fetchImpl)

export const fetchLessonTrial = (lessonId: string, fetchImpl?: typeof fetch) =>
  request<object>(
    `/api/answer-lessons/${encodeURIComponent(lessonId)}/trial`,
    undefined,
    fetchImpl,
  )

/** Sends only what is checked: the replies in the file stay here. */
export const recordLessonTest = (
  lessonId: string,
  file: unknown,
  fetchImpl?: typeof fetch,
) => {
  const { runs, complete, deployment, lessons, comparison } = (file ??
    {}) as Record<string, unknown>
  return post<Lessons>(
    `/api/answer-lessons/${encodeURIComponent(lessonId)}/tests`,
    { runs, complete, deployment, lessons, comparison },
    fetchImpl,
  )
}

export const fetchLessonFile = (fetchImpl?: typeof fetch) =>
  request<{ lessons: unknown[] }>(
    '/api/answer-lesson-file',
    undefined,
    fetchImpl,
  )

export const importLessons = (file: unknown, fetchImpl?: typeof fetch) =>
  post<AddedLessons>('/api/answer-lesson-file', file, fetchImpl)

export type ProductTool = {
  toolId: string
  name: string
  /** The file that shows the product uses it. */
  foundIn?: string
  pages: Array<{ title: string; url: string; registered: boolean }>
}

export type ProductTools = {
  search: 'read' | 'not_allowed' | 'unreadable'
  tools: ProductTool[]
}

export const fetchProductTools = (home: LabelHome, fetchImpl?: typeof fetch) =>
  request<ProductTools>(
    `/api/knowledge/tools?${homeQuery(home)}`,
    undefined,
    fetchImpl,
  )
