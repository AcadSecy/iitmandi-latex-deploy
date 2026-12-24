import {
  Annotation,
  ChangeDesc,
  EditorSelection,
  Range,
  StateEffect,
  StateField,
  Transaction,
} from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { isolateHistory, undo } from '@codemirror/commands'
import { ancestorNodeOfType } from '../../utils/tree-operations/ancestors'
import { neededPackageChanges } from '../../utils/needed-packages'
import { createRoot } from 'react-dom/client'
import { PastedContentMenu } from '../../components/paste-html/pasted-content-menu'
import { SplitTestProvider } from '../../../../shared/context/split-test-context'

export type PastedContent = { latex: string; text: string }

const pastedContentEffect = StateEffect.define<{
  content: PastedContent
  formatted: boolean
}>()

type PasteRange = { from: number; to: number }

const pastedContentInsert = Annotation.define<boolean>()

const touchesPaste = (changes: ChangeDesc, ranges: PasteRange[]) => {
  let touched = false
  changes.iterChangedRanges((fromA, toA) => {
    for (const range of ranges) {
      if (
        toA > fromA
          ? fromA < range.to && toA > range.from
          : fromA >= range.from && fromA < range.to
      ) {
        touched = true
      }
    }
  })
  return touched
}

const mapPasteRanges = (ranges: PasteRange[], changes: ChangeDesc) =>
  ranges.map(({ from, to }) => ({
    from: changes.mapPos(from, 1),
    to: changes.mapPos(to, -1),
  }))

const lastPastedRanges = StateField.define<PasteRange[]>({
  create() {
    return []
  },
  update(ranges, tr) {
    if (!tr.docChanged) {
      return ranges
    }
    if (tr.annotation(pastedContentInsert)) {
      const inserted: PasteRange[] = []
      tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
        if (toB > fromB) {
          inserted.push({ from: fromB, to: toB })
        }
      })
      return inserted
    }
    if (tr.annotation(Transaction.remote) && ranges.length > 0) {
      return touchesPaste(tr.changes, ranges)
        ? []
        : mapPasteRanges(ranges, tr.changes)
    }
    return []
  },
})

export const insertPastedContent = (
  view: EditorView,
  { latex, text }: PastedContent
) => {
  if (view.state.readOnly) {
    return {}
  }

  let formatted = false
  const paste = {
    ...view.state.changeByRange(range => {
      // avoid pasting formatted content into a math container
      if (ancestorNodeOfType(view.state, range.anchor, '$MathContainer')) {
        return {
          range: EditorSelection.cursor(range.from + text.length),
          changes: { from: range.from, to: range.to, insert: text },
        }
      }

      formatted = true
      return {
        range: EditorSelection.cursor(range.from + latex.length),
        changes: { from: range.from, to: range.to, insert: latex },
      }
    }),
    // A step of its own: the menu takes the pasted content back with "undo", which
    // must not take back what was typed just before it
    annotations: [isolateHistory.of('full'), pastedContentInsert.of(true)],
  }

  // Load what the links and tables need, such as hyperref, in the same step
  const packages = formatted
    ? neededPackageChanges(view.state.doc.toString(), latex)
    : []
  if (packages.length === 0) {
    return paste
  }
  const { changes, selection } = view.state.update(paste, { changes: packages })
  return { ...paste, changes, selection }
}

export const storePastedContent = (
  content: PastedContent,
  formatted: boolean
) => ({
  effects: pastedContentEffect.of({ content, formatted }),
})

const pastedContentTheme = EditorView.baseTheme({
  '.ol-cm-pasted-content-menu-toggle': {
    background: 'none',
    borderRadius: '8px',
    border: '1px solid rgb(125, 125, 125)',
    color: 'inherit',
    margin: '0 4px',
    opacity: '0.7',
    '&:hover': {
      opacity: '1',
    },
    '& .material-symbols': {
      verticalAlign: 'text-bottom',
    },
  },
  '.ol-cm-pasted-content-menu-popover': {
    backgroundColor: '#fff',
    maxWidth: 'unset',
    '& .popover-content': {
      padding: 0,
    },
    '& .popover-body': {
      color: 'inherit',
      padding: 0,
    },
    '& .popover-arrow::after': {
      borderBottomColor: '#fff',
    },
  },
  '&dark .ol-cm-pasted-content-menu-popover': {
    background: 'rgba(0, 0, 0)',
  },
  '.ol-cm-pasted-content-menu': {
    display: 'flex',
    flexDirection: 'column',
    boxSizing: 'border-box',
    fontSize: '14px',
    fontFamily: 'var(--font-sans)',
  },
  '.ol-cm-pasted-content-menu-item': {
    color: 'inherit',
    border: 'none',
    background: 'none',
    padding: '8px 16px',
    width: '100%',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    whiteSpace: 'nowrap',
    gap: '12px',
    '&[aria-disabled="true"]': {
      color: 'rgba(125, 125, 125, 0.5)',
    },
    '&:hover': {
      backgroundColor: 'rgba(125, 125, 125, 0.2)',
    },
    '& .material-symbols': {
      verticalAlign: 'middle',
    },
  },
  '.ol-cm-pasted-content-menu-item-label': {
    flex: 1,
    textAlign: 'left',
  },
  '.ol-cm-pasted-content-menu-item-shortcut': {
    textAlign: 'right',
  },
})

export const pastedContent = StateField.define<{
  content: PastedContent
  formatted: boolean
  selection: EditorSelection
} | null>({
  create() {
    return null
  },
  update(value, tr) {
    if (tr.state.readOnly) {
      return null
    }
    if (tr.docChanged) {
      if (value && tr.annotation(Transaction.remote)) {
        // somebody else's change only moves the menu if it left the pasted text alone
        value =
          tr.state.field(lastPastedRanges).length > 0
            ? { ...value, selection: value.selection.map(tr.changes) }
            : null
      } else {
        value = null
      }
    } else {
      for (const effect of tr.effects) {
        if (effect.is(pastedContentEffect)) {
          value =
            tr.state.field(lastPastedRanges).length > 0
              ? {
                  ...effect.value,
                  selection: tr.state.selection,
                }
              : null
        }
      }
    }

    return value
  },
  provide(field) {
    return [
      lastPastedRanges,
      EditorView.decorations.compute([field], state => {
        const value = state.field(field)

        if (!value) {
          return Decoration.none
        }

        const decorations: Range<Decoration>[] = []

        const { content, selection, formatted } = value
        decorations.push(
          Decoration.widget({
            widget: new PastedContentMenuWidget(content, formatted),
            side: 1,
          }).range(selection.main.to)
        )

        return Decoration.set(decorations, true)
      }),
      pastedContentTheme,
    ]
  },
})

class PastedContentMenuWidget extends WidgetType {
  constructor(
    private pastedContent: PastedContent,
    private formatted: boolean
  ) {
    super()
  }

  toDOM(view: EditorView) {
    const element = document.createElement('span')
    const root = createRoot(element)
    root.render(
      <SplitTestProvider>
        <PastedContentMenu
          insertPastedContent={this.insertPastedContent}
          view={view}
          formatted={this.formatted}
          pastedContent={this.pastedContent}
        />
      </SplitTestProvider>
    )
    return element
  }

  insertPastedContent(
    view: EditorView,
    pastedContent: PastedContent,
    formatted: boolean
  ) {
    if (view.state.readOnly || !undo(view)) {
      return
    }
    const prevDoc = view.state.doc
    view.dispatch(
      insertPastedContent(view, {
        latex: formatted ? pastedContent.latex : pastedContent.text,
        text: pastedContent.text,
      })
    )
    if (view.state.doc !== prevDoc) {
      view.dispatch(storePastedContent(pastedContent, formatted))
    }
    view.focus()
  }

  eq(widget: PastedContentMenuWidget) {
    return (
      widget.pastedContent === this.pastedContent &&
      widget.formatted === this.formatted
    )
  }
}
