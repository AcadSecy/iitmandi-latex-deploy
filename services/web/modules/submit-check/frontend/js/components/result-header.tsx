import { useTranslation } from 'react-i18next'
import { Check } from '@phosphor-icons/react'
import type { Summary } from '../findings'

const RADIUS = 27
const AROUND = 2 * Math.PI * RADIUS

/** The ring that fills as the checks become clear, and the result in words */
export default function ResultHeader({
  summary: { open, done, total, waiting },
  before,
  making,
}: {
  summary: Summary
  /** how many things were open the last time */
  before: number | null
  making: boolean
}) {
  const { t } = useTranslation()
  const count = open.length
  const isClear = count === 0 && !waiting
  const fewer = before == null ? 0 : before - count
  const title = count
    ? t('submit_check_open_title', { count })
    : isClear
      ? t('submit_check_clear_title')
      : t('submit_check_wait_title')
  const text = making
    ? t('submit_check_making')
    : count
      ? t('submit_check_open_text', { done, total })
      : isClear
        ? t('submit_check_clear_text', { total })
        : t('submit_check_wait_text', { done, total })

  return (
    <div className={`submit-check-result${isClear ? ' is-clear' : ''}`}>
      <div
        className="submit-check-ring"
        role="img"
        aria-label={t('submit_check_progress', { done, total })}
      >
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle className="track" cx="32" cy="32" r={RADIUS} />
          <circle
            className="bar"
            cx="32"
            cy="32"
            r={RADIUS}
            strokeDasharray={AROUND}
            strokeDashoffset={AROUND * (1 - done / Math.max(1, total))}
          />
        </svg>
        {isClear ? (
          <Check aria-hidden size={30} weight="bold" />
        ) : (
          <span aria-hidden="true">
            {done}
            <small>/{total}</small>
          </span>
        )}
      </div>
      <div role="status">
        <h3>{title}</h3>
        <p>
          {text}
          {fewer > 0 && count > 0 && (
            <strong> {t('submit_check_fewer', { count: fewer })}</strong>
          )}
        </p>
      </div>
    </div>
  )
}
