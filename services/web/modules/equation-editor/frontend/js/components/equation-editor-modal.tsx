import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { MathfieldElement } from 'mathlive'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import { debugConsole } from '@/utils/debugging'
import { isCursorOutside } from '../cursor-outside'
import { EquationTarget, MathStyle } from '../equation-target'
import { loadMathLive } from '../load-mathlive'
import { DOCUMENT_MACROS, fromMathLive, toMathLive } from '../mathlive-latex'

type FieldState = 'loading' | 'ready' | 'failed'

/**
 * A MathLive field and the LaTeX it stands for. Editing either one updates
 * the other; the text box holds exactly what Insert writes.
 */
export default function EquationEditorModal({
  target,
  failed,
  onInsert,
  onCancel,
}: {
  target: EquationTarget
  /** The last Insert could not be applied */
  failed: boolean
  onInsert: (latex: string, style: MathStyle) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [latex, setLatex] = useState(target.latex)
  const [style, setStyle] = useState<MathStyle>(target.style)
  const [fieldState, setFieldState] = useState<FieldState>('loading')
  const containerRef = useRef<HTMLDivElement>(null)
  const fieldRef = useRef<MathfieldElement | null>(null)
  const initialLatex = useRef(target.latex)

  useEffect(() => {
    let cancelled = false
    loadMathLive().then(
      ({ MathfieldElement }) => {
        const container = containerRef.current
        if (cancelled || !container) return

        const showField = (latex: string) => {
          const mathfield = new MathfieldElement()
          mathfield.classList.add('form-control', 'equation-editor-field')
          mathfield.setAttribute(
            'aria-labelledby',
            'equation-editor-visual-label'
          )
          const readField = () => {
            // "latex-expanded" writes MathLive's own shorthands (such as
            // \differentialD) as standard LaTeX
            const latex = fromMathLive(
              mathfield.getValue('latex-expanded'),
              initialLatex.current
            )
            setLatex(latex)
            return latex
          }
          mathfield.addEventListener('input', readField)
          mathfield.addEventListener(
            'keydown',
            () => {
              // after MathLive has handled the key
              window.setTimeout(() => {
                if (
                  fieldRef.current === mathfield &&
                  isCursorOutside(mathfield)
                ) {
                  showField(readField())
                }
              })
            },
            { capture: true }
          )
          container.replaceChildren(mathfield)
          mathfield.macros = { ...mathfield.macros, ...DOCUMENT_MACROS }
          mathfield.setValue(toMathLive(latex), {
            silenceNotifications: true,
          })
          fieldRef.current = mathfield
          mathfield.focus()
        }

        showField(initialLatex.current)
        setFieldState('ready')
      },
      error => {
        debugConsole.error(error)
        if (!cancelled) setFieldState('failed')
      }
    )
    return () => {
      cancelled = true
      const field = fieldRef.current
      fieldRef.current = null
      field?.remove()
      if (field) window.mathVirtualKeyboard?.hide()
    }
  }, [])

  const onLatexChange = useCallback((event: ChangeEvent<{ value: string }>) => {
    const value = event.target.value
    setLatex(value)
    // silenced, so the field does not send the change back as an input event
    fieldRef.current?.setValue(toMathLive(value), {
      silenceNotifications: true,
    })
  }, [])

  const empty = latex.trim() === ''
  const chooseStyle = target.kind === 'new' || target.kind === 'container'

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      id="equation-editor-modal"
      // MathLive's virtual keyboard is outside the dialog: clicking it must
      // not send the focus back to the editor
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('equation_editor')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        {target.kind === 'container' && (
          <p className="text-muted">{t('equation_editor_existing_note')}</p>
        )}
        {target.kind === 'environment' && (
          <p className="text-muted">
            {t('equation_editor_environment_note', {
              environment: target.environment,
            })}
          </p>
        )}
        {target.kind === 'math' && (
          <p className="text-muted">{t('equation_editor_math_note')}</p>
        )}

        <div className="mb-3">
          <div id="equation-editor-visual-label" className="form-label">
            {t('equation_editor_visual_label')}
          </div>
          {fieldState === 'loading' && <LoadingSpinner delay={500} />}
          {fieldState === 'failed' && (
            <Notification
              type="warning"
              content={t('equation_editor_load_failed')}
            />
          )}
          <div ref={containerRef} data-testid="equation-editor-field" />
        </div>

        <OLFormGroup controlId="equation-editor-latex">
          <OLFormLabel>{t('equation_editor_latex')}</OLFormLabel>
          <OLFormControl
            as="textarea"
            rows={3}
            className="font-monospace"
            spellCheck={false}
            autoComplete="off"
            value={latex}
            onChange={onLatexChange}
          />
        </OLFormGroup>

        {chooseStyle && (
          <div>
            <div id="equation-editor-style-label" className="form-label">
              {t('equation_editor_math_style')}
            </div>
            <OLToggleButtonGroup
              type="radio"
              name="equation-editor-style"
              value={style}
              onChange={setStyle}
              aria-labelledby="equation-editor-style-label"
            >
              <OLToggleButton
                variant="secondary"
                id="equation-editor-style-inline"
                value="inline"
              >
                {t('inline')} <code>{'\\( … \\)'}</code>
              </OLToggleButton>
              <OLToggleButton
                variant="secondary"
                id="equation-editor-style-display"
                value="display"
              >
                {t('display')} <code>{'\\[ … \\]'}</code>
              </OLToggleButton>
            </OLToggleButtonGroup>
          </div>
        )}

        {failed && (
          <Notification
            type="error"
            className="mt-3 mb-0"
            content={t('equation_editor_not_inserted')}
          />
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={empty}
          onClick={() => onInsert(latex, style)}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
