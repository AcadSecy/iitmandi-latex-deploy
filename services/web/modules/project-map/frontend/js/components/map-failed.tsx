import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import Notification from '@/shared/components/notification'
import OLButton from '@/shared/components/ol/ol-button'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'

export default function MapFailed({ onClose }: { onClose?: () => void }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(true)
  const close = () => {
    setOpen(false)
    onClose?.()
  }
  return (
    <OLModal show={open} onHide={close} id="project-map-failed">
      <OLModalHeader>
        <OLModalTitle>{t('project_map')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <Notification type="error" content={t('project_map_open_failed')} />
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={close}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
