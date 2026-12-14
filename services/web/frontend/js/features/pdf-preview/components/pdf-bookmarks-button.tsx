import { useCallback, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import OLButton from '@/shared/components/ol/ol-button'
import type PDFJSWrapper from '../util/pdf-js-wrapper'
import PdfBookmarksPanel from './pdf-bookmarks-panel'

type PdfBookmarksButtonProps = {
  pdfJsWrapper: PDFJSWrapper
}

// Opens and closes the bookmarks panel, which lies over the left of the PDF
export default function PdfBookmarksButton({
  pdfJsWrapper,
}: PdfBookmarksButtonProps) {
  const { t } = useTranslation()
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  const toggle = useCallback(() => setOpen(value => !value), [])

  const close = useCallback(() => {
    setOpen(false)
    buttonRef.current?.focus()
  }, [])

  // the element that holds the PDF's scroll container
  const viewerElement = pdfJsWrapper.container.parentElement

  return (
    <>
      <OLTooltip
        id={`${panelId}-tooltip`}
        description={t('pdf_bookmarks')}
        overlayProps={{ placement: 'bottom' }}
      >
        <OLButton
          ref={buttonRef}
          variant="ghost"
          className="pdf-toolbar-btn pdfjs-toolbar-button pdf-bookmarks-toggle"
          active={open}
          onClick={toggle}
          aria-label={t('pdf_bookmarks')}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
        >
          <MaterialIcon type="bookmarks" />
        </OLButton>
      </OLTooltip>
      {open &&
        viewerElement &&
        createPortal(
          <PdfBookmarksPanel
            id={panelId}
            pdfJsWrapper={pdfJsWrapper}
            onClose={close}
          />,
          viewerElement
        )}
    </>
  )
}
