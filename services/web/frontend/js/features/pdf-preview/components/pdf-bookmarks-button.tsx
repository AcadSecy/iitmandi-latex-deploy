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
  panelId?: string
  open?: boolean
  onToggle?: () => void
  onClose?: () => void
}

// Opens and closes the bookmarks panel, which lies over the left of the PDF
export default function PdfBookmarksButton({
  pdfJsWrapper,
  panelId: externalPanelId,
  open: controlledOpen,
  onToggle,
  onClose,
}: PdfBookmarksButtonProps) {
  const { t } = useTranslation()
  const generatedPanelId = useId()
  const panelId = externalPanelId ?? generatedPanelId
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : uncontrolledOpen

  const toggle = useCallback(() => {
    if (onToggle) {
      onToggle()
    } else {
      setUncontrolledOpen(value => !value)
    }
  }, [onToggle])

  const close = useCallback(() => {
    if (onClose) {
      onClose()
    } else {
      setUncontrolledOpen(false)
    }
    buttonRef.current?.focus()
  }, [onClose])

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
