import { ReactNode, useEffect, useRef } from 'react'
import { CheckCircle } from '@phosphor-icons/react'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import OLButton from '@/shared/components/ol/ol-button'
import '../../stylesheets/new-file.scss'

/** What was made and what comes next. Opens the file when the tree has it. */
export function NewFileMade({
  path,
  title,
  children,
}: {
  path: string
  title: string
  children: ReactNode
}) {
  const { findEntityByPath } = useFileTreePathContext()
  const { openDocWithId } = useEditorManagerContext()
  const found = findEntityByPath(path)
  const id = found?.type === 'doc' ? found.entity._id : null
  const opened = useRef(false)
  useEffect(() => {
    if (!id || opened.current) return
    opened.current = true
    openDocWithId(id)
  }, [id, openDocWithId])
  return (
    <div className="new-file-made" role="status">
      <CheckCircle size={48} weight="duotone" aria-hidden />
      <h3>{title}</h3>
      <ul>{children}</ul>
    </div>
  )
}

export function NewFileButtons({
  path,
  closeLabel,
  compileLabel,
  onClose,
}: {
  path: string
  closeLabel: string
  compileLabel: string
  onClose: () => void
}) {
  const { startCompile, compiling } = useDetachCompileContext()
  const { findEntityByPath } = useFileTreePathContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const found = findEntityByPath(path)
  // the compile takes the open file, so that one has to be the new one
  const isOpen =
    found?.type === 'doc' &&
    found.entity._id === currentDocumentId &&
    currentDocument?.doc_id === currentDocumentId
  return (
    <>
      <OLButton variant="secondary" onClick={onClose}>
        {closeLabel}
      </OLButton>
      <OLButton
        variant="primary"
        disabled={!isOpen || compiling}
        onClick={() => {
          startCompile()
          onClose()
        }}
      >
        {compileLabel}
      </OLButton>
    </>
  )
}
