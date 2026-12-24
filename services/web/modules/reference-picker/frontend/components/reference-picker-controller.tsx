import React, { useCallback, useEffect, useRef, useState } from 'react'
import ReferencePickerModal from './reference-picker-modal'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { isolateHistory } from '@codemirror/commands'
import { getBibkeyArgumentNode } from '@/features/source-editor/utils/tree-operations/ancestors'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { openPickerIfInCite } from '../extensions/reference-picker-keybinding'
import { useReindexOnBibChange } from './reindex-on-bib-change'
import type {
  ModalInsertion,
  InsertionTarget,
} from '../../../slash-insert/frontend/completions/transactions'

export default function ReferencePickerController() {
  const { view } = useEditorViewContext()
  useReindexOnBibChange()

  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<number | null>(null)
  const [to, setTo] = useState<number | null>(null)
  const [braceFrom, setBraceFrom] = useState<number | null>(null)
  const [braceTo, setBraceTo] = useState<number | null>(null)
  const [initialKeys, setInitialKeys] = useState<string[]>([])
  const insertFromCompletion = useRef<ModalInsertion>()

  const onClose = useCallback(() => {
    insertFromCompletion.current?.cancel()
    insertFromCompletion.current = undefined
    setOpen(false)
    if (view) focusAfterDialog(view)
  }, [view])

  const onApply = useCallback(
    (selectedKeys: string[]) => {
      if (!view) return

      if (from == null || to == null) {
        if (view.state.readOnly) return
        const pos = view.state.selection.main.from
        const cite = `\\cite{${selectedKeys.join(', ')}}`
        view.dispatch({
          changes: { from: pos, insert: cite },
          // With no key chosen, leave the cursor between the braces
          selection: { anchor: pos + cite.length - (selectedKeys.length ? 0 : 1) },
          annotations: isolateHistory.of('full'),
        })
        return
      }

      const apply = (target: InsertionTarget) => {
        if (target.state.readOnly) return
        const doc = target.state.doc
        const bFrom = braceFrom ?? from
        const bTo = braceTo ?? to

        let insertCore = selectedKeys.join(', ')

        // Expand over spaces/tabs and commas around selection
        let start = from
        let end = to
        while (start > bFrom && /[ \t,]/.test(doc.sliceString(start - 1, start))) start--
        while (end < bTo && /[ \t,]/.test(doc.sliceString(end, end + 1))) end++

        let prefix = ''
        let suffix = ''
        if (start > bFrom && doc.sliceString(start - 1, start) !== '\n') prefix = ', '
        if (end < bTo && insertCore) suffix = ', '

        const insert = prefix + insertCore + suffix

        // Compute cursor position after inserted tokens
        const cursorPos = start + prefix.length + insertCore.length + (end === bTo ? 0 : 1)

        target.dispatch({
          changes: { from: start, to: end, insert },
          selection: { anchor: cursorPos },
        })
      }
      if (insertFromCompletion.current) {
        insertFromCompletion.current(apply)
      } else {
        apply(view)
      }
    },
    [view, from, to, braceFrom, braceTo]
  )

  useEffect(() => {
    const handler = (evt: CustomEvent) => {
      const detail = evt.detail || {}
      insertFromCompletion.current?.cancel()
      insertFromCompletion.current = detail.insert

      if (detail.insertFrom == null) {
        if (!view) return
        const { from, to } = view.state.selection.main
        const keys = getBibkeyArgumentNode(view.state, from)
        if (keys && from > keys.from && from < keys.to) {
          // A selection that runs out of the \cite would not open the picker
          if (to >= keys.to) view.dispatch({ selection: { anchor: from } })
          openPickerIfInCite(view)
          return
        }
        setFrom(null)
        setTo(null)
        setBraceFrom(null)
        setBraceTo(null)
        setInitialKeys([])
      } else {
        setFrom(detail.insertFrom)
        setTo(detail.insertTo)
        setBraceFrom(detail.braceFrom ?? detail.insertFrom)
        setBraceTo(detail.braceTo ?? detail.insertTo)
        setInitialKeys(detail.selectedTokens || [])
      }

      setOpen(true)
    }

    window.addEventListener('reference:openPicker', handler as EventListener)
    return () => window.removeEventListener('reference:openPicker', handler as EventListener)
  }, [view])

  return (
    <ReferencePickerModal
      show={open}
      onClose={onClose}
      onApply={onApply}
      initialKeys={initialKeys}
    />
  )
}
