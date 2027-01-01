import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import type { Limits } from '../findings'
import type { Report } from '../read-report'
import { toLimit } from '../remembered'

function Limit({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | null
  onChange: (value: number | null) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState(value == null ? '' : String(value))
  return (
    <span className="submit-check-limit">
      <label htmlFor={id} className="visually-hidden">
        {label}
      </label>
      <span aria-hidden="true">{t('submit_check_limit_of')}</span>
      <OLFormControl
        id={id}
        type="text"
        size="sm"
        inputMode="numeric"
        autoComplete="off"
        maxLength={5}
        placeholder={t('submit_check_limit_placeholder')}
        value={text}
        onChange={event => {
          const digits = event.target.value.replace(/\D/g, '')
          setText(digits)
          onChange(toLimit(digits))
        }}
      />
    </span>
  )
}

/** What will be handed in, at a glance, and the limits that it has to keep */
export default function AboutDocument({
  report,
  pages,
  limits,
  onChange,
}: {
  report: Report
  pages: number | null
  limits: Limits
  onChange: (change: Partial<Limits>) => void
}) {
  const { t, i18n } = useTranslation()
  const number = (value: number) => value.toLocaleString(i18n.language)
  const { title, author, date, abstract, words } = report
  const abstractWords = abstract?.words ?? 0
  const facts: [string, ReactNode][] = []
  if (title?.text) facts.push([t('submit_check_fact_title'), title.text])
  if (author) facts.push([t('submit_check_fact_author'), author])
  if (date) {
    facts.push([
      t('submit_check_fact_date'),
      date === 'today'
        ? t('submit_check_date_today')
        : date === 'none'
          ? t('submit_check_date_none')
          : date.text,
    ])
  }
  facts.push([t('submit_check_fact_words'), number(words)])
  facts.push([
    t('submit_check_fact_pages'),
    <>
      <span>
        {pages == null ? t('submit_check_fact_unknown') : number(pages)}
      </span>
      <Limit
        label={t('submit_check_limit_pages')}
        value={limits.pages}
        onChange={value => onChange({ pages: value })}
      />
    </>,
  ])
  facts.push([
    t('submit_check_fact_abstract'),
    <>
      <span>
        {!abstract
          ? t('submit_check_fact_no_abstract')
          : abstractWords < 0
            ? t('submit_check_fact_unknown')
            : number(abstractWords)}
      </span>
      <Limit
        label={t('submit_check_limit_abstract')}
        value={limits.abstract}
        onChange={value => onChange({ abstract: value })}
      />
    </>,
  ])
  return (
    <section aria-label={t('submit_check_about')}>
      <dl className="submit-check-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
