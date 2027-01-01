import { StateEffect, StateField, type EditorState } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  showPanel,
  type PanelConstructor,
} from '@codemirror/view'
import type { Range } from './speakable'

type Reading = {
  /** What is read, moved along when somebody types */
  range: Range
  /** The sentence being read */
  sentence: Range | null
  /** Whether the text has changed since the sentences were made */
  changed: boolean
  panel: PanelConstructor
}

const startReading = StateEffect.define<Reading | null>()
const markSentence = StateEffect.define<Range | null>()
const textIsRead = StateEffect.define<null>()

const sentenceMark = Decoration.mark({ class: 'ol-cm-read-aloud' })

const readingField = StateField.define<Reading | null>({
  create: () => null,
  update(reading, tr) {
    if (reading && tr.docChanged) {
      const { range, sentence } = reading
      reading = {
        ...reading,
        changed: true,
        range: {
          from: tr.changes.mapPos(range.from, -1),
          to: tr.changes.mapPos(range.to, 1),
        },
        sentence: sentence && {
          from: tr.changes.mapPos(sentence.from, 1),
          to: tr.changes.mapPos(sentence.to, -1),
        },
      }
    }
    for (const effect of tr.effects) {
      if (effect.is(startReading)) reading = effect.value
      if (reading && effect.is(markSentence)) {
        reading = { ...reading, sentence: effect.value }
      }
      if (reading && effect.is(textIsRead)) {
        reading = { ...reading, changed: false }
      }
    }
    return reading
  },
  provide: field => [
    EditorView.decorations.from(field, reading =>
      reading?.sentence && reading.sentence.from < reading.sentence.to
        ? Decoration.set(
            sentenceMark.range(reading.sentence.from, reading.sentence.to)
          )
        : Decoration.none
    ),
    showPanel.from(field, reading => reading?.panel ?? null),
  ],
})

/** Undefined once another file is open: that replaces the whole state */
export const currentReading = (state: EditorState) =>
  state.field(readingField, false)

/** Puts the player below the text and begins to follow changes in the range */
export function beginReading(view: EditorView, range: Range, dom: HTMLElement) {
  if (currentReading(view.state) === undefined) {
    view.dispatch({ effects: StateEffect.appendConfig.of(readingField) })
  }
  const panel = () => ({ dom })
  view.dispatch({
    effects: startReading.of({ range, sentence: null, changed: false, panel }),
  })
}

export function endReading(view: EditorView) {
  if (currentReading(view.state)) {
    view.dispatch({ effects: startReading.of(null) })
  }
}

export function sentencesAreFresh(view: EditorView) {
  view.dispatch({ effects: textIsRead.of(null) })
}

/**
 * Marks the sentence. The text scrolls along, but not while the student looks
 * at another place.
 */
export function showSentence(
  view: EditorView,
  sentence: Range | null,
  byHand: boolean
) {
  const reading = currentReading(view.state)
  if (!reading) return
  if (!sentence) {
    view.dispatch({ effects: markSentence.of(null) })
    return
  }
  const size = view.state.doc.length
  const to = Math.min(sentence.to, size)
  const from = Math.min(sentence.from, to)
  const follow =
    byHand || !reading.sentence || isInView(view, reading.sentence.from)
  view.dispatch({
    effects: [
      markSentence.of({ from, to }),
      ...(follow && !(isInView(view, from) && isInView(view, to))
        ? [EditorView.scrollIntoView(from, { y: 'start', yMargin: 80 })]
        : []),
    ],
  })
}

function isInView(view: EditorView, position: number) {
  const place = view.coordsAtPos(Math.min(position, view.state.doc.length))
  const box = view.scrollDOM.getBoundingClientRect()
  return Boolean(place && place.top >= box.top && place.bottom <= box.bottom)
}
