import { ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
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
import OLFormText from '@/shared/components/ol/ol-form-text'
import LoadingSpinner from '@/shared/components/loading-spinner'
import { debugConsole } from '@/utils/debugging'
import { Look, pictureSize, svgFile } from '../flat-drawing'
import { withoutDelimiters } from '../formula-source'
import {
  Choice,
  lightness,
  rememberChoice,
  rememberedChoice,
  Size,
  SIZES,
} from '../look-memory'
import {
  CopyTrouble,
  copyPicture,
  copyTrouble,
  download,
  fitting,
  pngOf,
} from '../picture-files'
import { Typeset, typeset } from '../typeset'
import '../../stylesheets/equation-picture.scss'

const EXAMPLE = 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}'
const BLACK = '#000000'
const WHITE = '#ffffff'
const FIRST_OWN_COLOUR = '#1f5fa8'

const SIZE_NAMES: [Size, string, string][] = [
  ['small', 'equation_picture_small', 'equation_picture_small_for'],
  ['medium', 'equation_picture_medium', 'equation_picture_medium_for'],
  ['large', 'equation_picture_large', 'equation_picture_large_for'],
]
const TROUBLES: Record<CopyTrouble, string> = {
  insecure: 'equation_picture_copy_insecure',
  unsupported: 'equation_picture_copy_unsupported',
  refused: 'equation_picture_copy_refused',
}

function Choices<T extends string>({
  label,
  value,
  choices,
  onChange,
  children,
}: {
  label: string
  value: T
  choices: { value: T; content: ReactNode; title?: string }[]
  onChange: (value: T) => void
  children?: ReactNode
}) {
  const id = useId()
  return (
    <div role="radiogroup" aria-labelledby={id}>
      <div id={id} className="equation-picture-label">
        {label}
      </div>
      <div className="equation-picture-chips">
        {choices.map(choice => (
          <label
            key={choice.value}
            className="equation-picture-chip"
            title={choice.title}
          >
            <input
              type="radio"
              className="visually-hidden"
              name={id}
              checked={choice.value === value}
              onChange={() => onChange(choice.value)}
            />
            <span>{choice.content}</span>
          </label>
        ))}
        {children}
      </div>
    </div>
  )
}

/** Shows a formula as a picture, to copy or to save. It changes no text. */
export default function EquationPictureModal({
  initial,
  definitions,
  onClose,
}: {
  /** The formula at the cursor, or an empty string */
  initial: string
  /** The commands of the project, as LaTeX */
  definitions: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [latex, setLatex] = useState(initial)
  const [choice, setChoice] = useState(rememberedChoice)
  const [ownColour, setOwnColour] = useState(() =>
    [BLACK, WHITE].includes(choice.colour) ? FIRST_OWN_COLOUR : choice.colour
  )
  const [drawn, setDrawn] = useState<(Typeset & { latex: string }) | null>(null)
  const [hasFailed, setHasFailed] = useState(false)
  const [trouble, setTrouble] = useState<CopyTrouble | null>(copyTrouble)
  const [done, setDone] = useState<string | null>(null)
  const copyRef = useRef<HTMLButtonElement>(null)

  const isEmpty = latex.trim() === ''
  useEffect(() => {
    if (isEmpty) return
    let isCurrent = true
    const timer = window.setTimeout(
      () => {
        typeset(withoutDelimiters(latex), definitions).then(
          result => {
            if (!isCurrent) return
            setDrawn({ ...result, latex })
            setHasFailed(false)
          },
          error => {
            debugConsole.error(error)
            if (isCurrent) setHasFailed(true)
          }
        )
      },
      // the first one at once, then in the pauses of the typing
      latex === initial ? 0 : 200
    )
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [definitions, initial, isEmpty, latex])

  const change = (next: Partial<Choice>) => {
    setDone(null)
    setChoice({ ...choice, ...next })
    rememberChoice({ ...choice, ...next })
  }

  // the picture before stays while the next one is being drawn or is not whole
  const [lastDrawing, setLastDrawing] = useState<Typeset['drawing']>(null)
  useEffect(() => {
    if (drawn?.drawing) setLastDrawing(drawn.drawing)
  }, [drawn])
  const drawing = isEmpty ? null : (drawn?.drawing ?? lastDrawing)
  const isReady =
    !isEmpty && !hasFailed && drawn?.latex === latex && drawn.drawing !== null

  const look: Look = useMemo(
    () => ({
      size: SIZES[choice.size],
      colour: choice.colour,
      background: choice.isTransparent ? null : WHITE,
    }),
    [choice]
  )
  const file = useMemo(() => {
    if (!drawing) return null
    const { width, height } = pictureSize(drawing, look)
    const scale = fitting(width, height)
    return {
      svg: svgFile(drawing, look, latex.trim()),
      width,
      height,
      pixels: {
        width: Math.round(width * scale),
        height: Math.round(height * scale),
      },
    }
  }, [drawing, latex, look])
  const preview = useMemo(
    () =>
      file &&
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(file.svg)}`,
    [file]
  )

  // with a formula from the text, Enter copies its picture right away
  const isFirst = useRef(initial !== '')
  useEffect(() => {
    if (!isReady || !isFirst.current) return
    isFirst.current = false
    if (!document.activeElement?.matches('input, textarea')) {
      copyRef.current?.focus()
    }
  }, [isReady])

  const error = drawn?.latex === latex && !isEmpty ? drawn.error : null
  const unknown = drawn?.latex === latex ? drawn.unknown : []
  const letters = drawn?.latex === latex ? (drawn.drawing?.letters ?? '') : ''
  const isJoined = /[\u0590-\u109f\u1780-\u17ff]/.test(latex)
  const isInvisible = !choice.isTransparent && lightness(choice.colour) > 0.8

  const run = async (action: () => Promise<void>, message: string) => {
    setDone(null)
    try {
      await action()
      setDone(message)
    } catch (error) {
      debugConsole.error(error)
      setDone(t('equation_picture_failed'))
    }
  }
  const png = () => pngOf(file!.svg, file!.width, file!.height)

  const copy = async () => {
    setDone(null)
    try {
      await copyPicture(png())
      setDone(t('equation_picture_copied'))
    } catch (error) {
      debugConsole.error(error)
      setTrouble('refused')
    }
  }

  return (
    <OLModal
      show
      onHide={onClose}
      size="lg"
      themed
      scrollable
      id="equation-picture-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        (!initial && document.getElementById('equation-picture-latex')) ||
        undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('equation_picture_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody
        className="equation-picture"
        // a click beside the fields would focus the last button and scroll there
        tabIndex={-1}
      >
        <div
          className={classNames('equation-picture-stage', {
            'equation-picture-stage-clear': choice.isTransparent,
            'equation-picture-stage-dark':
              choice.isTransparent && lightness(choice.colour) > 0.4,
            'equation-picture-stage-old': drawing && !isReady,
          })}
        >
          {preview && file ? (
            <img
              src={preview}
              alt={latex}
              data-testid="equation-picture-preview"
              // a little larger than in the text, and the same for each size
              style={{ width: `${(file.width * 30) / look.size}px` }}
            />
          ) : isEmpty ? (
            <div className="equation-picture-empty">
              <p>{t('equation_picture_empty')}</p>
              <OLButton
                variant="secondary"
                size="sm"
                onClick={() => setLatex(EXAMPLE)}
              >
                {t('equation_picture_example')}
              </OLButton>
            </div>
          ) : error || hasFailed ? null : (
            <LoadingSpinner />
          )}
        </div>

        <OLFormGroup controlId="equation-picture-latex" className="mb-0">
          <OLFormLabel>{t('equation_picture_latex')}</OLFormLabel>
          <OLFormControl
            as="textarea"
            rows={Math.min(6, Math.max(2, latex.split('\n').length))}
            className="font-monospace"
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            placeholder={EXAMPLE}
            value={latex}
            onChange={event => {
              setDone(null)
              setLatex(event.target.value)
            }}
            isInvalid={error !== null}
            aria-describedby="equation-picture-help equation-picture-problem"
          />
          <OLFormText id="equation-picture-help">
            {t('equation_picture_no_change')}
          </OLFormText>
          <div id="equation-picture-problem" role="status">
            {error && (
              <p className="equation-picture-problem">
                {t('equation_picture_error', { error })}
              </p>
            )}
            {hasFailed && !isEmpty && (
              <p className="equation-picture-problem">
                {t('equation_picture_no_mathjax')}
              </p>
            )}
            {!error && unknown.length > 0 && (
              <p className="equation-picture-warning">
                {t('equation_picture_unknown', {
                  commands: unknown.join(', '),
                })}
              </p>
            )}
            {(isJoined || letters) && (
              <p className="equation-picture-warning">
                {t('equation_picture_letters')}
              </p>
            )}
            {isInvisible && (
              <p className="equation-picture-warning">
                {t('equation_picture_invisible')}
              </p>
            )}
          </div>
        </OLFormGroup>

        <div className="equation-picture-options">
          <Choices
            label={t('equation_picture_size')}
            value={choice.size}
            onChange={size => change({ size })}
            choices={SIZE_NAMES.map(([value, name, use]) => ({
              value,
              content: t(name),
              title: t(use),
            }))}
          />
          <Choices
            label={t('equation_picture_colour')}
            value={
              choice.colour === BLACK
                ? 'black'
                : choice.colour === WHITE
                  ? 'white'
                  : 'own'
            }
            onChange={value =>
              change({
                colour:
                  value === 'black'
                    ? BLACK
                    : value === 'white'
                      ? WHITE
                      : ownColour,
              })
            }
            choices={[
              { value: 'black', content: t('equation_picture_black') },
              { value: 'white', content: t('equation_picture_white') },
              { value: 'own', content: t('equation_picture_own_colour') },
            ]}
          >
            <input
              type="color"
              className="equation-picture-colour"
              aria-label={t('equation_picture_pick_colour')}
              value={ownColour}
              onChange={event => {
                setOwnColour(event.target.value)
                change({ colour: event.target.value })
              }}
            />
          </Choices>
          <Choices
            label={t('equation_picture_background')}
            value={choice.isTransparent ? 'none' : 'white'}
            onChange={value => change({ isTransparent: value === 'none' })}
            choices={[
              { value: 'none', content: t('equation_picture_transparent') },
              { value: 'white', content: t('equation_picture_white') },
            ]}
          />
        </div>
        <p className="equation-picture-pixels">
          {t(SIZE_NAMES.find(([size]) => size === choice.size)![2])}{' '}
          {file &&
            t('equation_picture_pixels', {
              width: file.pixels.width,
              height: file.pixels.height,
            })}
        </p>
        {trouble && (
          <p className="equation-picture-warning" role="status">
            {t(TROUBLES[trouble])} {t('equation_picture_download_instead')}
          </p>
        )}
      </OLModalBody>
      <OLModalFooter className="equation-picture-foot">
        <span
          className="equation-picture-done"
          role="status"
          data-testid="equation-picture-done"
        >
          {done}
        </span>
        <OLButton
          variant="secondary"
          disabled={isEmpty}
          onClick={() =>
            run(
              () => navigator.clipboard.writeText(latex.trim()),
              t('equation_picture_latex_copied')
            )
          }
        >
          {t('equation_picture_copy_latex')}
        </OLButton>
        <OLButton
          variant="secondary"
          disabled={!isReady}
          onClick={() =>
            run(
              async () =>
                download(
                  new Blob([file!.svg], { type: 'image/svg+xml' }),
                  'equation.svg'
                ),
              t('equation_picture_saved', { name: 'equation.svg' })
            )
          }
        >
          {t('equation_picture_download_svg')}
        </OLButton>
        <OLButton
          variant={trouble ? 'primary' : 'secondary'}
          disabled={!isReady}
          onClick={() =>
            run(
              async () => download(await png(), 'equation.png'),
              t('equation_picture_saved', { name: 'equation.png' })
            )
          }
        >
          {t('equation_picture_download_png')}
        </OLButton>
        {trouble !== 'insecure' && trouble !== 'unsupported' && (
          <OLButton
            ref={copyRef}
            variant={trouble ? 'secondary' : 'primary'}
            disabled={!isReady}
            onClick={copy}
          >
            {t('equation_picture_copy')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
