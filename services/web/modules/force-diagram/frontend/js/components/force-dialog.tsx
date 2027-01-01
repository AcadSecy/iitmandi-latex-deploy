import { useState } from 'react'
import type { TextChange } from '../../../../insert-plot/frontend/js/block-insertion'
import { findPicture } from '../read-code'
import { pictureInsertion } from '../insertion'
import ForceModal from './force-modal'

/** Opens the picture at the cursor, and turns the finished one into changes */
export default function ForceDialog({
  readDocument,
  hasPreamble,
  onInsert,
  onCancel,
}: {
  /** The document as it is now, and where the cursor is */
  readDocument: () => { doc: string; cursor: number }
  hasPreamble: boolean
  onInsert: (changes: TextChange[], cursor: number) => void
  onCancel: () => void
}) {
  const [found] = useState(() => {
    const { doc, cursor } = readDocument()
    return findPicture(doc, cursor)
  })
  return (
    <ForceModal
      opened={found?.items ? { items: found.items, frame: found.frame } : null}
      unreadable={found !== null && !found.items}
      hasPreamble={hasPreamble}
      onInsert={code => {
        const { doc, cursor } = readDocument()
        const result = pictureInsertion(doc, cursor, code, found)
        onInsert(result.changes, result.cursor)
      }}
      onCancel={onCancel}
    />
  )
}
