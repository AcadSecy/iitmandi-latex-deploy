import {
  documentBodyStart,
  maskComments,
} from '../../../page-setup/frontend/js/preamble'
import { DEFAULT_FLOAT, GanttChart } from './gantt-code'
import { freeLabel } from './gantt-starters'

/**
 * How a new chart fits the document: low on slides, and over both columns of
 * a paper with two columns.
 */
export function chartSetting(
  doc: string
): Pick<GanttChart, 'float' | 'label' | 'compact'> {
  const body = documentBodyStart(doc)
  const preamble = body === -1 ? '' : maskComments(doc.slice(0, body))
  const [, options = '', documentClass = ''] =
    /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(preamble) ?? []
  const compact = /^beamer/.test(documentClass.trim())
  const wide =
    /\btwocolumn\b/.test(options) ||
    (/^IEEEtran/.test(documentClass.trim()) &&
      !/onecolumn|draftcls/.test(options))
  return {
    float: wide ? 'figure*[t]' : DEFAULT_FLOAT,
    label: freeLabel(doc),
    compact,
  }
}
