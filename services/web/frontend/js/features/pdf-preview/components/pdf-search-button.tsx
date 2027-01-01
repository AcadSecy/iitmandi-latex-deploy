import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLTooltip from '@/shared/components/ol/ol-tooltip'
import OLButton from '@/shared/components/ol/ol-button'
import { isMac } from '@/shared/utils/os'

export default function PdfSearchButton({
  open,
  barId,
  onToggle,
}: {
  open: boolean
  barId?: string
  onToggle: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <OLTooltip
      id={`${id}-tooltip`}
      description={
        <>
          <div>{t('pdf_search_open')}</div>
          <div>{isMac ? '⌘F' : 'Ctrl+F'}</div>
        </>
      }
      overlayProps={{ placement: 'bottom' }}
    >
      <OLButton
        variant="ghost"
        className="pdf-toolbar-btn pdfjs-toolbar-button pdf-search-toggle"
        active={open}
        onClick={onToggle}
        aria-label={t('pdf_search_open')}
        aria-expanded={open}
        aria-controls={open ? barId : undefined}
      >
        <MaterialIcon type="search" />
      </OLButton>
    </OLTooltip>
  )
}
