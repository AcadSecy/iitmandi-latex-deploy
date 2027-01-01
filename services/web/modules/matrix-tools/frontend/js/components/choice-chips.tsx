import { ReactNode, useId } from 'react'

/** Radio buttons that look like chips, one row or more */
export default function ChoiceChips<T extends string>({
  label,
  choices,
  value,
  onChange,
  hideLabel = false,
}: {
  label: string
  choices: { value: T; label: ReactNode; name?: string }[]
  value: T
  onChange: (value: T) => void
  hideLabel?: boolean
}) {
  const id = useId()
  return (
    <div
      role="radiogroup"
      aria-labelledby={`${id}-label`}
      className="matrix-tools-choice"
    >
      <span
        id={`${id}-label`}
        className={hideLabel ? 'visually-hidden' : 'matrix-tools-label'}
      >
        {label}
      </span>
      <div className="matrix-tools-chips">
        {choices.map(choice => (
          <label key={choice.value} className="matrix-tools-chip">
            <input
              type="radio"
              className="visually-hidden"
              name={id}
              value={choice.value}
              aria-label={choice.name}
              checked={choice.value === value}
              onChange={() => onChange(choice.value)}
            />
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </div>
  )
}
