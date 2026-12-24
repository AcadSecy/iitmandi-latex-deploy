import {
  Annotation,
  ChangeSpec,
  EditorState,
  Extension,
  Transaction,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { showUnsupportedCharacterToast } from '../components/unsupported-character-toast'

// Match NUL, complete UTF-16 surrogate pairs (non-BMP characters such as emoji)
// as a single unit, and any remaining lone surrogates.
const BAD_CHARS_REGEXP = /\0|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g

const unsupportedCharacterFilteredAnnotation = Annotation.define<boolean>()

/** Documents can't hold NUL or characters outside the BMP, such as emoji */
export const removeUnsupportedCharacters = (text: string) =>
  text.replaceAll(BAD_CHARS_REGEXP, '')

/**
 * Removes characters outside the BMP and NUL bytes from local edits before they
 * reach the document, history, or realtime sync, and notifies the user once per
 * editor instance.
 */
export const filterCharacters = (): Extension => {
  let hasShownToast = false

  const filter = EditorState.transactionFilter.of(tr => {
    if (tr.docChanged && !tr.annotation(Transaction.remote)) {
      const changes: ChangeSpec[] = []

      tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
        const text = inserted.toString()
        // Delete only the unsupported spans so selections inside surrounding
        // inserted text stay aligned with the surviving characters.
        for (const match of text.matchAll(BAD_CHARS_REGEXP)) {
          const index = match.index ?? 0
          changes.push({
            from: fromB + index,
            to: fromB + index + match[0].length,
            insert: '',
          })
        }
      })

      if (changes.length) {
        const isHistoryReplay = tr.isUserEvent('undo') || tr.isUserEvent('redo')
        return [
          tr,
          {
            changes,
            sequential: true,
            annotations: isHistoryReplay
              ? undefined
              : unsupportedCharacterFilteredAnnotation.of(true),
          },
        ]
      }
    }

    return tr
  })

  const notify = EditorView.updateListener.of(update => {
    if (hasShownToast) {
      return
    }
    if (
      update.transactions.some(tr =>
        tr.annotation(unsupportedCharacterFilteredAnnotation)
      )
    ) {
      hasShownToast = true
      showUnsupportedCharacterToast()
    }
  })

  return [filter, notify]
}
