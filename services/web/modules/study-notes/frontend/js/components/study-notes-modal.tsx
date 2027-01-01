import { KeyboardEvent, ReactNode, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Cards, NotePencil, Textbox } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import {
  NewFileButtons,
  NewFileMade,
} from '../../../../mail-merge/frontend/js/components/new-file'
import type { TabProps } from '../tab-props'
import { useProjectNotes } from '../use-project-notes'
import BlanksTab from './blanks-tab'
import CribTab from './crib-tab'
import LectureTab from './lecture-tab'
import '../../../../revision-cards/frontend/stylesheets/revision-cards.scss'
import '../../stylesheets/study-notes.scss'

const TABS = ['lecture', 'blanks', 'crib'] as const
type Tab = (typeof TABS)[number]

type Made = Parameters<TabProps['onMade']>[0]

export default function StudyNotesModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const [notes, again] = useProjectNotes()
  const [tab, setTab] = useState<Tab>('lecture')
  const [made, setMade] = useState<Made | null>(null)
  const [footer, setFooter] = useState<HTMLElement | null>(null)

  const tabs = {
    lecture: {
      name: t('study_notes_lecture'),
      icon: <NotePencil size={20} aria-hidden />,
    },
    blanks: {
      name: t('study_notes_blanks'),
      icon: <Textbox size={20} aria-hidden />,
    },
    crib: {
      name: t('study_notes_crib'),
      icon: <Cards size={20} aria-hidden />,
    },
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    const next = TABS[(TABS.indexOf(tab) + by + TABS.length) % TABS.length]
    setTab(next)
    document.getElementById(`study-notes-tab-${next}`)?.focus()
  }

  const isReady = notes.status === 'ready' && !made
  const actions = (content: ReactNode) =>
    footer && createPortal(content, footer)
  const props =
    notes.status === 'ready'
      ? { files: notes.files, main: notes.main, actions, onMade: setMade }
      : null

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="study-notes-modal"
      dialogClassName={made ? 'study-notes-dialog-small' : 'study-notes-dialog'}
      fullscreen="sm-down"
      scrollable
      backdrop={isReady ? 'static' : true}
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_study_notes')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="study-notes" tabIndex={-1}>
        {made ? (
          <NewFileMade path={made.path} title={made.title}>
            {made.notes}
          </NewFileMade>
        ) : props ? (
          <>
            <div
              className="study-notes-tabs"
              role="tablist"
              aria-label={t('toolbox_study_notes')}
            >
              {TABS.map(name => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`study-notes-tab-${name}`}
                  aria-selected={tab === name}
                  aria-controls="study-notes-panel"
                  tabIndex={tab === name ? 0 : -1}
                  onClick={() => setTab(name)}
                  onKeyDown={onKeyDown}
                >
                  {tabs[name].icon}
                  {tabs[name].name}
                </button>
              ))}
            </div>
            <div
              id="study-notes-panel"
              className="study-notes-panel"
              role="tabpanel"
              aria-labelledby={`study-notes-tab-${tab}`}
            >
              {tab === 'lecture' && <LectureTab {...props} />}
              {tab === 'blanks' && <BlanksTab {...props} />}
              {tab === 'crib' && <CribTab {...props} />}
            </div>
          </>
        ) : (
          <div className="study-notes-message" role="status">
            {notes.status === 'failed' ? (
              <>
                <p>{t('study_notes_failed')}</p>
                <OLButton variant="secondary" onClick={again}>
                  {t('study_notes_try_again')}
                </OLButton>
              </>
            ) : (
              <>
                <OLSpinner size="lg" />
                <p>{t('study_notes_reading')}</p>
              </>
            )}
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        {made ? (
          <NewFileButtons
            path={made.path}
            closeLabel={t('study_notes_to_text')}
            compileLabel={t('study_notes_compile')}
            onClose={onClose}
          />
        ) : (
          <>
            {/* on a phone the cross at the top is enough */}
            <div className="d-none d-sm-block">
              <OLButton variant="secondary" onClick={onClose}>
                {isReady ? t('cancel') : t('close')}
              </OLButton>
            </div>
            <div ref={setFooter} className="study-notes-actions" />
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
