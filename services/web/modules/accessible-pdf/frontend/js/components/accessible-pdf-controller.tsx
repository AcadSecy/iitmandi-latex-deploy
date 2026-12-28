import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EditorView } from '@codemirror/view'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { focusAfterDialog } from '@/features/source-editor/utils/focus-after-dialog'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import {
  DOCUMENT_METADATA_LINE,
  documentMetadataInsertion,
} from '../document-metadata'

export const INSERT_ACCESSIBLE_PDF_COMMAND = 'insert-accessible-pdf'

type Outcome = 'present' | 'no-documentclass' | 'beamer' | 'failed'

/**
 * Rendered inside the editor: "Insert > Accessible PDF" (and the command
 * palette) explains tagged PDFs and adds the \DocumentMetadata line at the
 * top of the main document. When another file is open, the main document is
 * opened first and the line is added once the editor shows it.
 */
function AccessiblePdfController() {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const { trackedWrite } = usePermissionsContext()
  const { view: layoutView } = useLayoutContext()
  const { project } = useProjectContext()
  const { openDocWithId } = useEditorManagerContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  // Set while the main document opens, so that the line is added to it once
  const pendingRef = useRef(false)

  const rootDocId = project?.rootDocId
  const canAdd = layoutView === 'editor' && trackedWrite

  const addTo = useCallback((target: EditorView) => {
    const result = documentMetadataInsertion(target.state.doc.toString())
    if (result.status !== 'insert') {
      setOutcome(result.status)
      return
    }
    const { change } = result
    target.dispatch({
      changes: change,
      selection: { anchor: change.from + change.insert.length - 1 },
      effects: EditorView.scrollIntoView(change.from, { y: 'start' }),
      userEvent: 'input.accessible-pdf',
    })
    setShow(false)
    focusAfterDialog(target)
  }, [])

  const add = useCallback(async () => {
    setOutcome(null)
    // Without a main document set, the open file is the one to change
    if (!rootDocId || currentDocumentId === rootDocId) {
      addTo(view)
      return
    }
    pendingRef.current = true
    setBusy(true)
    try {
      // line 1: show the top of the document, where the line goes, once the
      // editor has restored the scroll position it had there
      const doc = await openDocWithId(rootDocId, { gotoLine: 1 })
      if (!doc) {
        throw new Error('main document not found')
      }
    } catch (error) {
      debugConsole.error(error)
      if (pendingRef.current) {
        pendingRef.current = false
        setBusy(false)
        setOutcome('failed')
      }
    }
  }, [addTo, currentDocumentId, openDocWithId, rootDocId, view])

  // Once the editor is attached to the main document, add the line there
  useEffect(() => {
    if (
      !pendingRef.current ||
      !currentDocument ||
      currentDocument.doc_id !== rootDocId
    ) {
      return
    }
    let timer: number | undefined
    const addWhenAttached = () => {
      // after the editor has finished setting up the document
      timer = window.setTimeout(() => {
        const target = currentDocument.cm6?.view
        if (!pendingRef.current || !target) {
          return
        }
        pendingRef.current = false
        setBusy(false)
        addTo(target)
      })
    }
    if (currentDocument.cm6) {
      addWhenAttached()
    } else {
      currentDocument.on('cm6:attach', addWhenAttached)
    }
    return () => {
      currentDocument.off('cm6:attach', addWhenAttached)
      window.clearTimeout(timer)
    }
  }, [currentDocument, rootDocId, addTo])

  const open = useCallback(() => {
    setOutcome(null)
    setShow(true)
  }, [])

  const hide = useCallback(() => {
    pendingRef.current = false
    setBusy(false)
    setShow(false)
    focusAfterDialog(view)
  }, [view])

  useCommandProvider(() => {
    if (!canAdd) return
    return [
      {
        id: INSERT_ACCESSIBLE_PDF_COMMAND,
        label: t('accessible_pdf_command'),
        menuLabel: t('accessible_pdf'),
        handler: open,
      },
    ]
  }, [canAdd, open, t])

  if (!show) return null

  const message = {
    present: t('accessible_pdf_already_present'),
    'no-documentclass': t('accessible_pdf_no_documentclass'),
    beamer: t('accessible_pdf_beamer'),
    failed: t('accessible_pdf_failed'),
  }

  return (
    <OLModal show onHide={hide} returnFocusOnDeactivate={false}>
      <OLModalHeader>
        <OLModalTitle>{t('accessible_pdf')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {outcome && (
          <div className="notification-list">
            <Notification
              type={outcome === 'failed' ? 'error' : 'info'}
              content={message[outcome]}
            />
          </div>
        )}
        <p>{t('accessible_pdf_explanation')}</p>
        <pre className="text-wrap">
          <code>{DOCUMENT_METADATA_LINE}</code>
        </pre>
        <p className="text-muted mb-0">{t('accessible_pdf_tips')}</p>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={hide}>
          {outcome ? t('close') : t('cancel')}
        </OLButton>
        {!outcome && (
          <OLButton
            variant="primary"
            onClick={add}
            disabled={busy}
            isLoading={busy}
          >
            {t('accessible_pdf_add')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

export default AccessiblePdfController
