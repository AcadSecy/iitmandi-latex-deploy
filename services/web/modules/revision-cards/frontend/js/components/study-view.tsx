import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwise,
  CaretLeft,
  CaretRight,
  Check,
  Export,
  Shuffle,
  SlidersHorizontal,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import type { Notes } from '../cards'
import { boxOf, currentCard } from '../study'
import { useStudy } from '../use-study'
import CardChooser from './card-chooser'
import FlipCard from './flip-card'
import { LabelsContext } from './latex-content'
import ProgressRing from './progress-ring'
import RoundFinished from './round-finished'

/** One round through the cards, with its keys: Space, the arrows, 1 and 2 */
export default function StudyView({
  projectId,
  notes,
  name = '',
  onShowInNotes,
}: {
  projectId: string
  notes: Notes
  /** The name of the project */
  name?: string
  onShowInNotes: (file: string, line?: number) => void
}) {
  const { t } = useTranslation()
  const { study, round, byId, step, grade, begin, setShuffle, forget } =
    useStudy(projectId, notes.cards)
  const [choosing, setChoosing] = useState(round.open.length === 0)
  const [flipped, setFlipped] = useState(false)
  // where the next card comes from, and a new key for every card on show
  const [move, setMove] = useState({ count: 0, from: 'right' })
  const id = currentCard(round)
  const card = id === null ? undefined : byId.get(id)
  const total = round.open.length + round.known.length

  const goTo = useCallback((from: 'left' | 'right', change: () => void) => {
    setFlipped(false)
    setMove(({ count }) => ({ count: count + 1, from }))
    change()
  }, [])
  const next = useCallback(() => goTo('right', () => step(1)), [goTo, step])
  const previous = useCallback(() => goTo('left', () => step(-1)), [goTo, step])
  const answer = useCallback(
    (known: boolean) => goTo('right', () => grade(known)),
    [goTo, grade]
  )
  const flip = useCallback(() => setFlipped(flipped => !flipped), [])

  const showsCard = Boolean(card) && !choosing
  const actions = useRef({ next, previous, answer, flip, flipped })
  actions.current = { next, previous, answer, flip, flipped }

  useEffect(() => {
    if (!showsCard) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return
      const { target } = event
      const { next, previous, answer, flip, flipped } = actions.current
      const onControl =
        target instanceof Element &&
        target.closest('button, a, summary, input, select, textarea')
      if ((event.key === ' ' || event.key === 'Enter') && !onControl) flip()
      else if (event.key === 'ArrowRight') next()
      else if (event.key === 'ArrowLeft') previous()
      else if (event.key === '1' && flipped) answer(false)
      else if (event.key === '2' && flipped) answer(true)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [showsCard])

  const boxes = useMemo(() => {
    const counts = [0, 0, 0, 0, 0]
    for (const { id } of notes.cards) counts[boxOf(study.boxes, id) - 1]++
    return counts
  }, [notes.cards, study.boxes])

  if (choosing) {
    return (
      <CardChooser
        notes={notes}
        name={name}
        study={study}
        canGoBack={round.open.length > 0}
        onBack={() => setChoosing(false)}
        onForget={forget}
        onStart={settings => {
          setChoosing(false)
          goTo('right', () => begin(settings))
        }}
      />
    )
  }

  if (!card) {
    return (
      <RoundFinished
        round={round}
        boxes={boxes}
        onAgain={() => goTo('right', () => begin())}
        onMissed={() =>
          goTo('right', () => begin(study.settings, round.missed))
        }
        onChoose={() => setChoosing(true)}
      />
    )
  }

  return (
    <div className="revision-cards">
      <div className="revision-cards-bar">
        <ProgressRing done={round.known.length} total={total} />
        <div className="revision-cards-count" role="status">
          <strong>
            {t('revision_cards_known_of', { known: round.known.length, total })}
          </strong>
          <span>{t('revision_cards_to_go', { count: round.open.length })}</span>
        </div>
        <button
          type="button"
          className="revision-cards-tool"
          aria-label={t('revision_cards_shuffle')}
          title={t('revision_cards_shuffle')}
          aria-pressed={study.settings.shuffle}
          onClick={() =>
            goTo('right', () => setShuffle(!study.settings.shuffle))
          }
        >
          <Shuffle size={20} />
        </button>
        <button
          type="button"
          className="revision-cards-tool"
          aria-label={t('revision_cards_anki_title')}
          title={t('revision_cards_anki_title')}
          onClick={() => {
            setChoosing(true)
            // the cards that are saved are the chosen ones
            window.setTimeout(() =>
              document.getElementById('revision-cards-anki')?.focus()
            )
          }}
        >
          <Export size={20} />
        </button>
        <OLButton
          variant="secondary"
          size="sm"
          leadingIcon={<SlidersHorizontal size={18} aria-hidden />}
          onClick={() => setChoosing(true)}
        >
          {t('revision_cards_choose')}
        </OLButton>
      </div>

      <div className="revision-cards-stage">
        <LabelsContext.Provider value={notes.labels}>
          <FlipCard
            key={move.count}
            card={card}
            macros={notes.macros[card.document]}
            box={boxOf(study.boxes, card.id)}
            flipped={flipped}
            comesFrom={move.from}
            cardsBehind={Math.min(2, round.open.length - 1)}
            onFlip={flip}
            onShowInNotes={() => onShowInNotes(card.path, card.line)}
          />
        </LabelsContext.Provider>
      </div>

      <div className="revision-cards-controls">
        <button
          type="button"
          className="revision-cards-tool"
          aria-label={t('revision_cards_previous')}
          title={t('revision_cards_previous')}
          disabled={round.open.length < 2}
          onClick={previous}
        >
          <CaretLeft size={22} />
        </button>
        {flipped ? (
          <>
            <OLButton
              variant="secondary"
              size="lg"
              leadingIcon={<ArrowCounterClockwise size={20} aria-hidden />}
              onClick={() => answer(false)}
            >
              {t('revision_cards_again')}
            </OLButton>
            <OLButton
              variant="primary"
              size="lg"
              leadingIcon={<Check size={20} weight="bold" aria-hidden />}
              onClick={() => answer(true)}
            >
              {t('revision_cards_know')}
            </OLButton>
          </>
        ) : (
          <OLButton variant="primary" size="lg" onClick={flip}>
            {t('revision_cards_show_answer')}
          </OLButton>
        )}
        <button
          type="button"
          className="revision-cards-tool"
          aria-label={t('revision_cards_next')}
          title={t('revision_cards_next')}
          disabled={round.open.length < 2}
          onClick={next}
        >
          <CaretRight size={22} />
        </button>
      </div>

      <p className="revision-cards-keys">
        <span>
          <kbd>{t('revision_cards_key_space')}</kbd>
          {t('revision_cards_key_flip')}
        </span>
        <span>
          <kbd>←</kbd>
          <kbd>→</kbd>
          {t('revision_cards_key_move')}
        </span>
        <span>
          <kbd>1</kbd>
          {t('revision_cards_again')}
        </span>
        <span>
          <kbd>2</kbd>
          {t('revision_cards_know')}
        </span>
      </p>
    </div>
  )
}
