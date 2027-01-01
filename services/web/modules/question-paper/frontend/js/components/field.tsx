import { ReactNode, Ref, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import type { TextProblem } from '../typed-text'

export function useProblemText() {
  const { t } = useTranslation()
  const texts: Record<TextProblem, string> = {
    dollar: t('question_paper_problem_dollar'),
    braces: t('question_paper_problem_braces'),
    environment: t('question_paper_problem_environment'),
    structure: t('question_paper_problem_structure'),
    blank: t('question_paper_problem_blank'),
    verbatim: t('question_paper_problem_verbatim'),
  }
  return (problem: TextProblem) => texts[problem]
}

/** A field for words and formulas that end up in the paper */
export default function Field({
  label,
  isLabelHidden = false,
  value,
  placeholder,
  rows,
  problem,
  /** Whether a problem shows while the person is still typing */
  isStrict = false,
  place,
  inputRef,
  children,
  onChange,
  onEnter,
}: {
  label: string
  isLabelHidden?: boolean
  value: string
  placeholder?: string
  /** One line without it */
  rows?: number
  problem?: TextProblem
  isStrict?: boolean
  /** To find the field again, such as "id/text" */
  place?: string
  inputRef?: Ref<HTMLTextAreaElement & HTMLInputElement>
  children?: ReactNode
  onChange: (value: string) => void
  onEnter?: () => void
}) {
  const id = useId()
  const problemText = useProblemText()
  const [hasFocus, setFocus] = useState(false)
  const shown = problem && (isStrict || !hasFocus) ? problem : null
  const lines = rows ? Math.max(rows, value.split('\n').length) : undefined
  return (
    <div className="question-paper-field">
      <div className="question-paper-label">
        <label htmlFor={id} className={isLabelHidden ? 'visually-hidden' : ''}>
          {label}
        </label>
        {children}
      </div>
      <OLFormControl
        {...(rows
          ? { as: 'textarea' as const, rows: Math.min(lines!, 12) }
          : {})}
        id={id}
        ref={inputRef as any}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        isInvalid={Boolean(shown)}
        aria-describedby={`${id}-problem`}
        data-place={place}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onChange={event => onChange(event.target.value)}
        onKeyDown={(event: React.KeyboardEvent) => {
          if (
            event.key === 'Enter' &&
            onEnter &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            onEnter()
          }
        }}
      />
      <div
        id={`${id}-problem`}
        role="status"
        className="question-paper-problem"
      >
        {shown && problemText(shown)}
      </div>
    </div>
  )
}

/** A number that may be empty for a moment while it is typed */
export function NumberField({
  label,
  isLabelHidden = false,
  value,
  min = 0,
  max,
  step,
  unit,
  onChange,
}: {
  label: string
  isLabelHidden?: boolean
  value: number
  min?: number
  max: number
  step: number
  unit?: string
  onChange: (value: number) => void
}) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <div className="question-paper-field question-paper-number-field">
      <label htmlFor={id} className={isLabelHidden ? 'visually-hidden' : ''}>
        {label}
      </label>
      <span>
        <OLFormControl
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={typed ?? String(value)}
          onChange={event => {
            const text = event.target.value
            setTyped(text)
            const number = Number(text)
            if (text !== '' && number >= min && number <= max) {
              onChange(Math.round(number / step) * step)
            }
          }}
          onBlur={() => setTyped(null)}
        />
        {unit && <span aria-hidden="true">{unit}</span>}
      </span>
    </div>
  )
}
