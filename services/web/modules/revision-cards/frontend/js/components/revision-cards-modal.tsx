import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowsIn, ArrowsOut, Copy } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import { useProjectContext } from '@/shared/context/project-context'
import { useNotes } from '../use-notes'
import StudyView from './study-view'
import '../../stylesheets/revision-cards.scss'

export type NotesDialogProps = {
  onClose: () => void
  /** Closes the dialog and opens a place in the project */
  onShowInNotes: (file: string, line?: number) => void
}

/** Cards made from the notes of the project, to learn them */
export default function RevisionCardsModal({
  onClose,
  onShowInNotes,
}: NotesDialogProps) {
  const { t } = useTranslation()
  const { projectId, name } = useProjectContext()
  const [state, reload] = useNotes()
  const [large, setLarge] = useState(false)
  const toggleLarge = useCallback(() => {
    setLarge(large => !large)
    // back to the card, so that Space turns it and not the window
    document
      .querySelector<HTMLElement>('.revision-card-side[aria-hidden="false"]')
      ?.focus()
  }, [])

  return (
    <OLModal
      show
      themed
      size={large ? undefined : 'lg'}
      onHide={onClose}
      id="revision-cards-modal"
      className="revision-cards-modal"
      // the whole window on a phone, or when asked for
      fullscreen={large ? true : 'sm-down'}
      returnFocusOnDeactivate={false}
      // the study view moves the focus to the card
      initialFocus={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('revision_cards')}</OLModalTitle>
        <span className="revision-cards-project">{name}</span>
        <button
          type="button"
          className="revision-cards-tool revision-cards-enlarge"
          aria-label={
            large
              ? t('revision_cards_leave_full_screen')
              : t('revision_cards_full_screen')
          }
          title={
            large
              ? t('revision_cards_leave_full_screen')
              : t('revision_cards_full_screen')
          }
          onClick={toggleLarge}
        >
          {large ? <ArrowsIn size={20} /> : <ArrowsOut size={20} />}
        </button>
      </OLModalHeader>
      <OLModalBody>
        {state.status === 'ready' && state.notes.cards.length > 0 ? (
          <StudyView
            projectId={projectId}
            notes={state.notes}
            name={name}
            onShowInNotes={onShowInNotes}
          />
        ) : state.status === 'ready' ? (
          <NoCards />
        ) : (
          <NotesNotReady failed={state.status === 'failed'} onRetry={reload} />
        )}
      </OLModalBody>
    </OLModal>
  )
}

export function NotesNotReady({
  failed,
  onRetry,
}: {
  failed: boolean
  onRetry: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="revision-cards-message" role="status">
      {failed ? (
        <>
          <p>{t('revision_cards_failed')}</p>
          <OLButton variant="secondary" onClick={onRetry}>
            {t('revision_cards_try_again')}
          </OLButton>
        </>
      ) : (
        <>
          <OLSpinner size="lg" />
          <p>{t('revision_cards_reading')}</p>
        </>
      )}
    </div>
  )
}

const SAMPLE = `\\begin{definition}[Prime number]
  A number $p > 1$ whose only divisors
  are $1$ and $p$.
\\end{definition}`

/** Shows how to write a definition so that it becomes a card */
function NoCards() {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  const copy = () =>
    navigator.clipboard?.writeText(SAMPLE).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    })
  return (
    <div className="revision-cards-none">
      <h3>{t('revision_cards_none')}</h3>
      <p>{t('revision_cards_none_help')}</p>
      <div className="revision-cards-sample">
        <pre>{SAMPLE}</pre>
        <span className="revision-cards-sample-arrow" aria-hidden="true">
          →
        </span>
        <div className="revision-cards-sample-card" data-kind="definition">
          <span className="revision-card-kind">
            {t('revision_cards_definition')}
          </span>
          <strong>Prime number</strong>
        </div>
      </div>
      <OLButton
        variant="secondary"
        onClick={copy}
        leadingIcon={<Copy size={18} aria-hidden />}
      >
        {copied ? t('copied') : t('revision_cards_copy_sample')}
      </OLButton>
      <p className="revision-cards-quiet">{t('revision_cards_none_more')}</p>
    </div>
  )
}
