import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ErrorBoundary } from 'react-error-boundary'
import { captureException } from '@/infrastructure/error-reporter'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import type { ToolName } from '../tool-switch'

/**
 * Keeps the editor when the dialog can't be loaded (after an update of the
 * site, or without a connection) or fails: only the dialog goes away.
 */
export default function DialogGuard({
  tool,
  title,
  children,
  onClose,
}: {
  tool: ToolName
  /** The name of the dialog, as its title shows it */
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <ErrorBoundary
      onError={error => {
        captureException(error, { tags: { handler: tool } })
      }}
      fallbackRender={() => (
        <OLModal show themed onHide={onClose} id={`${tool}-failed`}>
          <OLModalHeader>
            <OLModalTitle>{title}</OLModalTitle>
          </OLModalHeader>
          <OLModalBody>{t('toolbox_dialog_failed')}</OLModalBody>
          <OLModalFooter>
            <OLButton variant="primary" onClick={onClose}>
              {t('close')}
            </OLButton>
          </OLModalFooter>
        </OLModal>
      )}
    >
      {children}
    </ErrorBoundary>
  )
}
