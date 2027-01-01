import {
  FormEvent,
  ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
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
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { debugConsole } from '@/utils/debugging'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { explain } from '../explanation'
import {
  canHaveLogAxes,
  codeNeeds,
  figureCode,
  freeLabel,
  labelName,
  MODEL_LATEX,
  resultsLatex,
  resultsTable,
  resultUnits,
  needsVersion,
} from '../figure-code'
import { Fit, fitLine, FitProblem, judge, Judgement, Model } from '../fit'
import {
  Digits,
  labNumber,
  plainNumber,
  rSquaredText,
  textNumber,
} from '../lab-numbers'
import { FileTooLarge } from '../project-file'
import {
  emptySheet,
  exampleSheet,
  isEmptySheet,
  Sheet,
  sheetOf,
  sheetOfSelection,
  withPasted,
} from '../sheet'
import {
  Commas,
  commasAreUnclear,
  MAX_ROWS,
  readingsOf,
  readTable,
  TableProblem,
  usualCommas,
} from '../table-reading'
import { parseHeading, Unit, unitText } from '../units'
import FitPlot from './fit-plot'
import ReadingsGrid from './readings-grid'
import '../../stylesheets/line-fit.scss'

const FORM_ID = 'line-fit-form'

type Extra = 'none' | 'sentence' | 'table'

/** All that was typed and chosen. A text of null follows the headings. */
type Draft = {
  sheet: Sheet
  commas: Commas | null
  model: Model
  xlabel: string | null
  ylabel: string | null
  caption: string | null
  label: string | null
  pointsName: string | null
  lineName: string | null
  hasLegend: boolean
  hasResiduals: boolean
  logAxes: boolean
  toZero: boolean
  digits: Digits
  extra: Extra
}

const newDraft = (): Draft => ({
  sheet: emptySheet(),
  commas: null,
  model: 'line',
  xlabel: null,
  ylabel: null,
  caption: null,
  label: null,
  pointsName: null,
  lineName: null,
  hasLegend: true,
  hasResiduals: false,
  logAxes: false,
  toZero: false,
  digits: 'auto',
  extra: 'none',
})

// Kept until the page is left, so that closing the dialog loses no readings
let keptDraft: Draft | null = null
export const forgetDraft = () => {
  keptDraft = null
}

const MODELS: [Model, string, ReactNode][] = [
  ['line', 'line_fit_model_line', 'y = a + bx'],
  ['origin', 'line_fit_model_origin', 'y = bx'],
  [
    'power',
    'line_fit_model_power',
    <>
      y = a x<sup>n</sup>
    </>,
  ],
  [
    'exponential',
    'line_fit_model_exponential',
    <>
      y = a e<sup>bx</sup>
    </>,
  ],
]

// What the two numbers are called in each model, with their letters
const NAMES: Record<
  Model,
  { slope: [string, string]; intercept: [string, string] }
> = {
  line: {
    slope: ['line_fit_slope', 'b'],
    intercept: ['line_fit_intercept', 'a'],
  },
  origin: {
    slope: ['line_fit_slope', 'b'],
    intercept: ['line_fit_intercept', 'a'],
  },
  power: {
    slope: ['line_fit_exponent', 'n'],
    intercept: ['line_fit_factor', 'a'],
  },
  exponential: {
    slope: ['line_fit_rate', 'b'],
    intercept: ['line_fit_factor', 'a'],
  },
}

const SENTENCES: Record<Model, string> = {
  line: 'line_fit_sentence_line',
  origin: 'line_fit_sentence_origin',
  power: 'line_fit_sentence_power',
  exponential: 'line_fit_sentence_exponential',
}

const VERDICTS: Record<Judgement, string> = {
  good: 'line_fit_chi_good',
  high: 'line_fit_chi_high',
  low: 'line_fit_chi_low',
}

type FilesState =
  | { status: 'closed' | 'loading' | 'failed' }
  | { status: 'ready'; paths: string[] }

const listOf = (rows: number[]) => {
  const shown = rows.slice(0, 8).map(row => row + 1)
  return shown.join(', ') + (rows.length > shown.length ? ', …' : '')
}

// A word in the middle of a caption; U, pH and DNA stay as they are
const inSentence = (name: string) =>
  /^\p{Lu}\p{Ll}{2}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name

/** Finds the best line for readings and writes the figure for a lab report */
export default function LineFitDialog({
  hasPreamble,
  selection,
  documentText,
  listFiles,
  readFile,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  /** The selected text, which may be a table of readings */
  selection: string
  documentText: string
  listFiles: () => Promise<string[]>
  readFile: (path: string) => Promise<string>
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState<Draft>(() => {
    const sheet = sheetOfSelection(selection)
    return sheet ? { ...newDraft(), sheet } : (keptDraft ?? newDraft())
  })
  const [files, setFiles] = useState<FilesState>({ status: 'closed' })
  const [path, setPath] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    keptDraft = draft
  }, [draft])

  const change = useCallback(
    (next: Partial<Draft>) => setDraft(draft => ({ ...draft, ...next })),
    []
  )
  const changeSheet = useCallback((next: (sheet: Sheet) => Sheet) => {
    setMessage(null)
    setDraft(draft => ({ ...draft, sheet: next(draft.sheet) }))
  }, [])

  // a new table brings its own headings, and the labels follow them again
  const newTable = (sheet: Sheet) => {
    setMessage(null)
    change({
      sheet,
      commas: null,
      xlabel: null,
      ylabel: null,
      caption: null,
    })
  }
  const showProblem = (problem: TableProblem) =>
    setMessage(
      problem.kind === 'rows'
        ? t('line_fit_too_many_rows', { rows: problem.count, most: MAX_ROWS })
        : t('line_fit_no_table')
    )

  const paste = (text: string, row: number, column: number) => {
    const result = withPasted(draft.sheet, text, row, column)
    if ('problem' in result) showProblem(result.problem)
    else if (row <= 0 && column === 0) newTable(result.sheet)
    else changeSheet(() => result.sheet)
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      const result = readTable(text)
      if ('problem' in result) showProblem(result.problem)
      else newTable(sheetOf(result.table))
    } catch (error) {
      debugConsole.error(error)
      setMessage(t('line_fit_paste_by_keys'))
      document.querySelector<HTMLElement>('[data-cell="0,0"]')?.focus()
    }
  }

  const openFile = async (path: string) => {
    setPath(path)
    setMessage(null)
    if (!path) return
    try {
      const result = readTable(await readFile(path))
      if ('problem' in result) showProblem(result.problem)
      else newTable(sheetOf(result.table))
    } catch (error) {
      debugConsole.error(error)
      setMessage(
        error instanceof FileTooLarge
          ? t('line_fit_file_too_large', { most: MAX_ROWS })
          : t('line_fit_file_failed')
      )
    }
  }

  const showFiles = async () => {
    setFiles({ status: 'loading' })
    setPath('')
    try {
      setFiles({ status: 'ready', paths: await listFiles() })
    } catch (error) {
      debugConsole.error(error)
      setFiles({ status: 'failed' })
    }
  }

  // typing stays quick while the plot of many readings follows
  const shown = useDeferredValue(draft)
  const { sheet, model } = shown
  const cells = useMemo(
    () =>
      sheet.roles.flatMap((role, i) =>
        role === 'none' ? [] : sheet.rows.map(row => row[i])
      ),
    [sheet]
  )
  const commas = shown.commas ?? usualCommas(cells)
  const isUnclear = commasAreUnclear(cells)
  const { readings, bad, incomplete } = useMemo(
    () => readingsOf(sheet.rows, sheet.roles, commas),
    [commas, sheet]
  )
  const result = useMemo(
    () =>
      fitLine(
        readings.map(({ x, y, ex, ey }) => ({
          x: Number(x),
          y: Number(y),
          ex: ex === null ? null : Number(ex),
          ey: ey === null ? null : Number(ey),
        })),
        model
      ),
    [model, readings]
  )
  const fit: Fit | null = 'fit' in result ? result.fit : null
  const rowsOf = (places: number[]) => places.map(i => readings[i].row)

  const heading = (role: 'x' | 'y') =>
    sheet.heads[sheet.roles.indexOf(role)]?.trim() ?? ''
  const [xHeading, yHeading] = [heading('x'), heading('y')]
  const units = resultUnits(model, xHeading, yHeading)
  const xlabel = shown.xlabel ?? (xHeading || 'x')
  const ylabel = shown.ylabel ?? (yHeading || 'y')
  const isCurve = canHaveLogAxes(model)
  const legendNames = {
    points: shown.pointsName ?? t('line_fit_legend_points'),
    line:
      shown.lineName ??
      t(isCurve ? 'line_fit_legend_curve' : 'line_fit_legend_line'),
  }
  const caption =
    shown.caption ??
    (xHeading && yHeading
      ? t(isCurve ? 'line_fit_caption_curve' : 'line_fit_caption_line', {
          x: inSentence(parseHeading(xHeading).name),
          y: parseHeading(yHeading).name,
        })
      : t(
          isCurve
            ? 'line_fit_caption_curve_plain'
            : 'line_fit_caption_line_plain'
        ))
  const [firstLabel, tableLabel] = useMemo(
    () => [
      freeLabel(documentText, 'fig:line-fit'),
      freeLabel(documentText, 'tab:line-fit'),
    ],
    [documentText]
  )
  const setsVersion = useMemo(
    () => needsVersion(documentText, hasPreamble),
    [documentText, hasPreamble]
  )
  const label = shown.label ?? firstLabel

  const residualUnit = parseHeading(yHeading).unit
  const residuals = shown.hasResiduals
    ? residualUnit?.length
      ? `${t('line_fit_residual')} (${unitText(residualUnit)})`
      : t('line_fit_residual')
    : null
  const legend = shown.hasLegend ? legendNames : null
  const names = NAMES[model]
  const withLetter = ([name, letter]: [string, string]) =>
    `${t(name)} ${letter}`

  const makeCode = () => {
    if (!fit) return null
    const figure = figureCode({
      readings,
      fit,
      xlabel,
      ylabel,
      legend,
      residuals,
      logAxes: shown.logAxes,
      toZero: shown.toZero,
      caption,
      label,
      setsVersion,
    })
    const results = resultsLatex(fit, units, shown.digits)
    if (shown.extra === 'table') {
      const table = resultsTable(
        model,
        results,
        readings.length,
        {
          caption: t('line_fit_table_caption'),
          quantity: t('line_fit_table_quantity'),
          value: t('line_fit_table_value'),
          slope: t(names.slope[0]),
          intercept: t(names.intercept[0]),
          chiSquared: t('line_fit_table_per_freedom'),
          readings: t('line_fit_table_readings'),
        },
        tableLabel
      )
      return `${figure}\n\n${table}`
    }
    if (shown.extra === 'sentence') {
      const sentence = [
        t(SENTENCES[model], {
          model: `$${MODEL_LATEX[model]}$`,
          slope: `$${names.slope[1]} = ${results.slope}$`,
          intercept: `$a = ${results.intercept}$`,
        }),
        ...(results.rSquared === null
          ? []
          : [t('line_fit_sentence_r', { r: `$R^2 = ${results.rSquared}$` })]),
        ...(results.chiSquared === null
          ? []
          : [
              t('line_fit_sentence_chi', {
                chi: `$\\chi^2$`,
                value: `$${results.chiSquared}$`,
              }),
            ]),
      ]
      return `${figure}\n\n${sentence.join('\n')}`
    }
    return figure
  }
  const code = makeCode()

  const problemText = (problem: FitProblem) => {
    switch (problem.kind) {
      case 'few':
        return t('line_fit_problem_few')
      case 'same_x':
        return t('line_fit_problem_same_x')
      case 'zero_x':
        return t('line_fit_problem_zero_x')
      case 'not_positive':
        return t('line_fit_problem_not_positive', {
          rows: listOf(rowsOf(problem.at)),
        })
      case 'flat':
        return t('line_fit_problem_flat')
      case 'range':
        return t('line_fit_problem_range')
    }
  }

  const warnings: string[] = []
  if (bad.length > 0) {
    warnings.push(
      t('line_fit_bad_cells', {
        cells: bad
          .slice(0, 4)
          .map(({ row, text }) =>
            t('line_fit_bad_cell', { row: row + 1, text: text.slice(0, 20) })
          )
          .join(', '),
      })
    )
  }
  const leftOut = incomplete.filter(row => !bad.some(cell => cell.row === row))
  if (leftOut.length > 0 && readings.length > 0) {
    warnings.push(t('line_fit_incomplete_rows', { rows: listOf(leftOut) }))
  }
  if (fit) {
    if (fit.withoutError.length > 0) {
      warnings.push(
        t('line_fit_zero_errors', { rows: listOf(rowsOf(fit.withoutError)) })
      )
    }
    if (fit.far.length > 0) {
      warnings.push(
        t(
          fit.weights === 'none'
            ? 'line_fit_far_scatter'
            : 'line_fit_far_errors',
          { rows: listOf(rowsOf(fit.far)) }
        )
      )
    }
    if (fit.hasLargeErrors) warnings.push(t('line_fit_large_errors'))
    if (fit.freedom === 0) warnings.push(t('line_fit_no_freedom'))
    else if (fit.isExact) warnings.push(t('line_fit_exact'))
  }

  const verdict =
    fit?.chiSquared != null ? judge(fit.chiSquared, fit.freedom) : null
  const how = fit && explain(fit)
  const inText = (value: number, error: number | null, unit: Unit | null) =>
    textNumber(
      labNumber(value, error, shown.digits),
      unit ? unitText(unit) : ''
    )

  const far = useMemo(
    () => new Set(fit ? fit.far.map(i => readings[i].row) : []),
    [fit, readings]
  )
  const badByRow = useMemo(() => {
    const rows = new Map<number, string>()
    for (const { row, column } of bad) {
      rows.set(row, [rows.get(row), column].filter(v => v != null).join(','))
    }
    return rows
  }, [bad])

  const isReady = code !== null && shown === draft
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code && isReady) onInsert(code, codeNeeds(code))
  }

  const textField = (
    key: 'xlabel' | 'ylabel' | 'caption' | 'label' | 'pointsName' | 'lineName',
    name: string,
    value: string
  ) => (
    <OLFormGroup controlId={`line-fit-${key}`}>
      <OLFormLabel>{t(name)}</OLFormLabel>
      <OLFormControl
        autoComplete="off"
        value={draft[key] ?? value}
        onChange={event => change({ [key]: event.target.value })}
      />
    </OLFormGroup>
  )
  const checkbox = (
    key: 'hasResiduals' | 'logAxes' | 'toZero' | 'hasLegend',
    name: string
  ) => (
    <label className="line-fit-check">
      <input
        type="checkbox"
        checked={draft[key]}
        onChange={event => change({ [key]: event.target.checked })}
      />
      {t(name)}
    </label>
  )

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="line-fit-modal"
      dialogClassName="line-fit-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#line-fit-modal [data-cell="0,0"]'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('line_fit_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <form
          id={FORM_ID}
          className="line-fit"
          // a click beside the fields would focus the last button and scroll there
          tabIndex={-1}
          onSubmit={submit}
          noValidate
        >
          <section className="line-fit-input">
            {!hasPreamble && (
              <p className="line-fit-quiet">{t('line_fit_no_preamble')}</p>
            )}
            <div>
              <h3>{t('line_fit_readings')}</h3>
              <p className="line-fit-quiet">{t('line_fit_readings_help')}</p>
            </div>
            <div className="line-fit-buttons">
              <OLButton
                variant="secondary"
                size="sm"
                onClick={pasteFromClipboard}
              >
                {t('line_fit_paste')}
              </OLButton>
              <OLButton variant="secondary" size="sm" onClick={showFiles}>
                {t('line_fit_from_file')}
              </OLButton>
              <OLButton
                variant="secondary"
                size="sm"
                onClick={() =>
                  newTable(
                    exampleSheet(
                      t('line_fit_example_x'),
                      t('line_fit_example_y'),
                      t('line_fit_example_error')
                    )
                  )
                }
              >
                {t('line_fit_example')}
              </OLButton>
              {!isEmptySheet(draft.sheet) && (
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={() => newTable(emptySheet())}
                >
                  {t('line_fit_clear')}
                </OLButton>
              )}
            </div>
            {files.status === 'loading' && (
              <p className="line-fit-quiet" role="status">
                {t('line_fit_files_loading')}
              </p>
            )}
            {files.status === 'failed' && (
              <p className="line-fit-problem">{t('line_fit_files_failed')}</p>
            )}
            {files.status === 'ready' &&
              (files.paths.length === 0 ? (
                <p className="line-fit-quiet" role="status">
                  {t('line_fit_no_files')}
                </p>
              ) : (
                <OLFormSelect
                  aria-label={t('line_fit_file')}
                  value={path}
                  onChange={event => openFile(event.target.value)}
                >
                  <option value="">{t('line_fit_choose_file')}</option>
                  {files.paths.map(path => (
                    <option key={path} value={path}>
                      {path}
                    </option>
                  ))}
                </OLFormSelect>
              ))}
            <div role="alert">
              {message && <p className="line-fit-problem">{message}</p>}
            </div>
            <ReadingsGrid
              sheet={draft.sheet}
              far={far}
              bad={badByRow}
              onChange={changeSheet}
              onPaste={paste}
            />
            {isUnclear && (
              <p className="line-fit-note">
                {t(
                  commas === 'decimal'
                    ? 'line_fit_commas_decimal'
                    : 'line_fit_commas_thousands'
                )}{' '}
                <OLButton
                  variant="link"
                  size="sm"
                  onClick={() =>
                    change({
                      commas: commas === 'decimal' ? 'thousands' : 'decimal',
                    })
                  }
                >
                  {t('line_fit_commas_change')}
                </OLButton>
              </p>
            )}

            <div role="radiogroup" aria-labelledby={`${id}-model`}>
              <h3 id={`${id}-model`}>{t('line_fit_model')}</h3>
              <div className="line-fit-models">
                {MODELS.map(([value, name, formula]) => (
                  <label key={value} className="line-fit-model">
                    <input
                      type="radio"
                      className="visually-hidden"
                      name={`${id}-model`}
                      value={value}
                      checked={draft.model === value}
                      onChange={() => change({ model: value })}
                    />
                    <span>
                      <strong>{t(name)}</strong>
                      <span className="line-fit-formula">{formula}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div>
              <h3>{t('line_fit_figure')}</h3>
              <div className="line-fit-checks">
                {checkbox('hasResiduals', 'line_fit_show_residuals')}
                {canHaveLogAxes(draft.model) &&
                  checkbox('logAxes', 'line_fit_log_axes')}
                {draft.model !== 'power' &&
                  checkbox('toZero', 'line_fit_to_zero')}
              </div>
              <div className="line-fit-fields">
                {textField('xlabel', 'line_fit_xlabel', xlabel)}
                {textField('ylabel', 'line_fit_ylabel', ylabel)}
              </div>
              {textField('caption', 'line_fit_caption', caption)}
              <OLFormGroup controlId="line-fit-extra">
                <OLFormLabel>{t('line_fit_extra')}</OLFormLabel>
                <OLFormSelect
                  value={draft.extra}
                  onChange={event =>
                    change({ extra: event.target.value as Extra })
                  }
                >
                  <option value="none">{t('line_fit_extra_none')}</option>
                  <option value="sentence">
                    {t('line_fit_extra_sentence')}
                  </option>
                  <option value="table">{t('line_fit_extra_table')}</option>
                </OLFormSelect>
              </OLFormGroup>
              <details>
                <summary>{t('line_fit_more')}</summary>
                <div className="line-fit-checks">
                  {checkbox('hasLegend', 'line_fit_legend')}
                </div>
                <div className="line-fit-fields">
                  {textField(
                    'pointsName',
                    'line_fit_points_name',
                    legendNames.points
                  )}
                  {textField(
                    'lineName',
                    'line_fit_line_name',
                    legendNames.line
                  )}
                  {textField('label', 'line_fit_label', label)}
                  <OLFormGroup controlId="line-fit-digits">
                    <OLFormLabel>{t('line_fit_digits')}</OLFormLabel>
                    <OLFormSelect
                      value={draft.digits}
                      onChange={event => {
                        const { value } = event.target
                        change({
                          digits:
                            value === '1' ? 1 : value === '2' ? 2 : 'auto',
                        })
                      }}
                    >
                      <option value="auto">{t('line_fit_digits_auto')}</option>
                      <option value="1">{t('line_fit_digits_one')}</option>
                      <option value="2">{t('line_fit_digits_two')}</option>
                    </OLFormSelect>
                  </OLFormGroup>
                </div>
              </details>
            </div>
          </section>

          <section
            className="line-fit-output"
            aria-label={t('line_fit_result')}
          >
            <div className="line-fit-paper">
              {fit ? (
                <FitPlot
                  readings={readings}
                  fit={fit}
                  xlabel={xlabel}
                  ylabel={ylabel}
                  legend={legend}
                  residuals={residuals}
                  logAxes={shown.logAxes}
                  toZero={shown.toZero}
                />
              ) : (
                <p className="line-fit-empty" role="status">
                  {'problem' in result && problemText(result.problem)}
                </p>
              )}
            </div>
            {fit && (
              <dl className="line-fit-results" aria-live="polite">
                <div className="line-fit-main">
                  <dt>{withLetter(names.slope)}</dt>
                  <dd data-testid="line-fit-slope">
                    {inText(fit.slope, fit.slopeError, units.slope)}
                  </dd>
                </div>
                {model !== 'origin' && (
                  <div className="line-fit-main">
                    <dt>{withLetter(names.intercept)}</dt>
                    <dd data-testid="line-fit-intercept">
                      {inText(
                        fit.intercept,
                        fit.interceptError,
                        units.intercept
                      )}
                    </dd>
                  </div>
                )}
                {fit.rSquared !== null && (
                  <div>
                    <dt>R²</dt>
                    <dd data-testid="line-fit-r">
                      {rSquaredText(fit.rSquared)}
                    </dd>
                  </div>
                )}
                {fit.chiSquared !== null && fit.freedom > 0 && (
                  <div>
                    <dt>{t('line_fit_chi')}</dt>
                    <dd data-testid="line-fit-chi">
                      {textNumber(plainNumber(fit.chiSquared / fit.freedom, 3))}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {verdict && (
              <p className="line-fit-quiet">{t(VERDICTS[verdict])}</p>
            )}
            <div role="status">
              {warnings.map(warning => (
                <p key={warning} className="line-fit-note">
                  {warning}
                </p>
              ))}
            </div>
            {how && (
              <details>
                <summary>{t('line_fit_how')}</summary>
                {how.sentences.map(sentence => (
                  <p key={sentence}>{t(sentence)}</p>
                ))}
                <ul className="line-fit-formulas">
                  {how.formulas.map(formula => (
                    <li key={formula}>{formula}</li>
                  ))}
                </ul>
              </details>
            )}
            {code && (
              <details>
                <summary>{t('latex_to_insert')}</summary>
                <pre data-testid="line-fit-code">
                  <code>{code}</code>
                </pre>
              </details>
            )}
          </section>
        </form>
      </OLModalBody>
      <OLModalFooter>
        {labelName(label) !== '' && caption.trim() === '' && (
          <span className="line-fit-quiet me-auto">
            {t('line_fit_label_needs_caption')}
          </span>
        )}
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
