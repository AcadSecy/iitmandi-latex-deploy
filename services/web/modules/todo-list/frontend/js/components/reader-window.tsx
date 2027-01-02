import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowClockwise } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import type { useReport } from '../use-report'
import '../../stylesheets/project-reader.scss'

/** The frame of a window that reads the whole project */
export default function ReaderWindow({
  id,
  title,
  reader,
  tabs,
  actions,
  onClose,
  children,
}: {
  id: string
  title: string
  reader: Pick<
    ReturnType<typeof useReport<unknown>>,
    'state' | 'busy' | 'message' | 'again' | 'takeBack'
  >
  /** between the title and the scrolling middle */
  tabs?: ReactNode
  /** in the foot, beside "Read again" and "Close" */
  actions?: ReactNode
  onClose: () => void
  children: () => ReactNode
}) {
  const { t } = useTranslation()
  const { state, busy, message, again, takeBack } = reader
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // the button that had the focus may be gone with its row
    if (!message) return
    const { activeElement } = document
    if (!activeElement || activeElement === document.body) {
      body.current?.focus({ preventScroll: true })
    }
  }, [message])

  return (
    <OLModal
      show
      themed
      size="lg"
      scrollable
      onHide={onClose}
      id={id}
      dialogClassName="project-reader-dialog"
      fullscreen="sm-down"
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{title}</OLModalTitle>
      </OLModalHeader>
      {state.status === 'ready' && tabs}
      <OLModalBody className="project-reader" tabIndex={-1}>
        <div tabIndex={-1} ref={body} className="project-reader-content">
          {message && (
            <div className="project-reader-news">
              <Notification
                type={message.type}
                content={message.text}
                ariaLive="polite"
                action={
                  message.done && (
                    <OLButton
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => takeBack(message.done!)}
                    >
                      {t('todo_list_undo')}
                    </OLButton>
                  )
                }
              />
            </div>
          )}
          {state.status === 'loading' ? (
            <div className="project-reader-message">
              <LoadingSpinner loadingText={t('todo_list_reading')} />
            </div>
          ) : state.status === 'failed' ? (
            <div className="project-reader-message" role="status">
              <p>{t('todo_list_failed')}</p>
              <OLButton variant="secondary" onClick={again}>
                {t('todo_list_again')}
              </OLButton>
            </div>
          ) : (
            children()
          )}
        </div>
      </OLModalBody>
      <OLModalFooter className="project-reader-foot">
        <OLButton
          variant="link"
          leadingIcon={<ArrowClockwise aria-hidden />}
          disabled={state.status === 'loading' || busy}
          onClick={again}
        >
          {t('todo_list_again')}
        </OLButton>
        <span className="project-reader-actions">
          {state.status === 'ready' && actions}
          <OLButton variant="secondary" onClick={onClose}>
            {t('close')}
          </OLButton>
        </span>
      </OLModalFooter>
    </OLModal>
  )
}

export function PlaceButton({
  place,
  onOpen,
  full = false,
}: {
  place: Place
  onOpen: (place: Place) => void
  /** whether to show the folder too */
  full?: boolean
}) {
  const { t } = useTranslation()
  const { path, line } = place
  return (
    <button
      type="button"
      className="project-reader-place"
      title={t('todo_list_open', { place: path, line })}
      onClick={() => onOpen(place)}
    >
      {full ? path : path.split('/').at(-1)}:{line}
    </button>
  )
}

/** Nothing to show, or nothing left to do */
export function EmptyState({
  icon,
  title,
  text,
  children,
}: {
  icon?: ReactNode
  title: string
  text: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="project-reader-message" role="status">
      {icon}
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </div>
  )
}
