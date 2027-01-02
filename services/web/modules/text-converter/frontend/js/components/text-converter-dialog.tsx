import {
  ClipboardEvent,
  FormEvent,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import { debugConsole } from '@/utils/debugging'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  TEXT_HINDI,
  wholePreamble,
} from '../../../../hindi-typing/frontend/js/hindi-setup'
import type { MainFile } from '../../../../hindi-typing/frontend/js/printing'
import {
  convert,
  Kind,
  isTooLong,
  Pasted,
  readTarget,
  recognise,
  Result,
  usualTop,
} from '../convert'
import { EXAMPLE } from '../example'
import { hasFormat } from '../html'
import { missingPackages } from '../insertion'
import { Level, LEVELS } from '../to-latex'
import LatexView from './latex-view'
import ResultNotes from './result-notes'
import '../../stylesheets/text-converter.scss'

const FORM_ID = 'text-converter-form'
const HINDI = /[\u0900-\u097f]/

const KINDS: [Kind, string][] = [
  ['markdown', 'text_conv_kind_markdown'],
  ['pdf', 'text_conv_kind_pdf'],
  ['rich', 'text_conv_kind_rich'],
  ['plain', 'text_conv_kind_plain'],
]
const LEVEL_NAMES: Partial<Record<Level, string>> = {
  chapter: 'text_conv_chapter',
  section: 'text_conv_section',
  subsection: 'text_conv_subsection',
  subsubsection: 'text_conv_subsubsection',
}

const NOTHING: Pasted = { text: '', html: null }

// Kept until the page is left, so that closing the dialog loses nothing
let kept: Pasted = NOTHING
export const forgetPasted = () => {
  kept = NOTHING
}

/** Pasted text on the left, and its LaTeX on the right */
export default function TextConverterDialog({
  hasPreamble,
  compiler,
  readFile,
  readProject,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  compiler: string | undefined
  readFile: () => string
  readProject: () => Promise<MainFile | null>
  onInsert: (latex: string, needs: PreambleNeeds, withHindi: boolean) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [pasted, setPasted] = useState<Pasted>(kept)
  // the format that got lost when the text was changed
  const [format, setFormat] = useState<Pasted | null>(null)
  const [chosenKind, setChosenKind] = useState<Kind | null>(null)
  const [chosenTop, setChosenTop] = useState<Level | null>(null)
  const [isNumbered, setNumbered] = useState(true)
  const [code, setCode] = useState<'verbatim' | 'listings'>('verbatim')
  const [keepPageLines, setKeepPageLines] = useState(false)
  const [addHindi, setAddHindi] = useState(true)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    kept = pasted
  }, [pasted])

  const [main, setMain] = useState<MainFile | null>(null)
  useEffect(() => {
    let current = true
    readProject()
      .then(found => {
        if (current) setMain(found)
      })
      .catch(error => debugConsole.error(error))
    return () => {
      current = false
    }
  }, [readProject])

  const { target, top, preamble } = useMemo(() => {
    const doc = readFile()
    const mainText = hasPreamble ? doc : (main?.text ?? '')
    const preamble = wholePreamble(
      main ?? { read: () => null },
      main?.path ?? '',
      mainText
    )
    const target = readTarget(doc, compiler, mainText ? preamble : undefined)
    return { target, top: usualTop(target, doc), preamble }
  }, [compiler, hasPreamble, main, readFile])

  const current = useDeferredValue(pasted)
  const kind = useMemo(
    () => chosenKind ?? recognise(current),
    [chosenKind, current]
  )
  const canAddHindi =
    hasPreamble && target.hindi === null && HINDI.test(current.text)
  const withHindi = canAddHindi && addHindi

  const result = useMemo((): Result | null => {
    if (!current.text.trim() && !current.html) return null
    try {
      return convert(
        current,
        kind,
        withHindi ? { ...target, hindi: { wrap: TEXT_HINDI } } : target,
        { top: chosenTop ?? top, isNumbered, code, keepPageLines }
      )
    } catch (error) {
      debugConsole.error(error)
      return null
    }
  }, [
    chosenTop,
    code,
    current,
    isNumbered,
    keepPageLines,
    kind,
    target,
    top,
    withHindi,
  ])
  const isLong = useMemo(() => isTooLong(current), [current])
  const hasText = current.text.trim() !== '' || current.html !== null
  const latex = result?.latex ?? ''
  const missing = useMemo(
    () =>
      hasPreamble || !result ? [] : missingPackages(preamble, result.needs),
    [hasPreamble, preamble, result]
  )
  const pageLines = result?.notes.find(note => note.kind === 'page-lines')
  const isReady = latex.trim() !== '' && current === pasted

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const { clipboardData, currentTarget } = event
    const html = clipboardData.getData('text/html')
    if (!html || !hasFormat(html)) return
    // the format belongs to the whole text, so only when it is all there is
    const { selectionStart, selectionEnd, value } = currentTarget
    if (value.trim() && selectionEnd - selectionStart < value.length) return
    const text = clipboardData.getData('text/plain')
    if (recognise({ text, html }) !== 'rich') return
    event.preventDefault()
    setFormat(null)
    setChosenKind(null)
    setPasted({ text, html })
  }

  const change = (text: string) => {
    if (pasted.html !== null && text.trim()) setFormat(pasted)
    else if (!text.trim()) setFormat(null)
    if (chosenKind === 'rich') setChosenKind(null)
    setPasted({ text, html: null })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!isReady || !result) return
    onInsert(latex, result.needs, withHindi && HINDI.test(latex))
    kept = NOTHING
  }

  const levels = LEVELS.filter(
    level => level in LEVEL_NAMES && (level !== 'chapter' || target.hasChapters)
  )
  const kindName = t(KINDS.find(([value]) => value === kind)![1])

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="text-converter-modal"
      dialogClassName="text-converter-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() => input.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_text_converter')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="text-converter" tabIndex={-1}>
        <form id={FORM_ID} className="text-converter-panes" onSubmit={submit}>
          <div className="text-converter-pane">
            <div className="text-converter-head">
              <label htmlFor="text-converter-input">
                {t('text_conv_your_text')}
              </label>
              {pasted.text ? (
                <OLButton
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setPasted(NOTHING)
                    setFormat(null)
                    setChosenKind(null)
                    input.current?.focus()
                  }}
                >
                  {t('clear')}
                </OLButton>
              ) : (
                <OLButton
                  variant="link"
                  size="sm"
                  onClick={() => {
                    setPasted({ text: EXAMPLE, html: null })
                    input.current?.focus()
                  }}
                >
                  {t('text_conv_example')}
                </OLButton>
              )}
            </div>
            <textarea
              id="text-converter-input"
              ref={input}
              className="form-control"
              value={pasted.text}
              placeholder={t('text_conv_placeholder')}
              spellCheck={false}
              onPaste={onPaste}
              onChange={event => change(event.target.value)}
            />
          </div>
          <div className="text-converter-pane">
            <div className="text-converter-head">
              <h3 id="text-converter-output-name">{t('text_conv_latex')}</h3>
              {latex && (
                <CopyToClipboard
                  content={latex}
                  tooltipId="text-converter-copy"
                  kind="text"
                />
              )}
            </div>
            <pre
              className="text-converter-output"
              tabIndex={0}
              role="region"
              aria-labelledby="text-converter-output-name"
              data-testid="text-converter-latex"
            >
              {latex ? (
                <LatexView latex={latex} />
              ) : (
                <span className="text-converter-empty">
                  {hasText ? t('text_conv_nothing') : t('text_conv_empty')}
                </span>
              )}
            </pre>
          </div>
        </form>

        <div className="text-converter-options">
          <OLFormGroup controlId="text-converter-kind">
            <OLFormLabel>{t('text_conv_kind')}</OLFormLabel>
            <OLFormSelect
              value={chosenKind ?? ''}
              onChange={event =>
                setChosenKind((event.target.value || null) as Kind | null)
              }
            >
              <option value="">
                {hasText
                  ? t('text_conv_kind_found', { kind: kindName })
                  : t('text_conv_kind_auto')}
              </option>
              {KINDS.filter(
                ([value]) => value !== 'rich' || pasted.html !== null
              ).map(([value, label]) => (
                <option key={value} value={value}>
                  {t(label)}
                </option>
              ))}
            </OLFormSelect>
          </OLFormGroup>
          {result?.hasHeadings && !target.isBeamer && (
            <>
              <OLFormGroup controlId="text-converter-top">
                <OLFormLabel>{t('text_conv_top')}</OLFormLabel>
                <OLFormSelect
                  value={chosenTop ?? top}
                  onChange={event => setChosenTop(event.target.value as Level)}
                >
                  {levels.map(level => (
                    <option key={level} value={level}>
                      {t(LEVEL_NAMES[level]!)}
                    </option>
                  ))}
                </OLFormSelect>
              </OLFormGroup>
              <OLFormCheckbox
                id="text-converter-numbered"
                label={t('text_conv_numbered')}
                checked={isNumbered}
                onChange={event => setNumbered(event.target.checked)}
              />
            </>
          )}
          {result?.hasCode && !target.isBeamer && (
            <OLFormGroup controlId="text-converter-code">
              <OLFormLabel>{t('text_conv_code')}</OLFormLabel>
              <OLFormSelect
                value={code}
                onChange={event =>
                  setCode(event.target.value as 'verbatim' | 'listings')
                }
              >
                <option value="verbatim">{t('text_conv_code_plain')}</option>
                <option value="listings">{t('text_conv_code_listings')}</option>
              </OLFormSelect>
            </OLFormGroup>
          )}
          {kind === 'pdf' && (pageLines || keepPageLines) && (
            <OLFormCheckbox
              id="text-converter-page-lines"
              label={t('text_conv_drop_page_lines')}
              checked={!keepPageLines}
              onChange={event => setKeepPageLines(!event.target.checked)}
            />
          )}
          {canAddHindi && (
            <OLFormCheckbox
              id="text-converter-hindi"
              label={t('text_conv_add_hindi')}
              checked={addHindi}
              onChange={event => setAddHindi(event.target.checked)}
            />
          )}
        </div>

        {format !== null && pasted.html === null && (
          <p className="text-converter-message">
            {t('text_conv_format_lost')}{' '}
            <OLButton
              variant="link"
              size="sm"
              onClick={() => {
                setPasted(format)
                setFormat(null)
                setChosenKind(null)
              }}
            >
              {t('text_conv_format_back')}
            </OLButton>
          </p>
        )}
        {isLong && (
          <p className="text-converter-message">{t('text_conv_too_long')}</p>
        )}
        {missing.length > 0 && (
          <div className="text-converter-message">
            {t('text_conv_packages')}{' '}
            <code>\usepackage{`{${missing.join(',')}}`}</code>
          </div>
        )}
        {withHindi && compiler !== 'xelatex' && compiler !== 'lualatex' && (
          <p className="text-converter-message">
            {t('text_conv_hindi_compiler')}
          </p>
        )}
        <div role="status">
          {result && (
            <ResultNotes
              notes={result.notes}
              hidden={keepPageLines ? ['page-lines'] : []}
            />
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          type="submit"
          form={FORM_ID}
          disabled={!isReady}
        >
          {t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
