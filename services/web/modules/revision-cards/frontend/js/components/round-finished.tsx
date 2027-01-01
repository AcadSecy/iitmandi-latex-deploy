import { CSSProperties, useEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import type { Round } from '../study'
import ProgressRing from './progress-ring'

const PIECES = 44

/** The end of a round: a small party, what was hard, and what comes next */
export default function RoundFinished({
  round,
  boxes,
  onAgain,
  onMissed,
  onChoose,
}: {
  round: Round
  /** How many cards of the notes are in each box */
  boxes: number[]
  onAgain: () => void
  onMissed: () => void
  onChoose: () => void
}) {
  const { t } = useTranslation()
  const title = useRef<HTMLHeadingElement>(null)
  const missed = round.missed.length
  const most = Math.max(...boxes, 1)

  useEffect(() => {
    title.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="revision-finished">
      <Confetti />
      <ProgressRing done={1} total={1} size={96} />
      <h3 ref={title} tabIndex={-1}>
        {missed === 0
          ? t('revision_cards_all_known')
          : t('revision_cards_finished')}
      </h3>
      <p>
        {t('revision_cards_finished_known', { count: round.known.length })}{' '}
        {missed > 0 && t('revision_cards_finished_missed', { count: missed })}
      </p>
      <div
        className="revision-boxes"
        role="group"
        aria-label={t('revision_cards_boxes')}
      >
        {boxes.map((count, index) => (
          <div key={index} className="revision-boxes-one">
            <span className="revision-boxes-count">{count}</span>
            <span
              className="revision-boxes-bar"
              style={{ height: `${(count / most) * 100}%` }}
            />
            <span className="revision-boxes-name">
              {index === 0
                ? t('revision_cards_box_first')
                : index === boxes.length - 1
                  ? t('revision_cards_box_last')
                  : index + 1}
            </span>
          </div>
        ))}
      </div>
      <p className="revision-cards-quiet">{t('revision_cards_boxes_help')}</p>
      <div className="revision-finished-actions">
        <OLButton variant="secondary" onClick={onChoose}>
          {t('revision_cards_choose')}
        </OLButton>
        {missed > 0 && (
          <OLButton variant="secondary" onClick={onMissed}>
            {t('revision_cards_practise_missed', { count: missed })}
          </OLButton>
        )}
        <OLButton variant="primary" onClick={onAgain}>
          {t('revision_cards_next_round')}
        </OLButton>
      </div>
    </div>
  )
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: PIECES }, (_, index) => ({
        '--x': `${Math.random() * 100}%`,
        '--drift': `${Math.random() * 120 - 60}px`,
        '--spin': `${Math.random() * 900 - 450}deg`,
        '--delay': `${Math.random() * 0.5}s`,
        '--time': `${1.6 + Math.random() * 1.4}s`,
        '--color': `var(--revision-color-${(index % 5) + 1})`,
      })),
    []
  )
  return (
    <div className="revision-confetti" aria-hidden="true">
      {pieces.map((style, index) => (
        <span key={index} style={style as CSSProperties} />
      ))}
    </div>
  )
}
