import { useState } from 'react'
import { Field } from './Field.tsx'
import { t } from './i18n.ts'
import type { ReceivedMaterial, ReceivedMaterialInput } from './labelDocumentClient.ts'
import { useLocale } from './LocaleContext.tsx'

/** The most the server keeps of one text. */
const MAX_CHARS = 24_000
const EMPTY: ReceivedMaterialInput = { title: '', body: '', givenBy: '', givenOn: '' }

/** Text the product team handed over: material for drafts, never evidence by itself. */
export function ReceivedMaterials({
  materials,
  canApprove,
  busy,
  onSave,
  onDelete,
}: {
  materials: ReceivedMaterial[]
  canApprove: boolean
  busy: boolean
  /** True when it was saved. */
  onSave: (input: ReceivedMaterialInput) => Promise<boolean>
  onDelete: (material: ReceivedMaterial) => void
}) {
  const locale = useLocale()
  const [input, setInput] = useState(EMPTY)
  const tooLong = input.body.trim().length > MAX_CHARS

  return (
    <>
      <h3>{t(locale, 'rcvTitle')}</h3>
      <p>{t(locale, 'rcvLead')}</p>
      {materials.length === 0 ? <p>{t(locale, 'rcvEmpty')}</p> : null}
      <ul className="list-plain">
        {materials.map((material) => (
          <li key={material.materialId} className="list-row">
            <details>
              <summary className="list-row__title">{material.title}</summary>
              <p className="published-body">{material.body}</p>
              {canApprove ? (
                <div className="panel__actions">
                  <button type="button" disabled={busy} onClick={() => onDelete(material)}>
                    {t(locale, 'rcvDelete')}
                  </button>
                </div>
              ) : null}
            </details>
            <p className="list-row__meta">
              {t(locale, 'rcvMeta', { by: material.givenBy, on: material.givenOn })}
            </p>
          </li>
        ))}
      </ul>
      {canApprove ? (
        <details>
          <summary>{t(locale, 'rcvAdd')}</summary>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void onSave(input).then((saved) => {
                if (saved) setInput(EMPTY)
              })
            }}
          >
            <Field label={t(locale, 'rcvName')}>
              <input
                required
                maxLength={200}
                value={input.title}
                disabled={busy}
                onChange={(event) => setInput({ ...input, title: event.target.value })}
              />
            </Field>
            <Field label={t(locale, 'rcvBy')} hint={t(locale, 'rcvByHint')}>
              <input
                required
                maxLength={200}
                value={input.givenBy}
                disabled={busy}
                onChange={(event) => setInput({ ...input, givenBy: event.target.value })}
              />
            </Field>
            <Field label={t(locale, 'rcvOn')}>
              <input
                type="date"
                required
                value={input.givenOn}
                disabled={busy}
                onChange={(event) => setInput({ ...input, givenOn: event.target.value })}
              />
            </Field>
            <Field
              label={t(locale, 'rcvBody')}
              hint={t(locale, tooLong ? 'rcvTooLong' : 'rcvLength', {
                count: input.body.trim().length,
                max: MAX_CHARS,
              })}
            >
              <textarea
                required
                rows={8}
                value={input.body}
                disabled={busy}
                onChange={(event) => setInput({ ...input, body: event.target.value })}
              />
            </Field>
            <div className="panel__actions">
              <button type="submit" disabled={busy || tooLong || !input.body.trim()}>
                {t(locale, 'rcvSave')}
              </button>
            </div>
          </form>
        </details>
      ) : null}
    </>
  )
}
