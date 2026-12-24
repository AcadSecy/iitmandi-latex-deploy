import { DecorationSet, EditorView, ViewPlugin } from '@codemirror/view'
import {
  EditorSelection,
  EditorState,
  RangeSet,
  StateField,
  Transaction,
} from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { collapsePreambleEffect, Preamble } from './visual-widgets/preamble'
/**
 * A view plugin that moves the cursor from the start of the preamble into the document body when the doc is opened.
 */
export const skipPreambleWithCursor = (
  field: StateField<{ preamble: Preamble; decorations: DecorationSet }>
) =>
  ViewPlugin.define((view: EditorView) => {
    let checkedOnce = false
    // a selection that is about to be set, kept up to date with the document
    let pendingSelection: EditorSelection | null = null
    let pendingTimeout: number | null = null

    const clearPending = () => {
      pendingSelection = null
      if (pendingTimeout !== null) {
        window.clearTimeout(pendingTimeout)
        pendingTimeout = null
      }
    }

    const escapeFromAtomicRanges = (
      selection: EditorSelection,
      force = false
    ) => {
      const originalSelection = selection

      const atomicRangeSets = view.state
        .facet(EditorView.atomicRanges)
        .map(item => item(view))

      for (const [index, range] of selection.ranges.entries()) {
        const anchor = skipAtomicRanges(
          view.state,
          atomicRangeSets,
          range.anchor
        )
        const head = skipAtomicRanges(view.state, atomicRangeSets, range.head)

        if (anchor !== range.anchor || head !== range.head) {
          selection = selection.replaceRange(
            EditorSelection.range(anchor, head),
            index
          )
        }
      }

      if (force || selection !== originalSelection) {
        clearPending()
        pendingSelection = selection
        // TODO: needs to happen after cursor position is restored?
        pendingTimeout = window.setTimeout(() => {
          pendingTimeout = null
          if (pendingSelection) {
            const selection = pendingSelection
            pendingSelection = null
            view.dispatch({
              selection,
              scrollIntoView: true,
            })
          }
        })
      }
    }

    const escapeFromPreamble = () => {
      const preamble = view.state.field(field, false)?.preamble
      if (preamble && preamble.to > 0) {
        escapeFromAtomicRanges(
          EditorSelection.create([EditorSelection.cursor(preamble.to + 1)]),
          true
        )
      }
    }

    return {
      update(update) {
        if (
          pendingSelection &&
          update.transactions.some(
            tr => tr.selection && !tr.annotation(Transaction.remote)
          )
        ) {
          clearPending()
        } else if (pendingSelection && update.docChanged) {
          pendingSelection = pendingSelection.map(update.changes)
        }

        if (checkedOnce) {
          if (
            update.transactions.some(tr =>
              tr.effects.some(effect => effect.is(collapsePreambleEffect))
            )
          ) {
            escapeFromPreamble()
          }
        } else {
          const { state } = update

          if (syntaxTree(state).length === state.doc.length) {
            checkedOnce = true

            // Only move the cursor if we're at the default position (0). Otherwise
            // switching back and forth between source/RT while editing the preamble
            // would be annoying.
            if (
              state.selection.eq(
                EditorSelection.create([EditorSelection.cursor(0)])
              )
            ) {
              escapeFromPreamble()
            } else {
              escapeFromAtomicRanges(state.selection)
            }
          }
        }
      },
      destroy() {
        clearPending()
      },
    }
  })

const skipAtomicRanges = (
  state: EditorState,
  rangeSets: RangeSet<any>[],
  pos: number
) => {
  pos = Math.min(pos, state.doc.length)
  let oldPos
  do {
    oldPos = pos

    for (const rangeSet of rangeSets) {
      rangeSet.between(pos, pos, (_from, to) => {
        if (to > pos) {
          pos = to
        }
      })
    }

    pos = Math.min(pos, state.doc.length)
    // move from the end of a line to the start of the next line
    if (
      pos !== oldPos &&
      pos < state.doc.length &&
      state.doc.lineAt(pos).to === pos
    ) {
      pos++
    }
  } while (pos !== oldPos)

  return pos
}
