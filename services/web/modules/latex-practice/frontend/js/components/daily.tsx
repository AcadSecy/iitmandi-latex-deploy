import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { FORMULAS } from '../content/formulas'
import { formulaName } from '../content/texts'
import {
  clock,
  DAILY_COUNT,
  dailyFormulas,
  dailyGrid,
  dayNumber,
  MAX_MARKS,
  secondsToNextDay,
} from '../daily'
import { currentStreak, dailyResult, isDailyDone, Progress } from '../progress'
import FormulaPlay from './formula-play'
import ShareText from './share-text'

/** The time until the next five, such as 5 h 12 min */
function NextDay() {
  const { t } = useTranslation()
  const [seconds, setSeconds] = useState(() => secondsToNextDay(new Date()))
  useEffect(() => {
    const timer = window.setInterval(
      () => setSeconds(secondsToNextDay(new Date())),
      20000
    )
    return () => window.clearInterval(timer)
  }, [])
  const minutes = Math.ceil(seconds / 60)
  return (
    <p>
      {t('latex_practice_next_daily', {
        hours: Math.floor(minutes / 60),
        minutes: minutes % 60,
      })}
    </p>
  )
}

export default function Daily({
  date,
  progress,
  onMarks,
  onCheer,
}: {
  /** The day that is played, also when midnight passes meanwhile */
  date: string
  progress: Progress
  onMarks: (formulaId: string, marks: number, seconds: number) => void
  onCheer: () => void
}) {
  const { t } = useTranslation()
  const formulas = useMemo(() => dailyFormulas(date, FORMULAS), [date])
  const result = dailyResult(progress, date)
  const [at, setAt] = useState(result.marks.length)
  const startedRef = useRef(Date.now())
  const wasDoneRef = useRef(isDailyDone(result))

  if (at >= DAILY_COUNT) {
    const points = result.marks.reduce((sum, marks) => sum + marks, 0)
    const text = [
      t('latex_practice_daily_share', {
        day: dayNumber(date),
        points,
        total: DAILY_COUNT * MAX_MARKS,
        time: clock(result.seconds),
      }),
      dailyGrid(result.marks),
      window.location.origin,
    ].join('\n')
    return (
      <div className="latex-practice-end">
        <h3 tabIndex={-1} ref={element => element?.focus()}>
          {points === DAILY_COUNT * MAX_MARKS
            ? t('latex_practice_daily_perfect')
            : t('latex_practice_daily_done')}
        </h3>
        <ShareText text={text} />
        <p className="latex-practice-streak-line">
          {t('latex_practice_streak', {
            days: currentStreak(progress, date),
          })}
        </p>
        <NextDay />
        <details className="latex-practice-skipped">
          <summary>{t('latex_practice_daily_answers')}</summary>
          <ul>
            {formulas.map(formula => (
              <li key={formula.id}>
                <span>{formulaName(t, formula)}</span>
                <code>{formula.tex}</code>
              </li>
            ))}
          </ul>
        </details>
      </div>
    )
  }

  const formula = formulas[at]
  const record = (marks: number) =>
    onMarks(formula.id, marks, (Date.now() - startedRef.current) / 1000)
  const goOn = () => {
    startedRef.current = Date.now()
    if (at === DAILY_COUNT - 1 && !wasDoneRef.current) onCheer()
    setAt(at + 1)
  }

  return (
    <FormulaPlay
      formula={formula}
      onSolved={record}
      onSkip={() => {
        record(0)
        goOn()
      }}
      onNext={goOn}
      nextLabel={
        at === DAILY_COUNT - 1
          ? t('latex_practice_see_result')
          : t('latex_practice_next')
      }
      top={
        <div className="latex-practice-dots">
          <span className="visually-hidden">
            {t('latex_practice_formula_of', {
              number: at + 1,
              total: DAILY_COUNT,
            })}
          </span>
          {formulas.map(({ id }, i) => (
            <span
              key={id}
              aria-hidden="true"
              className={classNames('latex-practice-dot', {
                'latex-practice-dot-done': result.marks[i] > 0,
                'latex-practice-dot-skipped': result.marks[i] === 0,
                'latex-practice-dot-now': i === at,
              })}
            />
          ))}
        </div>
      }
    />
  )
}
