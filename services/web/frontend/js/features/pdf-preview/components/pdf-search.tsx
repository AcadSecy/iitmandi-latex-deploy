import { useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useLayoutContext } from '@/shared/context/layout-context'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import type PdfSearchEngine from '../util/pdf-search'
import { isFindShortcut } from '../util/pdf-search-shortcut'
import PdfSearchBar from './pdf-search-bar'

type PdfSearchProps = {
  id: string
  search: PdfSearchEngine
  pdfJsWrapper: PDFJSWrapper
  /** 0 when closed; a new number puts the cursor into the open bar again */
  opening: number
  onOpen: () => void
  onClose: () => void
}

/** "Find in the PDF": the command, and the bar over the PDF while it is open */
export default function PdfSearch({
  id,
  search,
  pdfJsWrapper,
  opening,
  onOpen,
  onClose,
}: PdfSearchProps) {
  const { t } = useTranslation()
  const { view, pdfLayout, mobilePane, detachRole, setView } =
    useLayoutContext()
  const { showLogs, setShowLogs } = useCompileContext()
  // one thing at a time: on a phone always, or by the layout that was chosen
  const onePane = Boolean(mobilePane) || pdfLayout === 'flat'
  const pdfHidden = onePane && view !== 'pdf'
  const onlyPdf = detachRole === 'detached' || (onePane && view === 'pdf')

  const open = useCallback(() => {
    if (pdfHidden) {
      setView('pdf')
    }
    if (showLogs) {
      setShowLogs(false)
    }
    onOpen()
  }, [onOpen, pdfHidden, setShowLogs, setView, showLogs])

  useCommandProvider(
    () => [{ id: 'find-in-pdf', label: t('pdf_search_open'), handler: open }],
    [open, t]
  )

  // with nothing but the PDF on the screen, the shortcut needs no click first
  useEffect(() => {
    if (!onlyPdf) {
      return
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.target === document.body && isFindShortcut(event)) {
        event.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onlyPdf, open])

  const close = useCallback(() => {
    onClose()
    pdfJsWrapper.container.focus({ preventScroll: true })
  }, [onClose, pdfJsWrapper])

  if (!opening) {
    return null
  }
  return (
    <div className="pdf-search-place">
      <PdfSearchBar id={id} search={search} opening={opening} onClose={close} />
    </div>
  )
}
