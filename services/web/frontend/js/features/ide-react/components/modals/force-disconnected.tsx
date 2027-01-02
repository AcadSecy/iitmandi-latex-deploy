import { useTranslation } from 'react-i18next'
import { memo, useEffect, useState } from 'react'
import { useConnectionContext } from '@/features/ide-react/context/connection-context'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useLocation } from '@/shared/hooks/use-location'

// show modal when editor is forcefully disconnected
function ForceDisconnected() {
  const { connectionState } = useConnectionContext()
  const { t } = useTranslation()
  const [secondsUntilRefresh, setSecondsUntilRefresh] = useState(0)
  const [show, setShow] = useState(false)
  const themed = useFeatureFlag('themed-modals')
  const location = useLocation()

  useEffect(() => {
    if (
      connectionState.forceDisconnected &&
      // out of sync has its own modal
      connectionState.error !== 'out-of-sync'
    ) {
      setShow(true)
    }
  }, [connectionState.forceDisconnected, connectionState.error])

  useEffect(() => {
    if (connectionState.forceDisconnected) {
      setSecondsUntilRefresh(connectionState.forcedDisconnectDelay)
    }
  }, [connectionState.forceDisconnected, connectionState.forcedDisconnectDelay])

  useEffect(() => {
    if (show) {
      const timer = window.setInterval(() => {
        setSecondsUntilRefresh(seconds => Math.max(0, seconds - 1))
      }, 1000)

      return () => {
        window.clearInterval(timer)
      }
    }
  }, [show])

  if (!show) {
    return null
  }

  // The real-time service turned the session away: it ended, another account
  // signed in on this browser, or the account lost access to the project.
  // This is not maintenance: say what happened.
  if (connectionState.error === 'not-logged-in') {
    return (
      <OLModal
        show
        onHide={() => {}}
        className="lock-editor-modal"
        backdrop={false}
        keyboard={false}
        themed={themed}
      >
        <OLModalHeader closeButton={false}>
          <OLModalTitle>{t('editor_session_ended')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>{t('editor_session_ended_detail')}</OLModalBody>
        <OLModalFooter>
          <OLButton variant="primary" onClick={() => location.reload()}>
            {t('reload_editor')}
          </OLButton>
        </OLModalFooter>
      </OLModal>
    )
  }

  if (connectionState.error === 'project-deleted') {
    return (
      <OLModal
        show
        onHide={() => {}}
        className="lock-editor-modal"
        backdrop={false}
        keyboard={false}
        themed={themed}
      >
        <OLModalHeader closeButton={false}>
          <OLModalTitle>{t('project_not_found_or_deleted')}</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>{t('editor_project_deleted_detail')}</OLModalBody>
        <OLModalFooter>
          <OLButton
            variant="primary"
            onClick={() => location.assign('/project')}
          >
            {t('back_to_your_projects')}
          </OLButton>
        </OLModalFooter>
      </OLModal>
    )
  }

  return (
    <OLModal
      show
      // It's not possible to hide this modal, but it's a required prop
      onHide={() => {}}
      className="lock-editor-modal"
      backdrop={false}
      keyboard={false}
      themed={themed}
    >
      <OLModalHeader closeButton={false}>
        <OLModalTitle>{t('please_wait')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {t('were_performing_maintenance', { seconds: secondsUntilRefresh })}
      </OLModalBody>
    </OLModal>
  )
}

export default memo(ForceDisconnected)
