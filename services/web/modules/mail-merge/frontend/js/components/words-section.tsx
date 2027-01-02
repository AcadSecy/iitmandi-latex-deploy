import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { Colour, COLOURS, Design, MAX_SIGNERS, Plan, Words } from '../designs'

type Key = keyof Words

/** What the page says, and how it looks */
export default function WordsSection({
  plan,
  pictures,
  onWords,
  onPlan,
}: {
  plan: Plan
  /** the pictures of the project */
  pictures: string[]
  onWords: (key: Key, text: string) => void
  onPlan: (
    change: Partial<Pick<Plan, 'rank' | 'below' | 'colour' | 'logo'>>
  ) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { design, list, name, rank, below, words, colour, logo } = plan
  const { heads } = list
  // where a field goes when its button is pressed
  const last = useRef<{
    key: Key
    element: HTMLInputElement | HTMLTextAreaElement
  } | null>(null)

  const labels: Record<Key, string> = {
    organiser: t('mail_merge_organiser'),
    title: t('mail_merge_title'),
    lead: t('mail_merge_lead'),
    text: t('mail_merge_text'),
    date: t('mail_merge_date'),
    signers: t('mail_merge_signers'),
    event: t('mail_merge_event'),
    from: t('mail_merge_from'),
    to: t('mail_merge_to'),
    subject: t('mail_merge_subject'),
    letter: t('mail_merge_letter'),
    closing: t('mail_merge_closing'),
  }
  const helps: Partial<Record<Key, string>> = {
    signers: t('mail_merge_signers_help', { most: MAX_SIGNERS }),
    closing: t('mail_merge_closing_help'),
  }
  const certificate: [Key, number][] = [
    ['organiser', 1],
    ['title', 1],
    ['lead', 1],
    ['text', 3],
    ['date', 1],
    ['signers', 3],
  ]
  const fields: Record<Design, [Key, number][]> = {
    certificate,
    rank: certificate,
    tags: [['event', 1]],
    letter: [
      ['from', 2],
      ['date', 1],
      ['to', 2],
      ['subject', 1],
      ['letter', 6],
      ['closing', 3],
    ],
  }
  const colourNames: Record<Colour, string> = {
    blue: t('mail_merge_blue'),
    green: t('mail_merge_green'),
    red: t('mail_merge_red'),
    brown: t('mail_merge_brown'),
    black: t('mail_merge_black'),
  }

  const addField = (head: string) => {
    const fallback: Key = design === 'letter' ? 'letter' : 'text'
    const key = last.current?.key ?? fallback
    const isThere = fields[design].some(([other]) => other === key)
    const at = isThere ? key : fallback
    const element =
      last.current?.key === at
        ? last.current.element
        : (document.getElementById(`${id}-${at}`) as HTMLTextAreaElement | null)
    const text = words[at]
    const from = element?.selectionStart ?? text.length
    const to = element?.selectionEnd ?? from
    const field = `{{${head}}}`
    onWords(at, text.slice(0, from) + field + text.slice(to))
    if (!element) return
    element.focus()
    // after the new text is in the box
    window.setTimeout(() =>
      element.setSelectionRange(from + field.length, from + field.length)
    )
  }

  return (
    <section className="mail-merge-section">
      <h3>{t('mail_merge_words')}</h3>
      {design === 'rank' && (
        <label className="mail-merge-field">
          {t('mail_merge_rank_column')}
          <OLFormSelect
            value={rank ?? ''}
            onChange={event =>
              onPlan({
                rank:
                  event.target.value === '' ? null : Number(event.target.value),
              })
            }
          >
            <option value="">{t('mail_merge_no_column')}</option>
            {heads.map((head, i) => (
              <option key={i} value={i}>
                {head}
              </option>
            ))}
          </OLFormSelect>
        </label>
      )}
      {design === 'tags' && (
        <>
          {[0, 1].map(
            line =>
              heads.length > line + 1 && (
                <label className="mail-merge-field" key={line}>
                  {line === 0
                    ? t('mail_merge_line_two')
                    : t('mail_merge_line_three')}
                  <OLFormSelect
                    value={below[line] ?? ''}
                    onChange={event => {
                      const next: (number | undefined)[] = [...below]
                      next[line] =
                        event.target.value === ''
                          ? undefined
                          : Number(event.target.value)
                      onPlan({
                        below: next.filter(
                          (column): column is number => column !== undefined
                        ),
                      })
                    }}
                  >
                    <option value="">{t('mail_merge_no_column')}</option>
                    {heads.map(
                      (head, i) =>
                        i !== name && (
                          <option key={i} value={i}>
                            {head}
                          </option>
                        )
                    )}
                  </OLFormSelect>
                </label>
              )
          )}
        </>
      )}
      {design !== 'tags' && heads.length > 0 && (
        <div
          className="mail-merge-chips"
          role="group"
          aria-label={t('mail_merge_fields')}
        >
          <span>{t('mail_merge_fields')}</span>
          {heads.map(head => (
            <button
              type="button"
              key={head}
              // the cursor stays in its box
              onMouseDown={event => event.preventDefault()}
              onClick={() => addField(head)}
            >
              {`{{${head}}}`}
            </button>
          ))}
        </div>
      )}
      {fields[design].map(([key, rows]) => (
        <div className="mail-merge-field" key={key}>
          <label htmlFor={`${id}-${key}`}>{labels[key]}</label>
          <OLFormControl
            id={`${id}-${key}`}
            as={rows > 1 ? 'textarea' : undefined}
            rows={rows > 1 ? rows : undefined}
            value={words[key]}
            maxLength={rows > 3 ? 4000 : 600}
            onChange={event => onWords(key, event.target.value)}
            onFocus={event => {
              last.current = {
                key,
                element: event.target as unknown as HTMLInputElement,
              }
            }}
            aria-describedby={helps[key] ? `${id}-${key}-help` : undefined}
          />
          {helps[key] && (
            <p className="mail-merge-help" id={`${id}-${key}-help`}>
              {helps[key]}
            </p>
          )}
        </div>
      ))}
      {design !== 'letter' && (
        <fieldset className="mail-merge-colours">
          <legend>{t('mail_merge_colour')}</legend>
          {(Object.keys(COLOURS) as Colour[]).map(key => (
            <label key={key} title={colourNames[key]}>
              <input
                type="radio"
                name="mail-merge-colour"
                checked={colour === key}
                aria-label={colourNames[key]}
                onChange={() => onPlan({ colour: key })}
              />
              <span style={{ background: `#${COLOURS[key]}` }} />
            </label>
          ))}
        </fieldset>
      )}
      <label className="mail-merge-field">
        {t('mail_merge_logo')}
        <OLFormSelect
          value={logo ?? ''}
          onChange={event => onPlan({ logo: event.target.value || null })}
        >
          <option value="">{t('mail_merge_no_logo')}</option>
          {pictures.map(path => (
            <option key={path}>{path}</option>
          ))}
        </OLFormSelect>
      </label>
      {design !== 'letter' && (
        <p className="mail-merge-help">{t('mail_merge_issued')}</p>
      )}
    </section>
  )
}
