import { isMac } from '@/shared/utils/os'

type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'
>

/** Ctrl+F, or Cmd+F on a Mac, that nobody else has used and not in a slide show */
export function isFindShortcut(event: KeyPress) {
  return (
    event.key.toLowerCase() === 'f' &&
    (isMac ? event.metaKey : event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented &&
    !document.fullscreenElement
  )
}
