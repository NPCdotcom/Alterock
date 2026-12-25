import type { ReactNode } from 'react'

const shapes = {
  ok: (
    <>
      <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
      <path d="m7.5 12.3 3 3 6-6.4" stroke="var(--surface)" strokeWidth="2.4" />
    </>
  ),
  ng: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.8 8.8 6.4 6.4m0-6.4-6.4 6.4" />
    </>
  ),
  wait: <circle cx="12" cy="12" r="9" strokeDasharray="3.6 2.7" />,
  prep: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12h.01M12 12h.01M16 12h.01" />
    </>
  ),
  alert: <path d="M12 4 2.8 19.500h18.400zM12 10v4M12 17h.01" />,
  check: <path d="m5 12.500 4.500 4.500L19 7" />,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  all: <path d="M4 6h16M4 12h16M4 18h16" />,
  doc: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6" />,
  chat: <path d="M4 5h16v11h-9l-4 4v-4H4z" />,
  up: <path d="M7 11v9H4v-9zM7 11l4-8c2 0 2.6 1.200 2.400 2.800L13 9h6.500l-1.600 11H7" />,
  pen: <path d="m4 20 1-4.500L16 4.500l3.500 3.500-11 11z" />,
  send: <path d="m4 12 16-8-5 16-3.500-6.500z" />,
  back: <path d="M14.500 5 8 12l6.500 7" />,
  chev: <path d="m6 9 6 6 6-6" />,
  undo: <path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H9" />,
  spark: (
    <path d="M12 3c.8 5.400 3.600 8.200 9 9-5.400.8-8.200 3.600-9 9-.8-5.400-3.600-8.200-9-9 5.400-.8 8.200-3.600 9-9z" />
  ),
  tag: <path d="M4 4h8l8 8-8 8-8-8zM8 8h.01" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof shapes

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className={`icon icon--${name}`} viewBox="0 0 24 24" aria-hidden="true">
      {shapes[name]}
    </svg>
  )
}
