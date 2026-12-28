import { useCallback, useEffect, useRef, useState } from 'react'
import { Field } from './Field.tsx'
import { HomePicker } from './HomePicker.tsx'
import { t, type MessageKey } from './i18n.ts'
import {
  addLabel,
  applyProposal,
  classifyUnlabeled,
  dismissProposal,
  fetchLabels,
  fetchLabelWork,
  importItems,
  mergesWithoutTarget,
  parseAliases,
  parseImportFile,
  requestProposal,
  type ClientResult,
  type LabelChange,
  type LabelHome,
  type LabelView,
  type LabelWork,
} from './labelMaintenanceClient.ts'
import { useLocale } from './LocaleContext.tsx'

const KIND: Record<LabelChange['kind'], MessageKey> = {
  add: 'labelsAdd',
  alias: 'labelsAlias',
  merge: 'labelsMerge',
  deprecate: 'labelsDeprecate',
}

const POLL_MS = 3000

export function LabelMaintenancePanel() {
  const locale = useLocale()
  return (
    <section className="panel">
      <h2 className="panel__title">{t(locale, 'labelsPanelTitle')}</h2>
      <p className="panel__lead">{t(locale, 'labelsLead')}</p>
      <HomePicker>{(home, roles) => <HomeLabels home={home} {...roles} />}</HomePicker>
    </section>
  )
}

function HomeLabels({
  home: { tenantId, homeId },
  canAct,
  canApprove,
}: {
  home: LabelHome
  canAct: boolean
  canApprove: boolean
}) {
  const locale = useLocale()
  const [labels, setLabels] = useState<LabelView[]>([])
  const [work, setWork] = useState<LabelWork | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    const home = { tenantId, homeId }
    const [nextLabels, nextWork] = await Promise.all([
      fetchLabels(home),
      fetchLabelWork(home),
    ])
    if (nextLabels.ok) setLabels(nextLabels.body.labels)
    if (nextWork.ok) setWork(nextWork.body)
    const failed = [nextLabels, nextWork].find((result) => !result.ok)
    if (failed && !failed.ok) setMessage(failed.message)
    return nextWork.ok ? nextWork.body.proposal : null
  }, [tenantId, homeId])

  useEffect(() => {
    void load()
  }, [load])

  const proposal = work?.proposal ?? null
  const waiting = proposal?.state === 'queued' || proposal?.state === 'running'
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void load(), POLL_MS)
    return () => clearInterval(timer)
  }, [waiting, load])

  async function run<T>(
    action: () => Promise<ClientResult<T>>,
    done?: (body: T) => string,
  ) {
    setBusy(true)
    setMessage(null)
    const result = await action()
    const latest = await load()
    if (result.ok) {
      setMessage(done?.(result.body) ?? null)
    } else if (result.status !== 409) {
      setMessage(result.message)
    } else if (latest?.state === 'ready') {
      setMessage(t(locale, 'labelsStale'))
    }
    setBusy(false)
  }

  async function onFile(picked: File | undefined) {
    if (!picked) return
    const items = parseImportFile(await picked.text())
    if (file.current) file.current.value = ''
    if (!items) {
      setMessage(t(locale, 'labelsBadFile'))
      return
    }
    await run(
      () => importItems({ tenantId, homeId }, items),
      (body) => t(locale, 'labelsImported', body),
    )
  }

  function onClassify() {
    const count = work?.unlabeledCount ?? 0
    if (!window.confirm(t(locale, 'labelsClassifyAsk', { count }))) return
    void run(
      () => classifyUnlabeled({ tenantId, homeId }),
      ({ queued }) =>
        queued > 0
          ? t(locale, 'labelsQueued', { count: queued })
          : t(locale, 'labelsAlreadyQueued'),
    )
  }

  const active = labels.filter((label) => label.status === 'active')

  return (
    <>
      <h3>{t(locale, 'labelsCurrent', { count: active.length })}</h3>
      <ul className="label-chips">
        {active.map((label) => (
          <li key={label.key} title={label.key}>
            {label.displayName}
          </li>
        ))}
      </ul>
      {canApprove ? (
        <details>
          <summary>{t(locale, 'labelsAddOwn')}</summary>
          <AddLabelForm
            key={active.length}
            busy={busy}
            onAdd={(label) =>
              void run(
                () => addLabel({ tenantId, homeId }, label),
                () => t(locale, 'labelsAdded', { name: label.displayName }),
              )
            }
          />
        </details>
      ) : null}

      {work ? (
        <p>
          {t(locale, 'labelsInquiries', {
            count: work.inquiryCount,
            unlabeled: work.unlabeledCount,
          })}
        </p>
      ) : null}

      <div className="panel__grid">
        <label className="panel__file">
          <span className="field__label">{t(locale, 'labelsImport')}</span>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            disabled={busy || !canAct}
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <span className="field__hint">{t(locale, 'labelsImportHint')}</span>
        </label>
        {proposal?.state === 'ready' || waiting ? null : (
          <div>
            <button
              type="button"
              disabled={busy || !canAct || !work?.inquiryCount}
              onClick={() => void run(() => requestProposal({ tenantId, homeId }))}
            >
              {t(locale, 'labelsPropose')}
            </button>
            <p className="field__hint">{t(locale, 'labelsProposeHint')}</p>
          </div>
        )}
      </div>

      <div role="status">
        {message ? <p className="panel__message">{message}</p> : null}
        {waiting ? (
          <p className="panel__message">{t(locale, 'labelsWaiting')}</p>
        ) : null}
        {proposal?.state === 'failed' ? (
          <p className="panel__message">
            {t(locale, 'labelsFailed', { error: proposal.error ?? '' })}
          </p>
        ) : null}
        {proposal?.state === 'applied' ? (
          <p className="panel__message">
            {t(locale, 'labelsApplied', { count: proposal.appliedChangeIds.length })}
          </p>
        ) : null}
        {proposal?.state === 'dismissed' ? (
          <p className="panel__message">{t(locale, 'labelsDismissed')}</p>
        ) : null}
      </div>

      {proposal?.state === 'ready' ? (
        <ProposalReview
          key={proposal.proposalId}
          changes={proposal.changes}
          inquiryCount={proposal.inquiryCount}
          labels={labels}
          busy={busy}
          canApprove={canApprove}
          onApply={(selected) =>
            void run(() => applyProposal(proposal.proposalId, selected))
          }
          onDismiss={() => void run(() => dismissProposal(proposal.proposalId))}
        />
      ) : null}

      {work?.unlabeledCount ? (
        <div className="panel__message">
          <button type="button" disabled={busy || !canAct} onClick={onClassify}>
            {t(locale, 'labelsClassify')}
          </button>
          <p className="field__hint">{t(locale, 'labelsClassifyHint')}</p>
        </div>
      ) : null}
    </>
  )
}

function AddLabelForm({
  busy,
  onAdd,
}: {
  busy: boolean
  onAdd: (label: Parameters<typeof addLabel>[1]) => void
}) {
  const locale = useLocale()
  const [labelKey, setLabelKey] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [aliases, setAliases] = useState('')
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        onAdd({ labelKey: labelKey.trim(), displayName, aliases: parseAliases(aliases) })
      }}
    >
      <Field label={t(locale, 'labelsOwnName')}>
        <input
          value={displayName}
          maxLength={40}
          required
          onChange={(event) => setDisplayName(event.target.value)}
        />
      </Field>
      <Field label={t(locale, 'labelsOwnKey')} hint={t(locale, 'labelsOwnKeyHint')}>
        <input
          value={labelKey}
          maxLength={60}
          required
          pattern="[a-z][a-z0-9\-]*(\.[a-z0-9][a-z0-9\-]*)+"
          onChange={(event) => setLabelKey(event.target.value)}
        />
      </Field>
      <Field label={t(locale, 'labelsOwnAliases')} hint={t(locale, 'labelsOwnAliasesHint')}>
        <input value={aliases} onChange={(event) => setAliases(event.target.value)} />
      </Field>
      <button type="submit" disabled={busy}>
        {t(locale, 'labelsAddOwnDo')}
      </button>
    </form>
  )
}

function ProposalReview({
  changes,
  inquiryCount,
  labels,
  busy,
  canApprove,
  onApply,
  onDismiss,
}: {
  changes: LabelChange[]
  inquiryCount: number
  labels: LabelView[]
  busy: boolean
  canApprove: boolean
  onApply: (selected: Array<{ changeId: string; displayName?: string }>) => void
  onDismiss: () => void
}) {
  const locale = useLocale()
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [names, setNames] = useState<Record<string, string>>({})
  const blocked = mergesWithoutTarget(changes, selected)
  const nameOf = (key: string) =>
    changes.find((change) => change.kind === 'add' && change.key === key)
      ? (names[key] ?? addedName(changes, key))
      : (labels.find((label) => label.key === key)?.displayName ?? key)

  function toggle(changeId: string) {
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(changeId)) next.add(changeId)
      return next
    })
  }

  return (
    <div className="panel__message">
      <h3>{t(locale, 'labelsProposal', { count: inquiryCount })}</h3>
      {changes.length === 0 ? <p>{t(locale, 'labelsNoChanges')}</p> : null}
      <ul className="list-plain">
        {changes.map((change) => (
          <li key={change.changeId} className="list-row label-change">
            <input
              id={`change-${change.changeId}`}
              type="checkbox"
              checked={selected.has(change.changeId)}
              disabled={busy || !canApprove}
              onChange={() => toggle(change.changeId)}
            />
            <div>
              <label
                className="list-row__title"
                htmlFor={`change-${change.changeId}`}
              >
                {t(locale, KIND[change.kind])}: {nameOf(change.key)}
                {change.kind === 'merge' ? ` → ${nameOf(change.intoKey)}` : ''}
              </label>
              <p>{change.reason}</p>
              {change.kind === 'add' && selected.has(change.changeId) ? (
                <Field label={t(locale, 'labelsNewName', { key: change.key })}>
                  <input
                    value={names[change.key] ?? change.displayName}
                    maxLength={40}
                    onChange={(event) =>
                      setNames({ ...names, [change.key]: event.target.value })
                    }
                  />
                </Field>
              ) : null}
              {'aliases' in change && change.aliases.length > 0 ? (
                <p className="list-row__meta">
                  {t(locale, 'labelsAliases', { words: change.aliases.join('、') })}
                </p>
              ) : null}
              {change.kind === 'add' ? null : (
                <p className="list-row__meta">
                  {t(locale, 'labelsImpact', change.impact)}
                </p>
              )}
              {change.examples.length > 0 ? (
                <details>
                  <summary>
                    {t(locale, 'labelsExamples', { count: change.examples.length })}
                  </summary>
                  <ul>
                    {change.examples.map((title, index) => (
                      <li key={index}>{title}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {blocked.includes(change.changeId) ? (
                <p role="alert">{t(locale, 'labelsNeedsTarget')}</p>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {canApprove ? (
        <div className="panel__actions">
          <button
            type="button"
            disabled={busy || selected.size === 0 || blocked.length > 0}
            onClick={() =>
              onApply(
                changes
                  .filter((change) => selected.has(change.changeId))
                  .map((change) => ({
                    changeId: change.changeId,
                    displayName:
                      (change.kind === 'add' && names[change.key]?.trim()) ||
                      undefined,
                  })),
              )
            }
          >
            {t(locale, 'labelsApply', { count: selected.size })}
          </button>
          <button type="button" disabled={busy} onClick={onDismiss}>
            {t(locale, 'labelsDismiss')}
          </button>
        </div>
      ) : (
        <p>{t(locale, 'labelsApproverOnly')}</p>
      )}
    </div>
  )
}

function addedName(changes: LabelChange[], key: string): string {
  const change = changes.find((item) => item.kind === 'add' && item.key === key)
  return change?.kind === 'add' ? change.displayName : key
}
