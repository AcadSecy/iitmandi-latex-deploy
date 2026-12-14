import { createContext, useContext, useEffect, useMemo } from 'react'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import type PDFJSWrapper from '../util/pdf-js-wrapper'

// 'single': one page after another.
// 'two-pages': facing pages side by side, as in a printed book.
export type PdfSpreadMode = 'single' | 'two-pages'

type PdfSpreadModeContextValue = {
  spreadMode: PdfSpreadMode
  setSpreadMode: (spreadMode: PdfSpreadMode) => void
}

// Lets the PDF view menu read and change the page layout of its viewer
export const PdfSpreadModeContext = createContext<
  PdfSpreadModeContextValue | undefined
>(undefined)

export function usePdfSpreadModeContext() {
  return useContext(PdfSpreadModeContext)
}

// The page layout chosen for a project, stored in localStorage like the zoom
// level, and applied to the viewer.
export default function usePdfSpreadMode(
  pdfJsWrapper: PDFJSWrapper | null | undefined,
  projectId: string
): PdfSpreadModeContextValue {
  const [spreadMode, setSpreadMode] = usePersistedState<PdfSpreadMode>(
    `pdf-viewer-spread-mode:${projectId}`,
    'single'
  )

  useEffect(() => {
    if (!pdfJsWrapper) {
      return
    }

    const applySpreadMode = () => {
      // while presenting, slides stay one at a time even after a recompile;
      // presentation mode puts the chosen layout back when it ends
      const fullscreenElement = document.fullscreenElement
      if (
        fullscreenElement &&
        fullscreenElement === pdfJsWrapper.container.parentNode
      ) {
        return
      }
      pdfJsWrapper.setTwoPageSpreads(spreadMode === 'two-pages')
    }

    applySpreadMode()

    // pdf.js goes back to single pages each time it loads a document (after
    // every compile), so apply the choice again once the new pages exist
    pdfJsWrapper.eventBus.on('pagesinit', applySpreadMode)

    return () => {
      pdfJsWrapper.eventBus.off('pagesinit', applySpreadMode)
    }
  }, [pdfJsWrapper, spreadMode])

  return useMemo(
    () => ({ spreadMode, setSpreadMode }),
    [spreadMode, setSpreadMode]
  )
}
