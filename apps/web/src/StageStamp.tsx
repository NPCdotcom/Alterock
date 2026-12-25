import { Icon } from './Icon.tsx'
import { t } from './i18n.ts'
import { STAGE_LABEL, type ReviewStage } from './reviewWorkspaceModel.ts'
import type { Locale } from './uiPreferences.ts'

export function StageStamp({
  stage,
  locale,
}: {
  stage: ReviewStage
  locale: Locale
}) {
  return (
    <span className="stamp">
      <Icon name={stage} />
      <b>{t(locale, STAGE_LABEL[stage])}</b>
    </span>
  )
}
