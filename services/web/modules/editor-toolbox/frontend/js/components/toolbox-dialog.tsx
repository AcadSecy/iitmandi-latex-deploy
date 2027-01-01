import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import { remember } from '../memory'
import ToolboxContent from './toolbox-content'

// The toolbox where the rail does not show: on a phone and in focus mode
export default function ToolboxDialog({
  show,
  onHide,
  onRun,
  onExited,
}: {
  show: boolean
  onHide: () => void
  onRun: (run: () => void) => void
  onExited: () => void
}) {
  const { t } = useTranslation()

  useEffect(() => {
    if (show) remember({ opened: true })
  }, [show])

  return (
    <OLModal
      show={show}
      onHide={onHide}
      onExited={onExited}
      scrollable
      themed
      className="toolbox-dialog"
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <ToolboxContent onRun={onRun} />
      </OLModalBody>
    </OLModal>
  )
}
