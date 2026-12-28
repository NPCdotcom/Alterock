import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from './AuthContext.tsx'
import { Field } from './Field.tsx'
import { t, type MessageKey } from './i18n.ts'
import type { ClientResult } from './labelMaintenanceClient.ts'
import {
  addLesson,
  decideLesson,
  fetchLessonFile,
  fetchLessonOperation,
  fetchLessons,
  fetchLessonTrial,
  importLessons,
  proposeLessons,
  recordLessonTest,
  type AddedLessons,
  type Lesson,
  type LessonDraft,
  type LessonOperation,
} from './lessonClient.ts'
import { useLocale } from './LocaleContext.tsx'

const SITUATIONS = {
  always: 'lessonAlways',
  product: 'lessonProduct',
  tool: 'lessonTool',
  both: 'lessonBoth',
  vague: 'lessonVague',
} as const

const STATUSES = {
  adopted: 'lessonInUse',
  stopped: 'lessonNotInUse',
  candidate: 'lessonCandidate',
} as const

const SOURCES = {
  operation: 'lessonFromOperation',
  person: 'lessonFromPerson',
  import: 'lessonFromImport',
} as const

const PROBLEMS = {
  unsupported: 'reasonUnsupported',
  off_question: 'reasonOffQuestion',
  amount: 'reasonAmount',
  should_ask: 'reasonShouldAsk',
  wording: 'reasonWording',
  rewritten: 'lessonRewritten',
} as const

const REFUSALS = new Map<string, MessageKey>([
  ['no test covers the lessons in use now', 'lessonUntested'],
  ['too many added lessons are in use', 'lessonTooMany'],
  ['the test is not about the lessons in use now', 'lessonOtherTest'],
  ['the replies did not get better', 'lessonNotBetter'],
  ['this is not a result of the test tool', 'lessonNotAResult'],
  ['this is not a lesson file', 'lessonNotAFile'],
  ['a lesson with this text exists', 'lessonKnown'],
  ['no problem is shared by products yet', 'lessonNoPatterns'],
  ['the AI gave no usable answer', 'lessonAiFailed'],
  ['the AI is not set up', 'lessonAiFailed'],
])

const PRODUCT_DATA = 'product data: '

const EMPTY: LessonDraft = { situation: 'always', title: '', text: '' }

function download(name: string, content: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

/** Null when the file is not JSON; the server then says what is wrong. */
const readJson = async (file: File): Promise<unknown> => {
  try {
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}

/** How answers are written, for every product. Stopping needs no release. */
export function LessonPanel() {
  const locale = useLocale()
  const { loading, canApproveReflect } = useAuth()
  const [lessons, setLessons] = useState<Lesson[]>()
  const [operation, setOperation] = useState<LessonOperation>()
  const [draft, setDraft] = useState(EMPTY)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (loading) return
    let current = true
    void fetchLessons().then((result) => {
      if (!current) return
      if (result.ok) setLessons(result.body.lessons)
      else setMessage(result.message)
    })
    if (canApproveReflect) {
      void fetchLessonOperation().then((result) => {
        if (current && result.ok) setOperation(result.body)
      })
    }
    return () => {
      current = false
    }
  }, [loading, canApproveReflect])

  function refusal(text: string): string {
    if (text.startsWith(PRODUCT_DATA)) {
      return t(locale, 'lessonProductData', {
        found: text.slice(PRODUCT_DATA.length),
      })
    }
    const key = REFUSALS.get(text)
    return key ? t(locale, key) : text
  }

  /** Runs one request; done gives the words for its success. */
  async function run<T>(
    ask: () => Promise<ClientResult<T>>,
    done: (body: T) => string,
  ): Promise<boolean> {
    setBusy(true)
    setMessage(null)
    const result = await ask()
    if (result.ok) {
      const { lessons: latest } = result.body as { lessons?: Lesson[] }
      // The file to hand on has lessons too, without a status.
      if (latest?.length && latest.every((lesson) => lesson.status)) {
        setLessons(latest)
      }
      setMessage(done(result.body))
    } else {
      if (result.status === 409) {
        const latest = await fetchLessons()
        if (latest.ok) setLessons(latest.body.lessons)
      }
      setMessage(
        result.message === 'the lesson changed after it was shown'
          ? t(locale, 'docsStale')
          : refusal(result.message),
      )
    }
    setBusy(false)
    return result.ok
  }

  function onDecide(lesson: Lesson, status: 'adopted' | 'stopped') {
    const ask =
      status === 'stopped'
        ? lesson.status === 'adopted'
          ? 'lessonStopAsk'
          : null
        : lesson.added
          ? 'lessonAdoptAsk'
          : null
    if (ask && !window.confirm(t(locale, ask, { title: lesson.title }))) return
    void run(
      () => decideLesson(lesson, status),
      () =>
        t(
          locale,
          status === 'stopped'
            ? 'lessonStopped'
            : lesson.added
              ? 'lessonAdopted'
              : 'lessonResumed',
          { title: lesson.title },
        ),
    )
  }

  const addedMessage = ({ added, known, refused }: AddedLessons) =>
    [
      t(locale, 'lessonAddedCount', { added, known }),
      ...refused.map(({ title, findings }) =>
        t(locale, 'lessonRefused', {
          title,
          found: findings.map(({ found }) => found).join(', '),
        }),
      ),
    ].join('\n')

  async function onFile(
    event: ChangeEvent<HTMLInputElement>,
    send: (content: unknown) => Promise<unknown>,
  ) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    await send(await readJson(file))
    // So that the same file can be chosen again.
    input.value = ''
  }

  async function onAdd(event: FormEvent) {
    event.preventDefault()
    const added = await run(
      () => addLesson(draft),
      () => t(locale, 'lessonAdded'),
    )
    if (added) setDraft(EMPTY)
  }

  const outcomeOf = (lessonId: string) =>
    operation?.lessons.find((item) => item.lessonId === lessonId)

  function actionsFor(lesson: Lesson) {
    const { added, lessonId } = lesson
    return (
      <>
        <div className="panel__actions">
          {lesson.status !== 'adopted' && (!added || added.test?.current) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(lesson, 'adopted')}
            >
              {t(locale, added ? 'lessonAdopt' : 'lessonResume')}
            </button>
          ) : null}
          {lesson.status !== 'stopped' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(lesson, 'stopped')}
            >
              {t(
                locale,
                lesson.status === 'candidate' ? 'lessonDecline' : 'lessonStop',
              )}
            </button>
          ) : null}
          {added && lesson.status !== 'adopted' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(
                  () => fetchLessonTrial(lessonId),
                  (trial) => {
                    download('trial.json', trial)
                    return t(locale, 'lessonTrialSaved')
                  },
                )
              }
            >
              {t(locale, 'lessonTrial')}
            </button>
          ) : null}
        </div>
        {added && lesson.status !== 'adopted' ? (
          <Field label={t(locale, 'lessonResult')}>
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(event) =>
                void onFile(event, (content) =>
                  run(
                    () => recordLessonTest(lessonId, content),
                    () => t(locale, 'lessonResultSaved'),
                  ),
                )
              }
            />
          </Field>
        ) : null}
      </>
    )
  }

  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'lessonTitle')}</h2>
      <p className="panel__lead">{t(locale, 'lessonLead')}</p>
      <div role="status">
        {message ? (
          <p className="panel__message published-body">{message}</p>
        ) : null}
      </div>
      <ul className="list-plain">
        {lessons?.map((lesson) => {
          const { added, decision } = lesson
          const outcome = outcomeOf(lesson.lessonId)
          return (
            <li key={lesson.lessonId} className="list-row">
              <details>
                <summary className="list-row__title">{lesson.title}</summary>
                <p className="published-body">{lesson.text}</p>
                {canApproveReflect ? actionsFor(lesson) : null}
              </details>
              <p className="list-row__meta">
                {[
                  t(locale, STATUSES[lesson.status]),
                  t(locale, SITUATIONS[lesson.situation]),
                  added && t(locale, SOURCES[added.source]),
                  added &&
                    (added.test
                      ? t(
                          locale,
                          added.test.current ? 'lessonTested' : 'lessonTestOld',
                          {
                            before: Math.round(added.test.points.before),
                            after: Math.round(added.test.points.after),
                            model: added.test.model,
                          },
                        )
                      : t(locale, 'lessonNoTest')),
                  outcome &&
                    t(locale, 'lessonOutcome', {
                      approved: outcome.approved,
                      rejected: outcome.rejected,
                    }),
                  decision &&
                    `${decision.actor} ${new Date(decision.decidedAt).toLocaleString(locale)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </li>
          )
        })}
      </ul>
      {canApproveReflect ? (
        <>
          <h3>{t(locale, 'lessonOperationTitle')}</h3>
          <p>{t(locale, 'lessonOperationLead')}</p>
          {operation?.patterns.length ? (
            <ul>
              {operation.patterns.map(({ inquiries, ...pattern }) => (
                <li key={JSON.stringify(pattern)}>
                  {t(locale, 'lessonPattern', {
                    problem: t(locale, PROBLEMS[pattern.problem]),
                    subject: [
                      t(locale, SITUATIONS[pattern.subject]),
                      pattern.vague && t(locale, 'lessonVague'),
                    ]
                      .filter(Boolean)
                      .join(t(locale, 'lessonListComma')),
                    evidence: t(
                      locale,
                      pattern.hadEvidence ? 'lessonEvidence' : 'lessonNoEvidence',
                    ),
                    missing: t(
                      locale,
                      pattern.saidMissing ? 'lessonMissing' : 'lessonNoMissing',
                    ),
                    count: inquiries,
                  })}
                </li>
              ))}
            </ul>
          ) : (
            <p>{t(locale, 'lessonNoPatterns')}</p>
          )}
          <div className="panel__actions">
            <button
              type="button"
              disabled={busy || !operation?.patterns.length}
              onClick={() => void run(proposeLessons, addedMessage)}
            >
              {t(locale, 'lessonPropose')}
            </button>
          </div>

          <h3>{t(locale, 'lessonAddTitle')}</h3>
          <form onSubmit={(event) => void onAdd(event)}>
            <Field label={t(locale, 'lessonSituation')}>
              <select
                value={draft.situation}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    situation: event.target.value as LessonDraft['situation'],
                  })
                }
              >
                {Object.entries(SITUATIONS).map(([value, key]) => (
                  <option key={value} value={value}>
                    {t(locale, key)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t(locale, 'lessonName')}>
              <input
                value={draft.title}
                maxLength={60}
                required
                onChange={(event) =>
                  setDraft({ ...draft, title: event.target.value })
                }
              />
            </Field>
            <Field label={t(locale, 'lessonText')}>
              <textarea
                value={draft.text}
                maxLength={600}
                rows={3}
                required
                onChange={(event) =>
                  setDraft({ ...draft, text: event.target.value })
                }
              />
            </Field>
            <div className="panel__actions">
              <button type="submit" disabled={busy}>
                {t(locale, 'lessonAdd')}
              </button>
            </div>
          </form>

          <h3>{t(locale, 'lessonFileTitle')}</h3>
          <p>{t(locale, 'lessonFileLead')}</p>
          <div className="panel__actions">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(fetchLessonFile, (file) => {
                  if (file.lessons.length === 0) {
                    return t(locale, 'lessonNothingToExport')
                  }
                  download('lessons.json', file)
                  return t(locale, 'lessonExported', {
                    count: file.lessons.length,
                  })
                })
              }
            >
              {t(locale, 'lessonExport')}
            </button>
          </div>
          <Field label={t(locale, 'lessonImport')}>
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(event) =>
                void onFile(event, (content) =>
                  run(() => importLessons(content), addedMessage),
                )
              }
            />
          </Field>
        </>
      ) : (
        <p>{t(locale, 'lessonApproverOnly')}</p>
      )}
    </section>
  )
}
