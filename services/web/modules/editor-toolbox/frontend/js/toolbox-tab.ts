import { createRef } from 'react'
import type { RailTabKey } from '@/features/ide-react/context/rail-context'

export const TOOLBOX_TAB = 'toolbox' as RailTabKey

/** The tab's button in the rail, which the pointer points to */
export const toolboxTabRef = createRef<HTMLButtonElement>()
