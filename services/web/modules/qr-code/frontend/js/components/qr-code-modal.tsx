import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormText from '@/shared/components/ol/ol-form-text'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import { debugConsole } from '@/utils/debugging'
import {
  isDense,
  MAX_LENGTH,
  MAX_SIZE,
  MIN_SIZE,
  needsOtherFont,
  qrCode,
  QrInput,
  QrKind,
  qrProblem,
  qrText,
  sizeFor,
} from '../qr-code'
import { QrSquares, qrSquares } from '../qr-squares'
import '../../stylesheets/qr-code.scss'

const FORM_ID = 'qr-code-form'
const KINDS: { value: QrKind; label: string }[] = [
  { value: 'link', label: 'qr_link' },
  { value: 'email', label: 'qr_email' },
  { value: 'text', label: 'qr_text' },
]
const CONTENT_LABELS: Record<QrKind, string> = {
  link: 'qr_link_address',
  email: 'qr_email_address',
  text: 'qr_text_content',
}
const PLACEHOLDERS: Record<QrKind, string> = {
  link: 'https://example.org/project',
  email: 'name@example.org',
  text: '',
}

/** Makes a QR code and shows it at the size in which it will be printed */
export default function QrCodeModal({
  hasPreamble,
  initial,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  initial: Partial<QrInput>
  onInsert: (code: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [input, setInput] = useState<QrInput>({
    kind: 'link',
    content: '',
    subject: '',
    ...initial,
  })
  const [size, setSize] = useState(2.5)
  const [caption, setCaption] = useState('')
  const [drawn, setDrawn] = useState<{
    text: string
    squares: QrSquares
  } | null>(null)

  const { kind } = input
  const text = useMemo(() => qrText(input), [input])
  const problem = useMemo(() => qrProblem(input), [input])
  const ready = problem === null

  useEffect(() => {
    if (!ready) return
    let current = true
    qrSquares(text).then(
      squares => {
        if (current) setDrawn({ text, squares })
      },
      // the code can still be inserted without its picture
      error => debugConsole.error(error)
    )
    return () => {
      current = false
    }
  }, [ready, text])

  const squares = ready && drawn?.text === text ? drawn.squares : null
  const dense = squares !== null && isDense(squares.size, size)
  const better = squares ? Math.min(MAX_SIZE, sizeFor(squares.size)) : size
  const code = ready ? qrCode({ text, size, caption }) : null

  const problemText =
    problem?.kind === 'letters'
      ? t('qr_letters', { letters: problem.letters })
      : problem?.kind === 'long'
        ? t('qr_too_long', { length: problem.length, most: MAX_LENGTH })
        : problem?.kind === 'email'
          ? t('qr_email_invalid')
          : null
  // an address is wrong all the while it is typed
  const [left, setLeft] = useState(false)
  const shown = problem?.kind === 'email' && !left ? null : problemText

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code) onInsert(code)
  }

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      id="qr-code-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('qr-code-content') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('qr_code')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="qr-code-body">
        {!hasPreamble && <p className="qr-code-note">{t('qr_no_preamble')}</p>}
        <div className="qr-code-columns">
          <form id={FORM_ID} onSubmit={submit} noValidate>
            <OLToggleButtonGroup
              type="radio"
              name="qr-code-kind"
              className="mb-3"
              value={kind}
              onChange={(kind: QrKind) => {
                setInput(input => ({ ...input, kind }))
                setLeft(false)
              }}
              aria-label={t('qr_kind')}
            >
              {KINDS.map(({ value, label }) => (
                <OLToggleButton
                  key={value}
                  variant="secondary"
                  id={`qr-code-kind-${value}`}
                  value={value}
                >
                  {t(label)}
                </OLToggleButton>
              ))}
            </OLToggleButtonGroup>
            <OLFormGroup controlId="qr-code-content">
              <OLFormLabel>{t(CONTENT_LABELS[kind])}</OLFormLabel>
              <OLFormControl
                key={kind === 'text' ? 'text' : 'line'}
                {...(kind === 'text'
                  ? { as: 'textarea' as const, rows: 4 }
                  : {
                      type: 'text',
                      inputMode:
                        kind === 'link' ? ('url' as const) : ('email' as const),
                      autoCapitalize: 'none',
                    })}
                autoComplete="off"
                spellCheck={kind === 'text'}
                placeholder={PLACEHOLDERS[kind]}
                value={input.content}
                onChange={event => {
                  const content = event.target.value
                  setInput(input => ({ ...input, content }))
                }}
                onBlur={() => setLeft(true)}
                isInvalid={shown !== null}
                aria-describedby="qr-code-problem"
              />
              <div id="qr-code-problem" role="status">
                {shown && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {shown}
                  </OLFormFeedback>
                )}
              </div>
            </OLFormGroup>
            {kind === 'email' && (
              <OLFormGroup controlId="qr-code-subject">
                <OLFormLabel>{t('qr_subject')}</OLFormLabel>
                <OLFormControl
                  autoComplete="off"
                  value={input.subject}
                  onChange={event => {
                    const subject = event.target.value
                    setInput(input => ({ ...input, subject }))
                  }}
                />
              </OLFormGroup>
            )}
            <OLFormGroup controlId="qr-code-caption">
              <OLFormLabel>{t('qr_caption')}</OLFormLabel>
              <OLFormControl
                autoComplete="off"
                placeholder={t('qr_caption_example')}
                value={caption}
                onChange={event => setCaption(event.target.value)}
              />
              <div role="status">
                {needsOtherFont(caption) && (
                  <OLFormText>{t('gantt_other_script')}</OLFormText>
                )}
              </div>
            </OLFormGroup>
            <OLFormGroup controlId="qr-code-size">
              <OLFormLabel>{t('qr_size', { size })}</OLFormLabel>
              <input
                id="qr-code-size"
                className="qr-code-range"
                type="range"
                min={MIN_SIZE}
                max={MAX_SIZE}
                step={0.5}
                value={size}
                aria-valuetext={`${size} cm`}
                onChange={event => setSize(Number(event.target.value))}
              />
            </OLFormGroup>
          </form>

          <div className="qr-code-side">
            <div className="qr-code-paper">
              {squares ? (
                <svg
                  className="qr-code-picture"
                  style={{ width: `${size}cm` }}
                  viewBox={`0 0 ${squares.size} ${squares.size}`}
                  shapeRendering="crispEdges"
                  role="img"
                  aria-label={t('qr_preview')}
                  data-testid="qr-code-preview"
                >
                  <path d={squares.path} />
                </svg>
              ) : (
                <div
                  className="qr-code-picture qr-code-empty"
                  style={{ width: `${size}cm` }}
                />
              )}
              {caption.trim() && (
                <div className="qr-code-caption">{caption}</div>
              )}
            </div>
            <OLFormText className="d-block">{t('qr_printed_size')}</OLFormText>
            {ready && text !== input.content.trim() && (
              <OLFormText className="d-block qr-code-holds">
                {t('qr_holds')} <code>{text}</code>
              </OLFormText>
            )}
            <div role="status">
              {dense && (
                <div className="qr-code-warning">
                  {t(size < better ? 'qr_dense' : 'qr_dense_text')}{' '}
                  {size < better && (
                    <OLButton
                      variant="link"
                      size="sm"
                      onClick={() => setSize(better)}
                    >
                      {t('qr_use_size', { size: better })}
                    </OLButton>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        {code && (
          <details className="qr-code-latex">
            <summary>{t('latex_to_insert')}</summary>
            <pre data-testid="qr-code-code">
              <code>{code}</code>
            </pre>
          </details>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={FORM_ID}
          disabled={!code}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
