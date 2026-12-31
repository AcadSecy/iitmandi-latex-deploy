import type { ClickedText } from '@/features/pdf-preview/util/clicked-text'

export interface GotoLineOptions {
  gotoLine: number
  gotoColumn?: number
  selectText?: string
  clickedText?: ClickedText
  syncToPdf?: boolean
}
