import { useCallback, useEffect, useState } from 'react'
import { Field } from './Field.tsx'
import { HomePicker } from './HomePicker.tsx'
import { t } from './i18n.ts'
import {
  confirmLabelDocument,
  deleteReceivedMaterial,
  canPublishSection,
  dismissLabelDocument,
  fetchLabelDocuments,
  MAX_BODY,
  parseInclude,
  publishLabelDocument,
  requestLabelDocument,
  undoLabelDocument,
  type DraftSection,
  type LabelDocument,
  type LabelDocuments,
  type SectionText,
  saveReceivedMaterial,
  type ReceivedMaterial,
} from './labelDocumentClient.ts'
import type { ClientResult, LabelHome } from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'
import { AnswerGaps } from './AnswerGaps.tsx'
import { ProductTools } from './ProductTools.tsx'
import { ProductSourceAccess } from './ProductSourceAccess.tsx'
import { ReceivedMaterials } from './ReceivedMaterials.tsx'
import { RegisteredDocuments } from './RegisteredDocuments.tsx'

const POLL_MS = 3000

type Run = (
  action: () => Promise<ClientResult<LabelDocuments>>,
  done?: string,
) => Promise<boolean>

export function LabelDocumentPanel() {
  const locale = useLocale()
  const [accessChanges, setAccessChanges] = useState(0)
  const [deletions, setDeletions] = useState(0)
  const [registrations, setRegistrations] = useState(0)
  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'docsPanelTitle')}</h2>
      <p className="panel__lead">{t(locale, 'docsLead')}</p>
      <HomePicker>
        {(home, roles) => (
          <>
            <ProductSourceAccess
              key={`${home.tenantId}/${home.homeId}`}
              home={home}
              canApprove={roles.canApprove}
              refresh={deletions}
              onChanged={() => setAccessChanges((count) => count + 1)}
            />
            <HomeDocuments
              key={accessChanges}
              home={home}
              {...roles}
              onDeleted={() => setDeletions((count) => count + 1)}
            />
            <AnswerGaps home={home} />
            <ProductTools
              key={`tools-${accessChanges}`}
              home={home}
              canApprove={roles.canApprove}
              onRegistered={() => setRegistrations((count) => count + 1)}
            />
            <RegisteredDocuments
              key={`registered-${accessChanges}-${registrations}`}
              home={home} canApprove={roles.canApprove} />
          </>
        )}
      </HomePicker>
    </section>
  )
}

function HomeDocuments({
  home: { tenantId, homeId },
  canAct,
  canApprove,
  onDeleted,
}: {
  home: LabelHome
  canAct: boolean
  canApprove: boolean
  /** Received material is gone; documents may still quote it. */
  onDeleted: () => void
}) {
  const locale = useLocale()
  const [data, setData] = useState<LabelDocuments | null>(null)
  const [labelKey, setLabelKey] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const result = await fetchLabelDocuments({ tenantId, homeId })
    if (result.ok) setData(result.body)
    else setMessage(result.message)
  }, [tenantId, homeId])

  useEffect(() => {
    void load()
  }, [load])

  const label = data?.labels.find((item) => item.labelKey === labelKey) ?? data?.labels[0]
  const waiting = data?.labels.some(
    ({ draft }) => draft?.state === 'queued' || draft?.state === 'running',
  )
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, load])

  const run: Run = async (action, done) => {
    setBusy(true)
    setMessage(null)
    const result = await action()
    if (result.ok) {
      setData(result.body)
      setMessage(done ?? null)
    } else if (result.status === 409) {
      await load()
      setMessage(t(locale, 'docsStale'))
    } else {
      setMessage(result.message)
    }
    setBusy(false)
    return result.ok
  }

  if (!data || !label) {
    return message ? <p className="panel__message">{message}</p> : null
  }
  const { draft, published } = label
  const writing = draft?.state === 'queued' || draft?.state === 'running'

  return (
    <>
      {homeId === '_company' ? null : (
        <ReceivedMaterials
          materials={data.received}
          canApprove={canApprove}
          busy={busy}
          onSave={(input) =>
            run(
              () => saveReceivedMaterial({ tenantId, homeId }, input),
              t(locale, 'rcvSaved'),
            )
          }
          onDelete={(material) => {
            if (!window.confirm(t(locale, 'rcvDeleteAsk', { title: material.title }))) return
            void run(
              () => deleteReceivedMaterial({ tenantId, homeId }, material.materialId),
              t(locale, 'rcvDeleted'),
            ).then((done) => {
              if (done) onDeleted()
            })
          }}
        />
      )}
      <div className="panel__grid">
        <Field label={t(locale, 'docsLabel')}>
          <select
            value={label.labelKey}
            onChange={(event) => {
              setLabelKey(event.target.value)
              setMessage(null)
            }}
          >
            {data.labels.map((item) => (
              <option key={item.labelKey} value={item.labelKey}>
                {t(locale, 'docsOption', {
                  name: item.displayName,
                  count: item.questions.length,
                  state:
                    (item.draft?.state === 'ready' ? t(locale, 'docsStateDraft') : '') +
                    (item.published ? t(locale, 'docsStatePublished') : ''),
                })}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div role="status">
        {message ? <p className="panel__message">{message}</p> : null}
        {writing ? <p className="panel__message">{t(locale, 'docsWaiting')}</p> : null}
        {draft?.state === 'failed' ? (
          <p className="panel__message">
            {draft.error?.includes('content_filter')
              ? t(locale, 'docsFiltered')
              : t(locale, 'docsFailed', { error: draft.error ?? '' })}
          </p>
        ) : null}
      </div>

      {published ? (
        <Published published={published} busy={busy} canApprove={canApprove} run={run} />
      ) : null}

      {draft?.state === 'ready' ? (
        <DraftReview
          key={`${draft.documentId}/${published?.documentId}`}
          draft={draft}
          published={published}
          busy={busy}
          canApprove={canApprove}
          run={run}
        />
      ) : writing ? null : (
        <RequestForm
          key={`${label.labelKey}/${data.received.map((item) => item.materialId).join()}`}
          label={label}
          received={data.received}
          repository={data.repository}
          include={data.include}
          disabled={busy || !canAct}
          onRequest={(input) =>
            void run(() =>
              requestLabelDocument({
                tenantId,
                homeId,
                labelKey: label.labelKey,
                ...input,
              }),
            )
          }
        />
      )}
    </>
  )
}

function Published({
  published,
  busy,
  canApprove,
  run,
}: {
  published: NonNullable<LabelDocument['published']>
  busy: boolean
  canApprove: boolean
  run: Run
}) {
  const locale = useLocale()
  const check = published.sourceCheck
  function onUndo() {
    const ask = published.hasPrevious ? 'docsUndoBackAsk' : 'docsUndoAsk'
    if (!window.confirm(t(locale, ask))) return
    void run(() => undoLabelDocument(published.documentId), t(locale, 'docsUndone'))
  }
  return (
    <>
      <h3>{t(locale, 'docsPublished')}</h3>
      <p>
        {t(locale, 'docsPublishedBy', {
          actor: published.publishedBy ?? '',
          at: published.publishedAt
            ? new Date(published.publishedAt).toLocaleString(locale)
            : '',
        })}
      </p>
      {published.outdated ? <p role="alert">{t(locale, 'docsOutdated')}</p> : null}
      {check && check.changed.length > 0 ? (
        <div role="alert">
          <p>{t(locale, 'docsChanged')}</p>
          <ul>
            {check.changed.map((path) => (
              <li key={path}>{path}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="list-row__meta">
        {t(locale, 'docsConfirmedAt', {
          at: published.confirmedAt
            ? new Date(published.confirmedAt).toLocaleDateString(locale)
            : '',
        })}{' '}
        {t(
          locale,
          !check
            ? 'docsCheckPending'
            : check.unavailable
              ? 'docsCheckUnavailable'
              : check.failed
                ? 'docsCheckFailed'
                : 'docsCheckedAt',
          { at: check ? new Date(check.at).toLocaleDateString(locale) : '' },
        )}
      </p>
      <ul className="list-plain">
        {published.sections.map((section) => (
          <li key={section.sectionId} className="list-row">
            <details>
              <summary className="list-row__title">{section.heading}</summary>
              <p className="published-body">{section.body}</p>
              {section.edited ? (
                <p className="list-row__meta">{t(locale, 'docsEdited')}</p>
              ) : null}
            </details>
          </li>
        ))}
      </ul>
      {canApprove ? (
        <div className="panel__actions">
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(
                () => confirmLabelDocument(published.documentId, published.version),
                t(locale, 'docsConfirmed'),
              )
            }
          >
            {t(locale, 'docsConfirm')}
          </button>
          <button type="button" disabled={busy} onClick={onUndo}>
            {t(locale, 'docsUndo')}
          </button>
        </div>
      ) : null}
    </>
  )
}

function RequestForm({
  label,
  received,
  repository,
  include,
  disabled,
  onRequest,
}: {
  label: LabelDocument
  received: ReceivedMaterial[]
  repository?: string
  include: string[]
  disabled: boolean
  onRequest: (input: {
    include: string[]
    excludedInquiryIds: string[]
    receivedIds: string[]
  }) => void
}) {
  const locale = useLocale()
  const [paths, setPaths] = useState(include.join('\n'))
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(
    new Set(label.excludedInquiryIds),
  )

  const [unused, setUnused] = useState<string[]>([])
  const receivedIds = received
    .map((item) => item.materialId)
    .filter((id) => !unused.includes(id))

  function toggle(inquiryId: string) {
    setExcluded((current) => {
      const next = new Set(current)
      if (!next.delete(inquiryId)) next.add(inquiryId)
      return next
    })
  }

  return (
    <>
      <h3>{t(locale, 'docsRequestTitle')}</h3>
      {label.questions.length === 0 ? (
        <p>{t(locale, 'docsNoQuestions')}</p>
      ) : (
        <>
          <fieldset className="check-list" disabled={disabled}>
            <legend className="field__label">{t(locale, 'docsQuestions')}</legend>
            {label.questions.map((question) => (
              <label key={question.inquiryId}>
                <input
                  type="checkbox"
                  checked={!excluded.has(question.inquiryId)}
                  onChange={() => toggle(question.inquiryId)}
                />{' '}
                {question.title}
                {question.answered ? t(locale, 'docsAnswered') : ''}
              </label>
            ))}
          </fieldset>
          {received.length > 0 ? (
            <fieldset className="check-list" disabled={disabled}>
              <legend className="field__label">{t(locale, 'rcvUse')}</legend>
              {received.map(({ materialId, title }) => (
                <label key={materialId}>
                  <input
                    type="checkbox"
                    checked={!unused.includes(materialId)}
                    onChange={(event) =>
                      setUnused(
                        event.target.checked
                          ? unused.filter((id) => id !== materialId)
                          : [...unused, materialId],
                      )
                    }
                  />{' '}
                  {title}
                </label>
              ))}
            </fieldset>
          ) : null}
          {repository ? (
            <Field
              label={t(locale, 'docsInclude')}
              hint={t(locale, 'docsIncludeHint', { repository })}
            >
              <textarea
                rows={6}
                value={paths}
                disabled={disabled}
                onChange={(event) => setPaths(event.target.value)}
              />
            </Field>
          ) : (
            <p>{t(locale, 'docsNoRepository')}</p>
          )}
          <div className="panel__actions">
            <button
              type="button"
              disabled={
                disabled ||
                label.questions.every((question) => excluded.has(question.inquiryId))
              }
              onClick={() =>
                onRequest({
                  include: repository ? parseInclude(paths) : [],
                  excludedInquiryIds: [...excluded],
                  receivedIds,
                })
              }
            >
              {t(locale, 'docsRequest')}
            </button>
          </div>
          <p className="field__hint">{t(locale, 'docsRequestHint')}</p>
        </>
      )}
    </>
  )
}

function DraftReview({
  draft,
  published,
  busy,
  canApprove,
  run,
}: {
  draft: NonNullable<LabelDocument['draft']>
  published: LabelDocument['published']
  busy: boolean
  canApprove: boolean
  run: Run
}) {
  const locale = useLocale()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [texts, setTexts] = useState<Record<string, SectionText>>({})
  // A heading a person corrected stays unless they decide otherwise.
  const [kept, setKept] = useState<ReadonlySet<string>>(
    new Set(
      published?.sections.filter((item) => item.edited).map((item) => item.sectionId),
    ),
  )
  const textOf = (section: DraftSection): SectionText =>
    texts[section.sectionId] ?? { heading: section.heading, body: section.body }
  const chosen = draft.sections.filter((section) => selected.has(section.sectionId))

  const flip = (sectionId: string) => (current: ReadonlySet<string>) => {
    const next = new Set(current)
    if (!next.delete(sectionId)) next.add(sectionId)
    return next
  }

  return (
    <>
      <h3>{t(locale, 'docsDraft')}</h3>
      <p>{t(locale, 'docsDraftHint')}</p>
      <ul className="list-plain">
        {draft.sections.map((section) => (
          <SectionReview
            key={section.sectionId}
            section={section}
            text={textOf(section)}
            selected={selected.has(section.sectionId)}
            disabled={busy || !canApprove}
            onToggle={() => setSelected(flip(section.sectionId))}
            onChange={(text) => setTexts({ ...texts, [section.sectionId]: text })}
          />
        ))}
      </ul>
      {draft.unanswered.length > 0 ? (
        <>
          <h3>{t(locale, 'docsUnanswered')}</h3>
          <p>{t(locale, 'docsUnansweredHint')}</p>
          <ul>
            {draft.unanswered.map((item) => (
              <li key={item.title}>
                {item.title}: {item.missing}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {draft.notes.length > 0 ? (
        <details>
          <summary>{t(locale, 'docsNotes')}</summary>
          <ul>
            {draft.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {canApprove ? (
        <>
          {published ? (
            <fieldset className="check-list" disabled={busy}>
              <legend className="field__label">{t(locale, 'docsKeep')}</legend>
              {published.sections.map((section) => (
                <label key={section.sectionId}>
                  <input
                    type="checkbox"
                    checked={kept.has(section.sectionId)}
                    onChange={() => setKept(flip(section.sectionId))}
                  />{' '}
                  {section.heading}
                  {section.edited ? t(locale, 'docsKeepEdited') : ''}
                </label>
              ))}
              <p className="field__hint">{t(locale, 'docsKeepHint')}</p>
            </fieldset>
          ) : null}
          <div className="panel__actions">
            <button
              type="button"
              disabled={
                busy ||
                chosen.length === 0 ||
                chosen.some((section) => !canPublishSection(section, textOf(section)))
              }
              onClick={() =>
                run(
                  () =>
                    publishLabelDocument(draft.documentId, {
                      sections: chosen.map((section) => ({
                        sectionId: section.sectionId,
                        ...textOf(section),
                      })),
                      replaces: published
                        ? {
                            documentId: published.documentId,
                            keepSectionIds: [...kept],
                          }
                        : undefined,
                    }),
                  t(locale, 'docsDone'),
                )
              }
            >
              {t(locale, 'docsPublish', { count: chosen.length })}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => dismissLabelDocument(draft.documentId))}
            >
              {t(locale, 'docsDismiss')}
            </button>
          </div>
        </>
      ) : (
        <p>{t(locale, 'docsApproverOnly')}</p>
      )}
    </>
  )
}

function SectionReview({
  section,
  text,
  selected,
  disabled,
  onToggle,
  onChange,
}: {
  section: DraftSection
  text: SectionText
  selected: boolean
  disabled: boolean
  onToggle: () => void
  onChange: (text: SectionText) => void
}) {
  const locale = useLocale()
  return (
    <li className="list-row label-change label-change--wide">
      <input
        type="checkbox"
        aria-label={t(locale, 'docsUse', { heading: text.heading })}
        checked={selected}
        disabled={disabled}
        onChange={onToggle}
      />
      <div>
        <Field label={t(locale, 'docsHeading')}>
          <input
            value={text.heading}
            maxLength={100}
            disabled={disabled}
            onChange={(event) => onChange({ ...text, heading: event.target.value })}
          />
        </Field>
        <Field label={t(locale, 'docsBody')} hint={`${text.body.length} / ${MAX_BODY}`}>
          <textarea
            rows={Math.min(12, text.body.split('\n').length + 3)}
            value={text.body}
            maxLength={MAX_BODY}
            disabled={disabled}
            onChange={(event) => onChange({ ...text, body: event.target.value })}
          />
        </Field>
        {section.problems.length > 0 ? (
          <div role="note">
            <p>{t(locale, 'docsProblems')}</p>
            <ul>
              {section.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {section.conflicts.length > 0 ? (
          <div role="note">
            <p>{t(locale, 'docsConflicts')}</p>
            <ul>
              {section.conflicts.map((conflict) => (
                <li key={conflict}>{conflict}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <details>
          <summary>{t(locale, 'docsEvidence', { count: section.citations.length })}</summary>
          {section.citations.map((citation, index) => (
            <div key={index}>
              {citation.url ? (
                <a href={citation.url} target="_blank" rel="noreferrer">
                  {citation.title}
                </a>
              ) : citation.kind === 'received' ? (
                t(locale, 'rcvSource', { title: citation.title })
              ) : citation.kind === 'answer' ? (
                t(locale, 'docsAnswerSource', { title: citation.title })
              ) : (
                citation.title
              )}
              <blockquote>{citation.quote}</blockquote>
            </div>
          ))}
          <ul>
            {section.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </details>
      </div>
    </li>
  )
}
