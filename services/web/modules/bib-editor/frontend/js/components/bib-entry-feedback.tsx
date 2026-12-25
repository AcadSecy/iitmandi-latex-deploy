type BibEntryFeedbackProps = {
  id?: string
  message: string
  variant?: 'error' | 'warning'
}

const variantOptions = {
  error: {
    className: 'bibtex-entry-feedback-error',
    icon: 'error',
  },
  warning: {
    className: 'bibtex-entry-feedback-warning',
    icon: 'warning',
  },
} as const

export default function BibEntryFeedback({
  id,
  message,
  variant = 'error',
}: BibEntryFeedbackProps) {
  const { className, icon } = variantOptions[variant]

  return (
    <div id={id} className="invalid-feedback">
      <small className={`${className} form-text`}>
        <span className="form-text-inner">
          <span className="material-symbols" aria-hidden="true" translate="no">
            {icon}
          </span>
          <span>{message}</span>
        </span>
      </small>
    </div>
  )
}
