import { StateField, StateEffect, Text } from '@codemirror/state'
import { EditorView, Decoration, DecorationSet } from '@codemirror/view'
import { addLearnedWordEffect } from './learned-words'
import { Word } from './spellchecker'
import { setSpellCheckLanguageEffect } from '@/features/source-editor/extensions/spelling/index'

export const addMisspelledWords = StateEffect.define<Word[]>()
export const clearMisspelledLines = StateEffect.define<number[]>()

const removeMarksOnLines = (
  marks: DecorationSet,
  doc: Text,
  lineNumbers: Iterable<number>,
  add?: ReturnType<typeof createMark>[]
) => {
  const ranges: { from: number; to: number }[] = []
  const seen = new Set<number>()
  for (const lineNumber of lineNumbers) {
    if (lineNumber < 1 || lineNumber > doc.lines || seen.has(lineNumber))
      continue
    seen.add(lineNumber)
    const { from, to } = doc.line(lineNumber)
    ranges.push({ from, to })
  }
  if (!ranges.length && !add?.length) return marks
  // Distinct lines from doc.line() never overlap; sort by start for a linear filter scan
  ranges.sort((a, b) => a.from - b.from)
  let i = 0
  return marks.update({
    filter(from, to) {
      while (i < ranges.length && ranges[i].to <= from) i++
      return !(i < ranges.length && ranges[i].from < to)
    },
    add,
    sort: true,
  })
}

const createMark = (word: Word) => {
  return Decoration.mark({
    class: 'ol-cm-spelling-error',
    word,
  }).range(word.from, word.to)
}

/*
 * State for misspelled words, the results of a
 * spellcheck request. Misspelled words are marked
 * with a red wavy underline.
 */
export const misspelledWordsField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none
  },
  update(marks, transaction) {
    if (transaction.docChanged) {
      // Remove any marks whose text has just been edited
      marks = marks.update({
        filter(from, to) {
          return !transaction.changes.touchesRange(from, to)
        },
      })
    }

    marks = marks.map(transaction.changes)

    for (const effect of transaction.effects) {
      if (effect.is(clearMisspelledLines)) {
        marks = removeMarksOnLines(marks, transaction.state.doc, effect.value)
      } else if (effect.is(addMisspelledWords)) {
        marks = removeMarksOnLines(
          marks,
          transaction.state.doc,
          effect.value.map(word => word.lineNumber),
          effect.value.map(word => createMark(word))
        )
      } else if (effect.is(addLearnedWordEffect)) {
        const word = effect.value
        // Remove existing marks matching the text of a supplied word
        marks = marks.update({
          filter(_from, _to, mark) {
            return (
              mark.spec.word.text !== word &&
              mark.spec.word.text !== capitaliseWord(word)
            )
          },
        })
      } else if (effect.is(setSpellCheckLanguageEffect)) {
        marks = Decoration.none
      }
    }
    return marks
  },
  provide: field => {
    return EditorView.decorations.from(field)
  },
})

const capitaliseWord = (word: string) =>
  word.charAt(0).toUpperCase() + word.substring(1)
