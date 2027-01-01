import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { Lightning, Timer } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { Formula, FORMULAS } from '../content/formulas'
import { formulaName } from '../content/texts'
import { clock } from '../daily'
import type { Progress } from '../progress'
import {
  multiplier,
  SPRINT_SECONDS,
  sprintOrder,
  sprintPoints,
} from '../sprint'
import FormulaPlay from './formula-play'
import ShareText from './share-text'

/** How long the usual spelling stays before the next formula comes */
const LOOK_AT_ANSWER = 1100

type Run = {
  order: Formula[]
  at: number
  points: number
  combo: number
  bestCombo: number
  solved: number
  skipped: Formula[]
  /** The points of the last formula, shown beside the sum */
  gained: number
  ends: number
}

const newRun = (): Run => ({
  order: sprintOrder(FORMULAS, Math.random),
  at: 0,
  points: 0,
  combo: 0,
  bestCombo: 0,
  solved: 0,
  skipped: [],
  gained: 0,
  ends: Date.now() + SPRINT_SECONDS * 1000,
})

export default function Sprint({
  progress,
  onSolved,
  onFinished,
}: {
  progress: Progress
  onSolved: (formulaId: string) => void
  onFinished: (points: number, combo: number, isBest: boolean) => void
}) {
  const { t } = useTranslation()
  const [run, setRun] = useState<Run | null>(null)
  const [left, setLeft] = useState(SPRINT_SECONDS)
  const [over, setOver] = useState<{ isBest: boolean } | null>(null)
  const nextTimer = useRef<number>()
  const finish = useRef(() => {})
  finish.current = () => {
    if (!run || over) return
    window.clearTimeout(nextTimer.current)
    const isBest = run.points > progress.sprint.best
    setOver({ isBest })
    onFinished(run.points, run.bestCombo, isBest)
  }

  const ends = over ? undefined : run?.ends
  useEffect(() => {
    if (!ends) return
    const tick = () => {
      const seconds = Math.max(0, (ends - Date.now()) / 1000)
      setLeft(seconds)
      if (seconds === 0) finish.current()
    }
    tick()
    const timer = window.setInterval(tick, 200)
    return () => window.clearInterval(timer)
  }, [ends])
  useEffect(() => () => window.clearTimeout(nextTimer.current), [])

  const start = () => {
    setOver(null)
    setLeft(SPRINT_SECONDS)
    setRun(newRun())
  }

  if (!run) {
    return (
      <div className="latex-practice-end">
        <Lightning
          size={64}
          weight="duotone"
          className="latex-practice-end-icon latex-practice-icon-sprint"
        />
        <h3>{t('latex_practice_sprint_ready')}</h3>
        <ul className="latex-practice-rules">
          <li>{t('latex_practice_sprint_rule_points')}</li>
          <li>{t('latex_practice_sprint_rule_combo')}</li>
          <li>{t('latex_practice_sprint_rule_skip')}</li>
        </ul>
        {progress.sprint.best > 0 && (
          <p>
            {t('latex_practice_best_score', { points: progress.sprint.best })}
          </p>
        )}
        <OLButton variant="primary" size="lg" onClick={start}>
          {t('latex_practice_start')}
        </OLButton>
      </div>
    )
  }

  if (over) {
    const text = [
      t('latex_practice_sprint_share', {
        points: run.points,
        solved: run.solved,
        combo: run.bestCombo,
      }),
      window.location.origin,
    ].join('\n')
    return (
      <div className="latex-practice-end">
        <div className="latex-practice-score">{run.points}</div>
        <h3 tabIndex={-1} ref={element => element?.focus()}>
          {over.isBest && run.points > 0
            ? t('latex_practice_new_best')
            : t('latex_practice_time_over')}
        </h3>
        <p>
          {t('latex_practice_sprint_result', {
            solved: run.solved,
            combo: run.bestCombo,
          })}
        </p>
        {run.skipped.length > 0 && (
          <details className="latex-practice-skipped">
            <summary>{t('latex_practice_skipped')}</summary>
            <ul>
              {run.skipped.map(formula => (
                <li key={formula.id}>
                  <span>{formulaName(t, formula)}</span>
                  <code>{formula.tex}</code>
                </li>
              ))}
            </ul>
          </details>
        )}
        <ShareText text={text} />
        <OLButton variant="secondary" onClick={start}>
          {t('latex_practice_again')}
        </OLButton>
      </div>
    )
  }

  const formula = run.order[run.at % run.order.length]
  const goOn = () => {
    window.clearTimeout(nextTimer.current)
    setRun(run => run && { ...run, at: run.at + 1 })
  }

  return (
    <FormulaPlay
      formula={formula}
      withHelp={false}
      onSolved={() => {
        onSolved(formula.id)
        setRun(run => {
          if (!run) return run
          const gained = sprintPoints(formula.difficulty, run.combo)
          const combo = run.combo + 1
          return {
            ...run,
            gained,
            points: run.points + gained,
            combo,
            bestCombo: Math.max(run.bestCombo, combo),
            solved: run.solved + 1,
          }
        })
        nextTimer.current = window.setTimeout(goOn, LOOK_AT_ANSWER)
      }}
      onSkip={() => {
        setRun(
          run => run && { ...run, combo: 0, skipped: [...run.skipped, formula] }
        )
        goOn()
      }}
      onNext={goOn}
      nextLabel={t('latex_practice_next')}
      top={
        <div className="latex-practice-hud">
          <span
            className={classNames('latex-practice-time', {
              'latex-practice-time-short': left <= 15,
            })}
            role="timer"
          >
            <Timer size={20} aria-hidden="true" />
            {clock(Math.ceil(left))}
          </span>
          <span className="latex-practice-time-bar" aria-hidden="true">
            <span style={{ transform: `scaleX(${left / SPRINT_SECONDS})` }} />
          </span>
          {multiplier(run.combo) > 1 && (
            <span
              className="latex-practice-combo"
              title={t('latex_practice_in_a_row', { combo: run.combo })}
            >
              ×{multiplier(run.combo)}
            </span>
          )}
          <span className="latex-practice-points">
            {t('latex_practice_points', { points: run.points })}
            {run.gained > 0 && (
              <span
                key={run.solved}
                className="latex-practice-gained"
                aria-hidden="true"
              >
                +{run.gained}
              </span>
            )}
          </span>
        </div>
      }
    />
  )
}
