import { useTranslation } from 'react-i18next'
import type { WordKind } from '../count-sections'
import { lastDays, type Day } from '../progress'
import { useShown } from '../use-shown'

export default function LastDays({
  days,
  today,
  kinds,
  firstCount,
}: {
  days: Day[]
  today: string
  kinds: WordKind[]
  firstCount: boolean
}) {
  const { t } = useTranslation()
  const shown = useShown()
  const last = lastDays(days, today, kinds)
  const most = Math.max(1, ...last.map(({ added }) => added ?? 0))
  const added = last.at(-1)!.added ?? 0

  const describe = (day: string, added: number | null) => {
    const date = shown.date(day)
    if (added === null) return t('section_words_day_none', { date })
    const words = { date, words: shown.number(Math.abs(added)) }
    return added < 0
      ? t('section_words_day_removed', words)
      : t('section_words_day', words)
  }

  return (
    <section className="section-words-days">
      <p className="section-words-added">
        <strong>{shown.number(Math.abs(added))}</strong>{' '}
        {added < 0
          ? t('section_words_today_removed')
          : t('section_words_today')}
      </p>
      <ol aria-label={t('section_words_last_days')}>
        {last.map(({ day, added }) => {
          const text = describe(day, added)
          const kind =
            added === null ? 'is-unknown' : added <= 0 ? 'is-none' : ''
          return (
            <li key={day} title={text}>
              <span className="visually-hidden">{text}</span>
              <span
                aria-hidden
                className={`section-words-day ${kind} ${day === today ? 'is-today' : ''}`}
                style={
                  added && added > 0
                    ? { height: `${Math.max(8, (added / most) * 100)}%` }
                    : undefined
                }
              />
            </li>
          )
        })}
      </ol>
      <div className="section-words-axis" aria-hidden>
        <span>{shown.date(last[0].day)}</span>
        <span>{t('section_words_today_label')}</span>
      </div>
      <p className="section-words-hint">
        {firstCount
          ? t('section_words_record_first')
          : t('section_words_record_hint')}
      </p>
    </section>
  )
}
