/** C2 dedicated operator account used when UI leaves actor blank. */
export const DEFAULT_SERVICE_OPERATOR_ACTOR = 'service:alterock-operator'

export function explicitActorOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed ? trimmed : undefined
}
