import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLButton from '@/shared/components/ol/ol-button'
import { useLayoutContext } from '../../../shared/context/layout-context'

function SwitchToPDFButton() {
  const { pdfLayout, setView, detachRole } = useLayoutContext()

  const { t } = useTranslation()

  if (detachRole) {
    return null
  }

  if (pdfLayout === 'sideBySide') {
    return null
  }

  function handleClick() {
    setView('pdf')
  }

  return (
    <OLButton
      className="switch-to-pdf-button"
      variant="secondary"
      size="sm"
      aria-label={t('switch_to_pdf')}
      onClick={handleClick}
    >
      <MaterialIcon type="picture_as_pdf" />
      <span className="switch-to-pdf-button-label">{t('switch_to_pdf')}</span>
    </OLButton>
  )
}

export default SwitchToPDFButton
