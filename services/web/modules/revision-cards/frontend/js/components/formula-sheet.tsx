import {
  CSSProperties,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowSquareOut,
  Copy,
  DownloadSimple,
  FilePlus,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { downloadFileContent } from '@/utils/download-file'
import { debugConsole } from '@/utils/debugging'
import type { Notes } from '../cards'
import {
  collectFormulas,
  Formula as SheetFormula,
  FONT_SIZES,
  FontSize,
  formulaSheet,
  SheetOptions,
} from '../formulas'
import { SHEET_NAME } from '../add-sheet'
import { Formula, LatexLine } from './latex-content'

type Topic = { heading: string; formulas: SheetFormula[] }

/** The formulas in their order, in groups with one heading */
function topicsOf(formulas: SheetFormula[]) {
  const topics: Topic[] = []
  for (const formula of formulas) {
    const last = topics.at(-1)
    if (
      last?.heading === formula.heading &&
      last.formulas[0].document === formula.document
    ) {
      last.formulas.push(formula)
    } else {
      topics.push({ heading: formula.heading, formulas: [formula] })
    }
  }
  return topics
}

export default function FormulaSheet({
  notes,
  title,
  footer,
  onAdd,
  onShowInNotes,
}: {
  notes: Notes
  /** The name of the project, printed at the top */
  title: string
  /** Where the buttons go */
  footer: HTMLElement | null
  /** Adds the sheet to the project and gives its name; for who may edit */
  onAdd?: (code: string) => Promise<string>
  onShowInNotes: (file: string, line?: number) => void
}) {
  const { t } = useTranslation()
  const formulas = useMemo(() => collectFormulas(notes), [notes])
  const topics = useMemo(() => topicsOf(formulas), [formulas])
  const [left, setLeft] = useState<Set<string>>(
    // formulas of files outside the main document wait to be chosen
    () =>
      new Set(
        formulas.some(({ document }) => document === 0)
          ? formulas
              .filter(({ document }) => document !== 0)
              .map(({ id }) => id)
          : []
      )
  )
  const [options, setOptions] = useState<Omit<SheetOptions, 'title'>>({
    columns: 2,
    fontSize: 10,
    landscape: false,
    headings: true,
  })
  const [copied, setCopied] = useState(false)
  const [added, setAdded] = useState<
    'no' | 'adding' | 'failed' | { name: string }
  >('no')

  const chosen = useMemo(
    () => formulas.filter(({ id }) => !left.has(id)),
    [formulas, left]
  )
  const code = useMemo(
    () => formulaSheet(notes, chosen, { ...options, title }),
    [notes, chosen, options, title]
  )

  const choose = (ids: string[], on: boolean) => {
    setAdded('no')
    setLeft(left => {
      const next = new Set(left)
      for (const id of ids) {
        if (on) next.delete(id)
        else next.add(id)
      }
      return next
    })
  }
  const change = (changes: Partial<SheetOptions>) => {
    setAdded('no')
    setOptions(options => ({ ...options, ...changes }))
  }

  const copy = () =>
    navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    }, debugConsole.error)

  const add = () => {
    setAdded('adding')
    onAdd?.(code)
      .then(name => setAdded({ name }))
      .catch(error => {
        debugConsole.error(error)
        setAdded('failed')
      })
  }

  if (formulas.length === 0) {
    return (
      <div className="revision-cards-none">
        <h3>{t('formula_sheet_none')}</h3>
        <p>{t('formula_sheet_none_help')}</p>
        <div className="revision-cards-sample">
          <pre>{'\\[ e^{i\\pi} + 1 = 0 \\]'}</pre>
          <span className="revision-cards-sample-arrow" aria-hidden="true">
            →
          </span>
          <div className="revision-cards-sample-card">
            <Formula tex={'e^{i\\pi} + 1 = 0'} display macros={NO_MACROS} />
          </div>
        </div>
      </div>
    )
  }

  const nothing = chosen.length === 0

  return (
    <div className="formula-sheet">
      <div className="formula-sheet-options">
        <OLFormGroup controlId="formula-sheet-columns">
          <OLFormLabel>{t('formula_sheet_columns')}</OLFormLabel>
          <OLFormSelect
            value={options.columns}
            onChange={event =>
              change({
                columns: Number(event.target.value) as SheetOptions['columns'],
              })
            }
          >
            {[1, 2, 3].map(columns => (
              <option key={columns}>{columns}</option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
        <OLFormGroup controlId="formula-sheet-font-size">
          <OLFormLabel>{t('formula_sheet_font_size')}</OLFormLabel>
          <OLFormSelect
            value={options.fontSize}
            onChange={event =>
              change({ fontSize: Number(event.target.value) as FontSize })
            }
          >
            {FONT_SIZES.map(size => (
              <option key={size} value={size}>
                {t('formula_sheet_points', { size })}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
        <div className="formula-sheet-switches">
          <OLFormCheckbox
            id="formula-sheet-headings"
            checked={options.headings}
            onChange={event => change({ headings: event.target.checked })}
            label={t('formula_sheet_headings')}
          />
          <OLFormCheckbox
            id="formula-sheet-landscape"
            checked={options.landscape}
            onChange={event => change({ landscape: event.target.checked })}
            label={t('formula_sheet_landscape')}
          />
        </div>
      </div>

      <div className="formula-sheet-list">
        <div className="formula-sheet-count">
          <strong role="status">
            {t('formula_sheet_chosen', {
              chosen: chosen.length,
              count: formulas.length,
            })}
          </strong>
          <OLButton
            variant="link"
            size="sm"
            onClick={() =>
              choose(
                formulas.map(({ id }) => id),
                true
              )
            }
          >
            {t('revision_cards_all')}
          </OLButton>
          <OLButton
            variant="link"
            size="sm"
            onClick={() =>
              choose(
                formulas.map(({ id }) => id),
                false
              )
            }
          >
            {t('revision_cards_no_section')}
          </OLButton>
        </div>
        {topics.map(({ heading, formulas: group }, index) => {
          const ids = group.map(({ id }) => id)
          const on = ids.filter(id => !left.has(id)).length
          return (
            <div
              key={index}
              className="formula-sheet-topic"
              role="group"
              aria-labelledby={`formula-sheet-topic-${index}`}
            >
              <TopicCheckbox
                id={`formula-sheet-topic-box-${index}`}
                checked={on === ids.length}
                some={on > 0 && on < ids.length}
                onChange={() => choose(ids, on < ids.length)}
                label={
                  <span
                    id={`formula-sheet-topic-${index}`}
                    className="formula-sheet-heading"
                  >
                    {heading ? (
                      <LatexLine
                        tex={heading}
                        macros={notes.macros[group[0].document]}
                      />
                    ) : (
                      group[0].path
                    )}
                  </span>
                }
              />
              {group.map(formula => (
                <div key={formula.id} className="formula-sheet-row">
                  <OLFormCheckbox
                    id={`formula-sheet-${formulas.indexOf(formula)}`}
                    checked={!left.has(formula.id)}
                    onChange={event =>
                      choose([formula.id], event.target.checked)
                    }
                    label={
                      <Formula
                        tex={formula.tex}
                        display
                        oneLine
                        macros={notes.macros[formula.document]}
                      />
                    }
                  />
                  <button
                    type="button"
                    className="revision-cards-tool"
                    aria-label={t('revision_cards_show_in_notes')}
                    title={`${formula.path}:${formula.line}`}
                    onClick={() => onShowInNotes(formula.path, formula.line)}
                  >
                    <ArrowSquareOut size={18} />
                  </button>
                </div>
              ))}
            </div>
          )
        })}
      </div>

      <div className="formula-sheet-preview">
        <Paper
          notes={notes}
          topics={topicsOf(chosen)}
          options={options}
          title={title}
        />
      </div>

      {footer &&
        createPortal(
          <>
            {typeof added === 'object' ? (
              <span className="formula-sheet-added" role="status">
                {t('formula_sheet_added', { name: added.name })}
                <OLButton
                  variant="link"
                  size="sm"
                  onClick={() => onShowInNotes(added.name)}
                >
                  {t('formula_sheet_open')}
                </OLButton>
              </span>
            ) : (
              added === 'failed' && (
                <span className="formula-sheet-failed" role="alert">
                  {t('formula_sheet_failed')}
                </span>
              )
            )}
            {onAdd && typeof added !== 'object' && (
              <OLButton
                variant="secondary"
                disabled={nothing}
                isLoading={added === 'adding'}
                onClick={add}
                leadingIcon={<FilePlus size={18} aria-hidden />}
              >
                {t('formula_sheet_add')}
              </OLButton>
            )}
            <OLButton
              variant="secondary"
              disabled={nothing}
              onClick={copy}
              leadingIcon={<Copy size={18} aria-hidden />}
            >
              {copied ? t('copied') : t('formula_sheet_copy')}
            </OLButton>
            <OLButton
              variant="primary"
              disabled={nothing}
              onClick={() => downloadFileContent(code, SHEET_NAME)}
              leadingIcon={<DownloadSimple size={18} aria-hidden />}
            >
              {t('formula_sheet_download')}
            </OLButton>
          </>,
          footer
        )}
    </div>
  )
}

const NO_MACROS: never[] = []

/** Shows a third state when only some of its formulas are chosen */
function TopicCheckbox({
  some,
  ...props
}: {
  some: boolean
  id: string
  checked: boolean
  onChange: () => void
  label: ReactNode
}) {
  const ref = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some
  }, [some])
  return <OLFormCheckbox {...props} inputRef={ref} />
}

/** The sheet as it will look, small: the sizes follow the width of the page */
function Paper({
  notes,
  topics,
  options,
  title,
}: {
  notes: Notes
  topics: Topic[]
  options: Omit<SheetOptions, 'title'>
  title: string
}) {
  const { t } = useTranslation()
  return (
    <div
      className="formula-paper"
      data-landscape={options.landscape}
      style={
        {
          '--paper-columns': options.columns,
          '--paper-points': options.fontSize,
          '--paper-width': options.landscape ? 297 : 210,
        } as CSSProperties
      }
      role="img"
      aria-label={t('formula_sheet_preview')}
    >
      <div className="formula-paper-page" aria-hidden="true">
        {topics.length > 0 && (
          <div className="formula-paper-title">{title}</div>
        )}
        <div className="formula-paper-columns">
          {topics.map(({ heading, formulas }, index) => (
            <div key={index}>
              {options.headings && heading && (
                <div className="formula-paper-topic">
                  <LatexLine
                    tex={heading}
                    macros={notes.macros[formulas[0].document]}
                  />
                </div>
              )}
              {formulas.map(formula => (
                <div key={formula.id} className="formula-paper-formula">
                  <Formula
                    tex={formula.tex}
                    display
                    oneLine
                    macros={notes.macros[formula.document]}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
