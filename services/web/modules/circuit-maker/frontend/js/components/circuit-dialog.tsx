import { useState } from 'react'
import type { TextChange } from '../../../../insert-plot/frontend/js/block-insertion'
import { findCircuit } from '../circuit-code'
import { circuitInsertion } from '../insertion'
import CircuitModal from './circuit-modal'

/** Opens the circuit at the cursor, and turns the finished one into changes */
export default function CircuitDialog({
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
    return findCircuit(doc, cursor)
  })
  return (
    <CircuitModal
      opened={
        found?.circuit ? { circuit: found.circuit, frame: found.frame } : null
      }
      unreadable={found !== null && !found.circuit}
      hasPreamble={hasPreamble}
      onInsert={code => {
        const { doc, cursor } = readDocument()
        const result = circuitInsertion(doc, cursor, code, found)
        onInsert(result.changes, result.cursor)
      }}
      onCancel={onCancel}
    />
  )
}
