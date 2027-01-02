import {
  EditorSelection,
  EditorState,
  Extension,
  StateEffect,
  StateField,
  Transaction,
} from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { EditorView, keymap, showTooltip, Tooltip } from '@codemirror/view'
import {
  getIndentUnit,
  indentString,
  language,
  syntaxTree,
} from '@codemirror/language'
import i18n from 'i18next'
import { sourceOnly } from '@/features/source-editor/extensions/visual/visual'
import { ancestorOfNodeWithType } from '@/features/source-editor/utils/tree-operations/ancestors'
import { mathAncestorNode } from '@/features/source-editor/utils/tree-operations/math'
import {
  parseSpreadsheetText,
  SpreadsheetRows,
  tableToLatex,
} from '../utils/spreadsheet-table'

/**
 * After cells copied from a spreadsheet are pasted into the code editor as
 * tab-separated text, offers to turn that text into a LaTeX table.
 *
 * The paste itself is left to CodeMirror: it inserts the plain text as
 * usual. A state field watches for the paste transaction, and if the text it
 * inserted looks like a table, keeps the pasted range and shows a tooltip at
 * its end. Converting replaces exactly that range in one transaction, so one
 * undo brings the plain text back.
 */

export type PasteTableOffer = {
  from: number
  to: number
  // the pasted text, to check that the range still holds it when converting
  text: string
  rows: SpreadsheetRows
}

// a paste for history and for the extensions that follow pastes (comments),
// but not a paste for this extension to offer to convert again
export const CONVERT_USER_EVENT = 'input.paste.table'

const dismissPasteTableEffect = StateEffect.define<null>()

export const pasteTableOfferField = StateField.define<PasteTableOffer | null>({
  create() {
    return null
  },

  update(offer, tr) {
    if (tr.effects.some(effect => effect.is(dismissPasteTableEffect))) {
      return null
    }

    if (tr.isUserEvent('input.paste') && !tr.isUserEvent(CONVERT_USER_EVENT)) {
      return offerForPaste(tr)
    }

    if (!offer) {
      return offer
    }

    if (tr.docChanged) {
      // a collaborator's edit elsewhere moves the range; any edit of one's
      // own, or one that reaches the pasted text, ends the offer
      if (
        !tr.annotation(Transaction.remote) ||
        tr.changes.touchesRange(offer.from, offer.to)
      ) {
        return null
      }
      offer = {
        ...offer,
        from: tr.changes.mapPos(offer.from),
        to: tr.changes.mapPos(offer.to),
      }
    }

    // the offer stays while the cursor is in the pasted text
    const { selection } = tr.state
    const { main } = selection
    if (
      selection.ranges.length > 1 ||
      !main.empty ||
      main.head < offer.from ||
      main.head > offer.to
    ) {
      return null
    }

    return offer
  },

  provide: field =>
    showTooltip.compute([field], state => {
      const offer = state.field(field)
      return offer ? offerTooltip(offer) : null
    }),
})

function offerForPaste(tr: Transaction): PasteTableOffer | null {
  const { state, startState } = tr

  if (state.readOnly || state.selection.ranges.length > 1) {
    return null
  }

  // one pasted range: not a paste into several cursors
  const changes: { from: number; fromB: number; toB: number; text: string }[] =
    []
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    changes.push({ from: fromA, fromB, toB, text: inserted.toString() })
  })
  if (changes.length !== 1) {
    return null
  }
  const [change] = changes

  if (!change.text.includes('\t')) {
    return null
  }

  if (!isLaTeX(startState) || !canHoldTable(startState, change.from)) {
    return null
  }

  const rows = parseSpreadsheetText(change.text)
  if (!rows) {
    return null
  }

  return { from: change.fromB, to: change.toB, text: change.text, rows }
}

const isLaTeX = (state: EditorState) => state.facet(language)?.name === 'latex'

// Where a table float cannot go: the text would be verbatim, or the result
// would not compile (a float in math, in a tabular, or in another float)
const unsuitableContainers = [
  'VerbatimEnvironment',
  'VerbCommand',
  'LstInlineCommand',
  'UrlArgument',
  'TabularEnvironment',
  'TableEnvironment',
  'FigureEnvironment',
]

/**
 * Whether a table can be inserted at `pos`, judged by the syntax tree before
 * the paste: not in a comment, verbatim text, math, a tabular or a float.
 */
export function canHoldTable(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state)

  // a comment token ends with its line break, so the start of the next line
  // is not in the comment
  const before = tree.resolveInner(pos, -1)
  if (
    before.type.is('Comment') &&
    pos > before.from &&
    (pos < before.to || state.sliceDoc(before.to - 1, before.to) !== '\n')
  ) {
    return false
  }

  // only nodes that strictly contain `pos`: just after `\end{verbatim}` is fine
  if (
    ancestorOfNodeWithType(tree.resolveInner(pos, 0), ...unsuitableContainers)
  ) {
    return false
  }

  return !mathAncestorNode(state, pos)
}

/**
 * The text that replaces the pasted range: the table, indented like the line
 * it starts on, on lines of its own, with the cursor in `\caption{}`.
 */
export function tableReplacement(
  state: EditorState,
  { from, to, text, rows }: PasteTableOffer
): { insert: string; cursor: number } {
  const startLine = state.doc.lineAt(from)
  const before = state.sliceDoc(startLine.from, from)
  const startsLine = before.trim() === ''
  const baseIndent = startsLine ? before : /^[ \t]*/.exec(startLine.text)![0]

  const endLine = state.doc.lineAt(to)
  const textAfter = state.sliceDoc(to, endLine.to).trim() !== ''

  const table = tableToLatex(rows, indentString(state, getIndentUnit(state)))
    .split('\n')
    .join(`\n${baseIndent}`)

  const prefix = startsLine ? '' : `\n${baseIndent}`
  let suffix = ''
  if (text.endsWith('\n')) {
    // keep the line break the spreadsheet added
    suffix = textAfter ? `\n${baseIndent}` : '\n'
  } else if (textAfter) {
    suffix = `\n${baseIndent}`
  }

  const insert = prefix + table + suffix
  const caption = '\\caption{'
  return { insert, cursor: insert.indexOf(caption) + caption.length }
}

/**
 * Replaces the pasted cells with a LaTeX table, as one undoable change.
 * Returns false, and drops the offer, if there is nothing to convert.
 */
export const convertPastedTable = (view: EditorView): boolean => {
  const offer = view.state.field(pasteTableOfferField, false)
  if (!offer) {
    return false
  }

  if (
    view.state.readOnly ||
    view.state.sliceDoc(offer.from, offer.to) !== offer.text
  ) {
    dismissPastedTable(view)
    return false
  }

  const { insert, cursor } = tableReplacement(view.state, offer)
  view.dispatch({
    changes: { from: offer.from, to: offer.to, insert },
    selection: EditorSelection.cursor(offer.from + cursor),
    effects: dismissPasteTableEffect.of(null),
    userEvent: CONVERT_USER_EVENT,
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  })
  return true
}

export const dismissPastedTable = (view: EditorView): boolean => {
  if (!view.state.field(pasteTableOfferField, false)) {
    return false
  }
  view.dispatch({ effects: dismissPasteTableEffect.of(null) })
  return true
}

function offerTooltip(offer: PasteTableOffer): Tooltip {
  return {
    pos: offer.to,
    above: false,
    create(view) {
      const dom = document.createElement('div')
      dom.className = 'ol-cm-paste-table-offer'
      dom.setAttribute('role', 'status')

      const message = document.createElement('span')
      message.textContent = i18n.t(
        'pasted_cells_as_text_convert_to_latex_table'
      )

      const convertButton = document.createElement('button')
      convertButton.type = 'button'
      convertButton.className = 'btn btn-primary btn-sm'
      convertButton.textContent = i18n.t('convert_to_table')
      convertButton.addEventListener('click', () => {
        convertPastedTable(view)
        view.focus()
      })

      const closeButton = document.createElement('button')
      closeButton.type = 'button'
      closeButton.className = 'ol-cm-paste-table-offer-close'
      closeButton.setAttribute('aria-label', i18n.t('close'))
      const closeIcon = document.createElement('span')
      closeIcon.className = 'material-symbols'
      closeIcon.setAttribute('aria-hidden', 'true')
      closeIcon.setAttribute('translate', 'no')
      closeIcon.textContent = 'close'
      closeButton.append(closeIcon)
      closeButton.addEventListener('click', () => {
        dismissPastedTable(view)
        view.focus()
      })

      for (const button of [convertButton, closeButton]) {
        // keep the focus and the cursor in the editor
        button.addEventListener('mousedown', event => event.preventDefault())
      }

      dom.append(message, convertButton, closeButton)

      return { dom, offset: { x: 0, y: 4 } }
    },
  }
}

const pasteTableTheme = EditorView.baseTheme({
  '.cm-tooltip.ol-cm-paste-table-offer': {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '4px 4px 4px 12px',
    borderRadius: '4px',
    fontFamily: 'var(--font-sans)',
    fontSize: '14px',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.2)',
  },
  '&light .cm-tooltip.ol-cm-paste-table-offer': {
    backgroundColor: '#fff',
    color: '#1b222c',
    border: '1px solid #d0d5dd',
  },
  '&dark .cm-tooltip.ol-cm-paste-table-offer': {
    backgroundColor: '#1b222c',
    color: '#fff',
    border: '1px solid #495365',
  },
  '.ol-cm-paste-table-offer-close': {
    display: 'flex',
    padding: '2px',
    border: 'none',
    background: 'none',
    color: 'inherit',
    opacity: '0.7',
    '&:hover': {
      opacity: '1',
    },
  },
})

export const pasteTable = (): Extension => [
  pasteTableOfferField,
  pasteTableTheme,
  keymap.of([
    {
      key: 'Escape',
      // close the offer, but let Escape do whatever else it does too
      run(view) {
        dismissPastedTable(view)
        return false
      },
    },
  ]),
]

// Only in the code editor: the visual editor converts pasted HTML tables
// itself (see `extensions/visual/paste-html.ts`)
export const extension = (options: Record<string, any>): Extension =>
  sourceOnly(Boolean(options.showVisual), pasteTable())
