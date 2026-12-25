import { actorInitial, actorName } from './reviewWorkspaceModel.ts'

/** Same person, same color, without storing anything. */
function toneOf(actor: string): number {
  let sum = 0
  for (const char of actor) {
    sum = (sum + (char.codePointAt(0) ?? 0)) % 4
  }
  return sum
}

export function Avatar({ actor, mine }: { actor: string; mine?: boolean }) {
  return (
    <span
      className={mine ? 'avatar avatar--me' : `avatar avatar--${toneOf(actor)}`}
      title={actorName(actor)}
      aria-hidden="true"
    >
      {actorInitial(actor)}
    </span>
  )
}
