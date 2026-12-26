import {
  ChangeDesc,
  SelectionRange,
  StateEffect,
  StateField,
  TransactionSpec,
} from '@codemirror/state'
import {
  Decoration,
  type DecorationSet,
  EditorView,
  type PluginValue,
  ViewPlugin,
  WidgetType,
} from '@codemirror/view'
import {
  AnyOperation,
  Change,
  DeleteOperation,
} from '../../../../../types/change'
import { debugConsole } from '@/utils/debugging'
import {
  isCommentOperation,
  isDeleteOperation,
  isInsertOperation,
  visibleTextLength,
} from '@/utils/operations'
import { Ranges } from '@/features/review-panel/context/ranges-context'
import { Threads } from '@/features/review-panel/context/threads-context'

type RangesData = {
  ranges: Ranges
  threads: Threads
}

const updateRangesEffect = StateEffect.define<RangesData>()
const highlightRangesEffect = StateEffect.define<AnyOperation>()
const clearHighlightRangesEffect = StateEffect.define<AnyOperation>()

export const updateRanges = (data: RangesData): TransactionSpec => {
  return {
    effects: updateRangesEffect.of(data),
  }
}
export const highlightRanges = (op: AnyOperation): TransactionSpec => {
  return {
    effects: highlightRangesEffect.of(op),
  }
}
export const clearHighlightRanges = (op: AnyOperation): TransactionSpec => {
  return {
    effects: clearHighlightRangesEffect.of(op),
  }
}

export const rangesDataField = StateField.define<RangesData | null>({
  create() {
    return null
  },
  update(rangesData, tr) {
    for (const effect of tr.effects) {
      if (effect.is(updateRangesEffect)) {
        return effect.value
      }
    }
    return rangesData
  },
})

/**
 * A custom extension that initialises the change manager, passes any updates to it,
 * and produces decorations for tracked changes and comments.
 */
export const ranges = () => [
  rangesDataField,
  // handle viewportChanged updates
  ViewPlugin.define(() => {
    let timer: number | undefined

    return {
      update(update) {
        if (update.viewportChanged) {
          if (timer !== undefined) {
            window.clearTimeout(timer)
          }

          timer = window.setTimeout(() => {
            timer = undefined
            dispatchEvent(new Event('editor:viewport-changed'))
          }, 25)
        }
      },
      destroy() {
        if (timer !== undefined) {
          window.clearTimeout(timer)
          timer = undefined
        }
      },
    }
  }),

  // draw change decorations
  ViewPlugin.define<
    PluginValue & {
      decorations: DecorationSet
    }
  >(
    () => {
      return {
        decorations: Decoration.none,
        update(update) {
          for (const transaction of update.transactions) {
            this.decorations = this.decorations.map(transaction.changes)

            for (const effect of transaction.effects) {
              if (effect.is(updateRangesEffect)) {
                this.decorations = buildChangeDecorations(
                  effect.value,
                  transaction.newDoc.length
                )
              } else if (
                effect.is(highlightRangesEffect) &&
                isDeleteOperation(effect.value)
              ) {
                this.decorations = updateDeleteWidgetHighlight(
                  this.decorations,
                  widget =>
                    widget.change.op.p === effect.value.p &&
                    widget.highlightType !== 'focus',
                  'highlight'
                )
              } else if (
                effect.is(clearHighlightRangesEffect) &&
                isDeleteOperation(effect.value)
              ) {
                this.decorations = updateDeleteWidgetHighlight(
                  this.decorations,
                  widget =>
                    widget.change.op.p === effect.value.p &&
                    widget.highlightType !== 'focus',
                  null
                )
              }
            }

            if (transaction.selection) {
              this.decorations = syncDeleteWidgetFocus(
                this.decorations,
                transaction.newSelection.main
              )
            }
          }
        },
      }
    },
    {
      decorations: value => value.decorations,
    }
  ),

  // draw highlight decorations
  ViewPlugin.define<
    PluginValue & {
      decorations: DecorationSet
    }
  >(
    () => {
      return {
        decorations: Decoration.none,
        update(update) {
          for (const transaction of update.transactions) {
            this.decorations = this.decorations.map(transaction.changes)

            for (const effect of transaction.effects) {
              if (effect.is(highlightRangesEffect)) {
                this.decorations = buildHighlightDecorations(
                  'ol-cm-change-highlight',
                  effect.value,
                  transaction.newDoc.length
                )
              } else if (effect.is(clearHighlightRangesEffect)) {
                this.decorations = Decoration.none
              }
            }
          }
        },
      }
    },
    {
      decorations: value => value.decorations,
    }
  ),

  // draw focus decorations
  ViewPlugin.define<
    PluginValue & {
      decorations: DecorationSet
    }
  >(
    view => {
      // The ranges are read again a moment after the text changes. Until then,
      // move their positions along with the text.
      let changesSince: ChangeDesc | null = null

      return {
        decorations: Decoration.none,
        update(update) {
          for (const { docChanged, changes, effects } of update.transactions) {
            if (effects.some(effect => effect.is(updateRangesEffect))) {
              changesSince = null
            } else if (docChanged) {
              changesSince = changesSince
                ? changesSince.composeDesc(changes.desc)
                : changes.desc
            }
          }

          if (
            !update.transactions.some(
              tr =>
                tr.selection ||
                tr.effects.some(effect => effect.is(updateRangesEffect))
            )
          ) {
            this.decorations = this.decorations.map(update.changes)
            return
          }

          this.decorations = Decoration.none
          const rangesData = view.state.field(rangesDataField)

          if (!rangesData?.ranges) {
            return
          }
          const { changes, comments } = rangesData.ranges
          const { main } = update.state.selection
          const applyFocus = (op: AnyOperation) => {
            let from = op.p
            let to = op.p + visibleTextLength(op)
            if (changesSince) {
              if (to > changesSince.length) {
                return false
              }
              from = changesSince.mapPos(from, 1)
              to = Math.max(from, changesSince.mapPos(to, -1))
            }
            if (!isDeleteOperation(op) && from === to) {
              return false
            }
            if (main.to >= from && main.from <= to) {
              if (!isDeleteOperation(op)) {
                this.decorations = buildHighlightDecorations(
                  'ol-cm-change-focus',
                  op,
                  update.state.doc.length,
                  { from, to }
                )
              }
              return true
            }
            return false
          }

          let matched = false
          for (const { op } of changes) {
            if (applyFocus(op)) {
              matched = true
              break
            }
          }
          if (!matched && rangesData.threads) {
            for (const { op } of comments) {
              if (
                op.t &&
                rangesData.threads[op.t] &&
                !rangesData.threads[op.t].resolved &&
                applyFocus(op)
              ) {
                break
              }
            }
          }
        },
      }
    },
    {
      decorations: value => value.decorations,
    }
  ),

  // styles for change decorations
  trackChangesTheme,
]

const isWithin = (position: number, range: SelectionRange) =>
  range.from <= position && range.to >= position

const buildChangeDecorations = (data: RangesData, docLength: number) => {
  if (!data.ranges) {
    return Decoration.none
  }

  const changes = [...data.ranges.changes, ...data.ranges.comments]

  const decorations = []

  for (const change of changes) {
    try {
      decorations.push(
        ...createChangeRange(change, data).filter(({ to }) => to <= docLength)
      )
    } catch (error) {
      // ignore invalid changes
      debugConsole.debug('invalid change position', error)
    }
  }

  return Decoration.set(decorations, true)
}

const replaceDeleteWidgetHighlights = (
  decorations: DecorationSet,
  widgetsToReplace: Map<
    ChangeDeletedWidget,
    { position: number; highlightType: 'focus' | 'highlight' | null }
  >
) => {
  if (widgetsToReplace.size === 0) {
    return decorations
  }

  return decorations.update({
    sort: true,
    filter: (from, to, decoration) => {
      return !widgetsToReplace.has(decoration.spec?.widget)
    },
    add: [...widgetsToReplace].map(
      ([{ change }, { position, highlightType }]) =>
        Decoration.widget({
          widget: new ChangeDeletedWidget(change, highlightType),
          side: 1,
          opType: 'd',
          id: change.id,
          metadata: change.metadata,
        }).range(position, position)
    ),
  })
}

const syncDeleteWidgetFocus = (
  decorations: DecorationSet,
  selection: SelectionRange
) => {
  if (decorations === Decoration.none) {
    return decorations
  }
  const widgetsToReplace = new Map<
    ChangeDeletedWidget,
    { position: number; highlightType: 'focus' | 'highlight' | null }
  >()
  const cursor = decorations.iter()
  while (cursor.value) {
    const widget = cursor.value.spec?.widget
    if (widget instanceof ChangeDeletedWidget) {
      const nextHighlight = isWithin(cursor.from, selection) ? 'focus' : null
      if ((widget.highlightType ?? null) !== nextHighlight) {
        widgetsToReplace.set(widget, {
          position: cursor.from,
          highlightType: nextHighlight,
        })
      }
    }
    cursor.next()
  }
  return replaceDeleteWidgetHighlights(decorations, widgetsToReplace)
}

const updateDeleteWidgetHighlight = (
  decorations: DecorationSet,
  predicate: (widget: ChangeDeletedWidget, position: number) => boolean,
  highlightType?: 'focus' | 'highlight' | null
) => {
  if (decorations === Decoration.none) {
    return decorations
  }
  const target = highlightType ?? null
  // where each widget is now: its change may still have an older position
  const widgetsToReplace = new Map<
    ChangeDeletedWidget,
    { position: number; highlightType: 'focus' | 'highlight' | null }
  >()
  const cursor = decorations.iter()
  while (cursor.value) {
    const widget = cursor.value.spec?.widget
    if (
      widget instanceof ChangeDeletedWidget &&
      (widget.highlightType ?? null) !== target &&
      predicate(widget, cursor.from)
    ) {
      widgetsToReplace.set(widget, {
        position: cursor.from,
        highlightType: target,
      })
    }
    cursor.next()
  }

  return replaceDeleteWidgetHighlights(decorations, widgetsToReplace)
}

const buildHighlightDecorations = (
  className: string,
  op: AnyOperation,
  docLength: number,
  range?: { from: number; to: number }
) => {
  if (isDeleteOperation(op)) {
    // delete indicators are handled in change decorations
    return Decoration.none
  }

  const opLength = isInsertOperation(op) ? op.i.length : op.c.length
  const opType = isInsertOperation(op) ? 'i' : 'c'

  const { from, to } = range ?? { from: op.p, to: op.p + opLength }

  // the positions of the change may be older than the document
  if (from === to || to > docLength) {
    return Decoration.none
  }

  return Decoration.set(
    Decoration.mark({
      class: `${className} ${className}-${opType}`,
    }).range(from, to),
    true
  )
}

class ChangeDeletedWidget extends WidgetType {
  constructor(
    public change: Change<DeleteOperation>,
    public highlightType: 'highlight' | 'focus' | null = null
  ) {
    super()
  }

  toDOM() {
    const widget = document.createElement('span')
    widget.classList.add('ol-cm-change')
    widget.classList.add('ol-cm-change-d')
    if (this.highlightType) {
      widget.classList.add(`ol-cm-change-d-${this.highlightType}`)
    }
    return widget
  }

  eq(old: ChangeDeletedWidget) {
    return old.highlightType === this.highlightType
  }
}

const createChangeRange = (change: Change, data: RangesData) => {
  const { id, metadata, op } = change

  const from = op.p

  if (isDeleteOperation(op)) {
    const opType = 'd'

    const changeWidget = Decoration.widget({
      widget: new ChangeDeletedWidget(change as Change<DeleteOperation>),
      side: 1,
      opType,
      id,
      metadata,
    })

    return [changeWidget.range(from, from)]
  }

  const _isCommentOperation = isCommentOperation(op)

  if (_isCommentOperation) {
    const thread = data.threads[op.t]
    if (!thread || thread.resolved) {
      return []
    }
  }

  const opType = _isCommentOperation ? 'c' : 'i'
  const changedText = _isCommentOperation ? op.c : op.i
  const to = from + changedText.length

  // Mark decorations must not be empty
  if (from === to) {
    return []
  }

  const changeMark = Decoration.mark({
    tagName: 'span',
    class: `ol-cm-change ol-cm-change-${opType}`,
    opType,
    id,
    metadata,
  })

  return [changeMark.range(from, to)]
}

const trackChangesTheme = EditorView.baseTheme({
  '.ol-cm-change-i, .ol-cm-change-highlight-i, .ol-cm-change-focus-i': {
    backgroundColor: 'rgba(44, 142, 48, 0.30)',
  },
  '&light .ol-cm-change-c, &light .ol-cm-change-highlight-c, &light .ol-cm-change-focus-c':
    {
      backgroundColor: 'rgba(243, 177, 17, 0.30)',
    },
  '&dark .ol-cm-change-c, &dark .ol-cm-change-highlight-c, &dark .ol-cm-change-focus-c':
    {
      backgroundColor: 'rgba(194, 93, 11, 0.15)',
    },
  '.ol-cm-change-focus .ol-cm-change': {
    backgroundColor: 'transparent',
  },
  '.ol-cm-change': {
    padding: 'var(--half-leading, 0) 0',
  },
  '.ol-cm-change-highlight': {
    padding: 'var(--half-leading, 0) 0',
  },
  '.ol-cm-change-focus': {
    padding: 'var(--half-leading, 0) 0',
  },
  '&light .ol-cm-change-d': {
    borderLeft: '2px dotted #c5060b',
    marginLeft: '-1px',
  },
  '&dark .ol-cm-change-d': {
    borderLeft: '2px dotted #c5060b',
    marginLeft: '-1px',
  },
  '&light .ol-cm-change-d-highlight': {
    borderLeft: '3px solid #c5060b',
    marginLeft: '-2px',
  },
  '&dark .ol-cm-change-d-highlight': {
    borderLeft: '3px solid #c5060b',
    marginLeft: '-2px',
  },
})
