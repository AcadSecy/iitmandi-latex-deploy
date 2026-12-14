import { RefObject, useLayoutEffect, useRef } from 'react'
import { ImperativePanelHandle } from 'react-resizable-panels'
import { useLayoutContext } from '@/shared/context/layout-context'

// Arranges the editor and PDF panels for the "PDF below editor" choice. The
// stacked arrangement uses its own panel ids and saved sizes, so the panel
// library loads the sizes last used for whichever arrangement is shown. Phones
// keep the side-by-side group, which their own layout presents.
export function usePdfBelowEditor({
  isMobile,
  pdfIsOpen,
  pdfPanelRef,
  onPdfPaneExpand,
  onPdfPaneCollapse,
}: {
  isMobile: boolean
  pdfIsOpen: boolean
  pdfPanelRef: RefObject<ImperativePanelHandle>
  onPdfPaneExpand: () => void
  onPdfPaneCollapse: () => void
}) {
  const { pdfBelowEditor, mobilePane } = useLayoutContext()
  const belowEditor = pdfBelowEditor && !isMobile
  const shownBelowEditor = useRef(belowEditor)

  // The sizes loaded for the other arrangement may have the PDF closed.
  // Ignore the panel callbacks they cause, then show or hide the PDF as
  // chosen. Runs after the panel group has loaded the sizes.
  useLayoutEffect(() => {
    if (shownBelowEditor.current === belowEditor) {
      return
    }
    shownBelowEditor.current = belowEditor
    const pdfPanel = pdfPanelRef.current
    if (pdfPanel && !isMobile && mobilePane === null) {
      if (pdfIsOpen) {
        pdfPanel.expand()
      } else {
        pdfPanel.collapse()
      }
    }
  }, [belowEditor, isMobile, mobilePane, pdfIsOpen, pdfPanelRef])

  const settled = () => shownBelowEditor.current === belowEditor
  const suffix = belowEditor ? '-below' : ''

  return {
    belowEditor,
    direction: belowEditor ? ('vertical' as const) : ('horizontal' as const),
    autoSaveId: `ide-redesign-editor-and-pdf-panel-group${suffix}`,
    editorPanelId: `ide-redesign-editor-panel${suffix}`,
    pdfPanelId: `ide-redesign-pdf-panel${suffix}`,
    onPdfPaneExpand: () => {
      if (settled()) {
        onPdfPaneExpand()
      }
    },
    onPdfPaneCollapse: () => {
      if (settled()) {
        onPdfPaneCollapse()
      }
    },
  }
}
