import {
  hasPackage,
  maskComments,
} from '../../../page-setup/frontend/js/preamble'
import type { Commands } from './quantity'

/**
 * The commands that fit a project: \SI where its texts use it and not \qty,
 * and where the physics package has taken the name \qty for brackets.
 */
export function commandsFor(texts: string[]): Commands {
  let hasOld = false
  let hasNew = false
  for (const text of texts) {
    if (!/\\(?:SI|si|qty|unit)\b|physics/.test(text)) continue
    if (hasPackage(text, ['physics'])) return 'SI'
    const shown = maskComments(text)
    hasOld ||= /\\(?:SI|si|SIrange)\s*[[{]/.test(shown)
    hasNew ||= /\\(?:qty|unit|qtyrange)\s*[[{]/.test(shown)
  }
  return hasOld && !hasNew ? 'SI' : 'qty'
}
