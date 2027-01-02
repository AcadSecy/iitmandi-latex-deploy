import type { ReactNode, ReactPortal } from 'react'
import type { Files } from './lecture'

/** What every part of the dialog gets */
export type TabProps = {
  files: Files
  main: string | null
  /** Puts the buttons of the part in the foot of the dialog */
  actions: (content: ReactNode) => ReactPortal | null
  onMade: (made: { path: string; title: string; notes: ReactNode }) => void
}
