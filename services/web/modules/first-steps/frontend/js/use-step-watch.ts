import { useCallback, useEffect, useRef, useState } from 'react'
import { isolateHistory } from '@codemirror/commands'
import { language } from '@codemirror/language'
import type { Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import {
  exampleChange,
  ExampleWords,
  isDone,
  Reading,
  readText,
  Step,
} from './steps'

/** How often to look whether somebody has stopped typing */
export const LOOK_EVERY = 600

export type Watched = {
  /** What the open file has; null when no LaTeX file is open */
  reading: Reading | null
  length: number
}

/**
 * Watches the open file while `step` is on show. It reads the text only after
 * a pause in the typing, and never on a key.
 */
export function useStepWatch(step: Step | null, onDone: (step: Step) => void) {
  const { view } = useEditorViewContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const [watched, setWatched] = useState<Watched>({ reading: null, length: 0 })
  const before = useRef<Reading | null>(null)
  const seen = useRef<Text | null>(null)
  const latest = useRef({ view, currentDocument, currentDocumentId, onDone })
  latest.current = { view, currentDocument, currentDocumentId, onDone }

  const look = useCallback(() => {
    const { view, currentDocument, currentDocumentId } = latest.current
    const isOpen = Boolean(
      view?.dom.isConnected && view.state.facet(language)?.name === 'latex'
    )
    if (!view || !isOpen) {
      before.current = null
      setWatched({ reading: null, length: 0 })
      return
    }
    const text = view.state.doc.toString()
    // between two files the editor still shows the one before
    if (
      currentDocument?.doc_id !== currentDocumentId ||
      currentDocument?.getSnapshot() !== text
    ) {
      return
    }
    seen.current = view.state.doc
    const now = readText(text)
    setWatched({ reading: now, length: text.length })
    if (!before.current) before.current = now
    else if (step && isDone(step, before.current, now)) {
      latest.current.onDone(step)
    }
  }, [step])

  // Each step, and each file, begins with the text as it is then
  useEffect(() => {
    before.current = null
    seen.current = null
    look()
    let last = latest.current.view?.state.doc
    const timer = window.setInterval(() => {
      const doc = latest.current.view?.state.doc
      const isQuiet = doc === last
      last = doc
      if (!before.current || (isQuiet && doc !== seen.current)) look()
    }, LOOK_EVERY)
    return () => window.clearInterval(timer)
  }, [look, view, currentDocumentId])

  /** Puts the example of the step in, as one step of Undo */
  const putExample = useCallback(
    (words: ExampleWords) => {
      const { view, currentDocument } = latest.current
      if (!step || !view || view.state.readOnly) return false
      look()
      const text = view.state.doc.toString()
      if (!before.current || currentDocument?.getSnapshot() !== text) {
        return false
      }
      const { changes, cursor } = exampleChange(
        step,
        text,
        view.state.selection.main.to,
        words
      )
      view.dispatch({
        changes,
        selection: { anchor: cursor },
        effects: EditorView.scrollIntoView(cursor, { y: 'center' }),
        userEvent: 'input.first-steps',
        annotations: isolateHistory.of('full'),
      })
      look()
      return true
    },
    [look, step]
  )

  return { ...watched, putExample }
}
