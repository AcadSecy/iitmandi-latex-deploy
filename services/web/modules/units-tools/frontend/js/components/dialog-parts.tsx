import { ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import '../../stylesheets/science-dialog.scss'

/** The frame of the dialogs: what is typed on the left, the result beside it */
export function ScienceDialog({
  id,
  title,
  firstField,
  input,
  output,
  note,
  canInsert,
  onInsert,
  onCancel,
}: {
  id: string
  title: string
  /** The id of the field that has the focus at first */
  firstField: string
  input: ReactNode
  output: ReactNode
  /** A word beside the buttons */
  note?: ReactNode
  canInsert: boolean
  onInsert: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id={`${id}-modal`}
      dialogClassName="science-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() => document.getElementById(firstField) ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{title}</OLModalTitle>
      </OLModalHeader>
      {/* or a click beside a field would jump to the last button */}
      <OLModalBody tabIndex={-1}>
        <form
          id={`${id}-form`}
          className="science"
          tabIndex={-1}
          noValidate
          autoComplete="off"
          onSubmit={event => {
            event.preventDefault()
            if (canInsert) onInsert()
          }}
        >
          <section className="science-input">{input}</section>
          <section
            className="science-output"
            aria-label={t('units_result_part')}
          >
            {output}
          </section>
        </form>
      </OLModalBody>
      <OLModalFooter>
        {note && <span className="science-quiet me-auto">{note}</span>}
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={`${id}-form`}
          disabled={!canInsert}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

/** One of a few, side by side; the arrow keys go from one to the next */
export function Choice<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string
  value: T | null
  options: { value: T; name: ReactNode; label?: string }[]
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div role="radiogroup" aria-labelledby={id} className="science-choice">
      <span id={id} className="science-label">
        {legend}
      </span>
      <span className="science-choices">
        {options.map(({ value: option, name, label }) => (
          <label key={option}>
            <input
              type="radio"
              className="visually-hidden"
              name={id}
              value={option}
              aria-label={label}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            <span>{name}</span>
          </label>
        ))}
      </span>
    </div>
  )
}

/** The LaTeX that goes into the document, closed at first */
export function CodeView({ code, testId }: { code: string; testId: string }) {
  const { t } = useTranslation()
  const [isOpen, setIsOpen] = useState(false)
  return (
    <details
      open={isOpen}
      onToggle={event => setIsOpen(event.currentTarget.open)}
    >
      <summary>{t('latex_to_insert')}</summary>
      <pre data-testid={testId}>
        <code>{code}</code>
      </pre>
    </details>
  )
}
