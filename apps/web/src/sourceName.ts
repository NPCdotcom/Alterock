import { t, type MessageKey } from './i18n.ts'
import type { Locale } from './uiPreferences.ts'

const NAMES = new Map<string, MessageKey>([
  ['generated', 'evidenceGenerated'],
  ['manual', 'regSourceManual'],
  ['backlog', 'regSourceAnswer'],
  ['github', 'regSourceGithub'],
  ['wiki', 'regSourceWiki'],
  ['web', 'regSourceWeb'],
])

/** What people call a kind of document. An unknown kind is shown as it is. */
export function sourceTypeName(locale: Locale, type: string): string {
  const key = NAMES.get(type)
  return key ? t(locale, key) : type
}
