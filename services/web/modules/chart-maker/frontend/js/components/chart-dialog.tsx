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
import {
  freeLabel,
  labelName,
  needsVersion,
} from '../../../../line-fit/frontend/js/figure-code'
import {
  plainNumber,
  textNumber,
} from '../../../../line-fit/frontend/js/lab-numbers'
import { FileTooLarge } from '../../../../line-fit/frontend/js/project-file'
import {
  commasAreUnclear,
  TableProblem,
} from '../../../../line-fit/frontend/js/table-reading'
import { readPageSize } from '../../../../table-fit/frontend/js/page-size'
import { parseHeading } from '../../../../line-fit/frontend/js/units'
import { chartCode, chartNeeds, preambleLines, Texts } from '../chart-code'
import {
  columnLetter,
  emptySheet,
  isEmptySheet,
  MAX_ROWS,
  numberColumns,
  readSheet,
  roomy,
  Sheet,
  sheetOfSelection,
  withPasted,
} from '../chart-data'
import { PALETTES, Palette } from '../colours'
import { ChartKind, Curve, Draft, newCurve, newDraft, workOut } from '../draft'
import { example } from '../examples'
import { GOOD_SLICES, LegendPlace, PlanProblem, Size } from '../plan'
import { MAX_CLASSES, QuartileMethod } from '../statistics'
import ChartPicture from './chart-picture'
import CurveList from './curve-list'
import DataGrid from './data-grid'
import KindIcon from './kind-icon'
import '../../stylesheets/chart-maker.scss'

const FORM_ID = 'chart-form'

// Kept until the page is left, so that closing the dialog loses no data
let keptDraft: Draft | null = null
export const forgetDraft = () => {
  keptDraft = null
}

const KINDS: [ChartKind, string, string][] = [
  ['bar', 'chart_kind_bar', 'chart_data_bar'],
  ['histogram', 'chart_kind_histogram', 'chart_data_histogram'],
  ['box', 'chart_kind_box', 'chart_data_box'],
  ['pie', 'chart_kind_pie', 'chart_data_pie'],
  ['curves', 'chart_kind_curves', 'chart_data_curves'],
]

const USES: Record<string, string> = {
  names: 'chart_use_names',
  numbers: 'chart_use_numbers',
  readings: 'chart_use_readings',
  group: 'chart_use_group',
  x: 'chart_use_x',
  y: 'chart_use_y',
}

const LEGENDS: [LegendPlace, string][] = [
  ['above', 'chart_legend_above'],
  ['north west', 'chart_legend_north_west'],
  ['north east', 'chart_legend_north_east'],
  ['south west', 'chart_legend_south_west'],
  ['south east', 'chart_legend_south_east'],
  ['none', 'chart_legend_none'],
]

const TOO_MANY = {
  bars: 'chart_problem_many_bars',
  series: 'chart_problem_many_series',
  slices: 'chart_problem_many_slices',
  groups: 'chart_problem_many_groups',
}

const PALETTE_NAMES: Record<Palette, string> = {
  colours: 'chart_palette_colours',
  blues: 'chart_palette_blues',
  greys: 'chart_palette_greys',
}

type FilesState =
  | { status: 'closed' | 'loading' | 'failed' }
  | { status: 'ready'; paths: string[] }

// A word in the middle of a caption; pH and DNA stay as they are
const inSentence = (name: string) =>
  /^\p{Lu}\p{Ll}{2}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name

/** A label without its unit, also one such as (Rs) that no list has */
const nameOf = (label: string) =>
  parseHeading(label).name.replace(/(\S)\s*\([^()]{1,10}\)$/, '$1')

/** Draws a chart from a small table or from functions */
export default function ChartDialog({
  hasPreamble,
  selection,
  documentText,
  listFiles,
  readFile,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  /** The selected text, which may be a table */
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
    if (!sheet && keptDraft) return keptDraft
    const page = readPageSize(hasPreamble ? documentText : null)
    const draft = newDraft()
    return {
      ...draft,
      // a slide or one of two columns has little room
      size: page.beamer || page.twoColumns ? 'small' : draft.size,
      sheet: sheet ?? draft.sheet,
    }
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
  const newTable = (sheet: Sheet, more: Partial<Draft> = {}) => {
    setMessage(null)
    setDraft(draft => {
      const next = {
        ...draft,
        sheet,
        commas: null,
        column: null,
        title: '',
        xlabel: null,
        ylabel: null,
        caption: null,
        ...more,
      }
      // data that was brought while there are only functions is to be seen
      if (
        draft.kind === 'curves' &&
        !more.curves &&
        !isEmptySheet(sheet) &&
        !draft.curves.some(({ kind }) => kind === 'data')
      ) {
        const used = draft.curves.filter(({ text }) => text.trim() !== '')
        next.curves = [
          ...used,
          newCurve(used, 'data', numberColumns(sheet, 'decimal')),
        ]
      }
      return next
    })
  }
  const showProblem = (problem: TableProblem) =>
    setMessage(
      problem.kind === 'rows'
        ? t('chart_too_many_rows', { rows: problem.count, most: MAX_ROWS })
        : t('chart_no_table')
    )

  const paste = (text: string, row: number, column: number) => {
    const result = withPasted(draft.sheet, text, row, column)
    if ('problem' in result) showProblem(result.problem)
    else if (row <= 0 && column === 0) newTable(result.sheet)
    else changeSheet(() => result.sheet)
  }

  const takeText = (text: string) => {
    const result = readSheet(text)
    if ('problem' in result) showProblem(result.problem)
    else newTable(roomy(result.table))
  }

  const pasteFromClipboard = async () => {
    try {
      takeText(await navigator.clipboard.readText())
    } catch (error) {
      debugConsole.error(error)
      setMessage(t('chart_paste_by_keys'))
      document.querySelector<HTMLElement>('[data-cell="0,0"]')?.focus()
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

  const openFile = async (path: string) => {
    setPath(path)
    setMessage(null)
    if (!path) return
    try {
      takeText(await readFile(path))
    } catch (error) {
      debugConsole.error(error)
      setMessage(
        error instanceof FileTooLarge
          ? t('chart_file_too_large', { most: MAX_ROWS })
          : t('chart_file_failed')
      )
    }
  }

  const fillExample = () => {
    const { sheet, ...more } = example(draft.kind, {
      bar: t('chart_example_bar'),
      histogram: t('chart_example_histogram'),
      box: t('chart_example_box'),
      pie: t('chart_example_pie'),
      curves: t('chart_example_curves'),
    })
    newTable(sheet!, more)
  }

  // the labels go along with their axes
  const turnBars = (horizontal: boolean) =>
    setDraft(draft => ({
      ...draft,
      horizontal,
      xlabel: draft.ylabel,
      ylabel: draft.xlabel,
    }))

  const addCurve = (kind: Curve['kind']) =>
    setDraft(draft => ({
      ...draft,
      curves: [
        ...draft.curves,
        newCurve(draft.curves, kind, numberColumns(draft.sheet, 'decimal')),
      ],
    }))

  // typing stays quick while the picture of many readings follows
  const shown = useDeferredValue(draft)
  const worked = useMemo(
    () =>
      workOut(shown, {
        other: t('chart_other'),
        count: t('chart_count'),
        percent: t('chart_percent'),
      }),
    [shown, t]
  )
  const { planned, suggested, commas, bad } = worked
  const plan = 'plan' in planned ? planned.plan : null
  const problem = 'problem' in planned ? planned.problem : null
  const { kind } = shown

  const xlabel = shown.xlabel ?? suggested.xlabel
  const ylabel = shown.ylabel ?? suggested.ylabel
  const suggestedCaption = () => {
    if (kind === 'histogram') {
      return xlabel
        ? t('chart_caption_histogram', { x: inSentence(nameOf(xlabel)) })
        : ''
    }
    const about =
      kind === 'pie'
        ? suggested.about
        : shown.horizontal && kind === 'bar'
          ? { x: nameOf(ylabel), y: nameOf(xlabel) }
          : { x: nameOf(xlabel), y: nameOf(ylabel) }
    if (!about?.y) return ''
    if (!about.x) {
      return kind === 'box'
        ? t('chart_caption_histogram', { x: inSentence(about.y) })
        : ''
    }
    if (about.x === '$x$' && about.y === '$y$') return ''
    return t(kind === 'curves' ? 'chart_caption_curves' : 'chart_caption_by', {
      x: inSentence(about.x),
      y: about.y,
    })
  }
  const caption = shown.caption ?? suggestedCaption()
  const firstLabel = useMemo(
    () => freeLabel(documentText, 'fig:chart'),
    [documentText]
  )
  const label = shown.label ?? firstLabel
  const setsVersion = useMemo(
    () => needsVersion(documentText, hasPreamble),
    [documentText, hasPreamble]
  )
  const texts: Texts = useMemo(
    () => ({ title: shown.title, xlabel, ylabel, caption, label }),
    [caption, label, shown.title, xlabel, ylabel]
  )
  const code = useMemo(
    () => (plan ? chartCode(plan, texts, setsVersion) : null),
    [plan, setsVersion, texts]
  )

  const isBlank = isEmptySheet(shown.sheet)
  const problemText = (problem: PlanProblem) => {
    switch (problem.kind) {
      case 'no_data':
      case 'no_numbers_beside_names':
        if (kind === 'curves') return t('chart_empty_curves')
        return isBlank || problem.kind === 'no_data'
          ? t('chart_empty')
          : t('chart_problem_names')
      case 'negative':
        return t(kind === 'pie' ? 'chart_problem_pie' : 'chart_problem_stacked')
      case 'zero':
        return t('chart_problem_zero')
      case 'too_many':
        return t(TOO_MANY[problem.what], { most: problem.most })
      case 'all_equal':
        return t('chart_problem_equal')
      case 'few_readings':
        return t(kind === 'box' ? 'chart_problem_few_box' : 'chart_problem_few')
      case 'not_positive':
        return t('chart_problem_not_positive', { axis: problem.axis })
      case 'range':
        return t('chart_problem_ends')
      case 'nothing_to_see':
        return t('chart_problem_nothing')
      case 'too_fast':
        return t('chart_problem_waves')
      case 'close_values':
        return t('chart_problem_close', { axis: problem.axis })
    }
  }

  const warnings: ReactNode[] = []
  if (bad.length > 0) {
    warnings.push(
      t('chart_bad_cells', {
        cells: bad
          .slice(0, 4)
          .map(
            ({ row, column, text }) =>
              `${columnLetter(column)}${row + 1} "${text.slice(0, 20)}"`
          )
          .join(', '),
      })
    )
  }
  if (code && /[\u0900-\u097f]/.test(code)) warnings.push(t('chart_hindi'))
  if (worked.hasGaps) warnings.push(t('chart_gaps'))
  if (plan?.kind === 'pie' && plan.slices.length > GOOD_SLICES) {
    warnings.push(
      <>
        {t('chart_many_slices', { count: plan.slices.length })}{' '}
        <OLButton
          variant="link"
          size="sm"
          onClick={() => change({ joinSmall: true })}
        >
          {t('chart_join_small')}
        </OLButton>
      </>
    )
  }
  if (plan?.kind === 'bar' && plan.names.turned) {
    warnings.push(
      <>
        {t('chart_long_names')}{' '}
        <OLButton variant="link" size="sm" onClick={() => turnBars(true)}>
          {t('chart_lay_down')}
        </OLButton>
      </>
    )
  }
  if (commasAreUnclear(shown.sheet.rows.flat())) {
    warnings.push(
      <>
        {t(
          commas === 'decimal'
            ? 'chart_commas_decimal'
            : 'chart_commas_thousands'
        )}{' '}
        <OLButton
          variant="link"
          size="sm"
          onClick={() =>
            change({ commas: commas === 'decimal' ? 'thousands' : 'decimal' })
          }
        >
          {t('chart_commas_change')}
        </OLButton>
      </>
    )
  }

  const badByRow = useMemo(() => {
    const rows = new Map<number, string>()
    for (const { row, column } of bad) {
      rows.set(row, [rows.get(row), column].filter(v => v != null).join(','))
    }
    return rows
  }, [bad])
  const uses = draft.sheet.heads.map((_, column) => {
    const use = worked.uses.get(column)
    return use ? t(USES[use]) : ''
  })
  const histogramColumns = numberColumns(shown.sheet, commas)

  const isReady = code !== null && shown === draft
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code && isReady) onInsert(code, chartNeeds(code))
  }

  const textField = (
    key: 'title' | 'xlabel' | 'ylabel' | 'caption' | 'label',
    name: string,
    value: string
  ) => (
    <OLFormGroup controlId={`chart-${key}`}>
      <OLFormLabel>{t(name)}</OLFormLabel>
      <OLFormControl
        autoComplete="off"
        value={draft[key] ?? value}
        onChange={event => change({ [key]: event.target.value })}
      />
    </OLFormGroup>
  )
  const checkbox = (
    key:
      | 'hasValues'
      | 'inPercent'
      | 'hasCurve'
      | 'toEnds'
      | 'joinSmall'
      | 'logX'
      | 'logY'
      | 'patterns'
      | 'grid',
    name: string
  ) => (
    <label className="chart-check">
      <input
        type="checkbox"
        checked={draft[key]}
        onChange={event => change({ [key]: event.target.checked })}
      />
      {t(name)}
    </label>
  )
  const select = <T extends string>(
    key: string,
    name: string,
    value: T,
    choices: [T, string][],
    onChange: (value: T) => void
  ) => (
    <OLFormGroup controlId={`chart-${key}`}>
      <OLFormLabel>{name}</OLFormLabel>
      <OLFormSelect
        value={value}
        onChange={event => onChange(event.target.value as T)}
      >
        {choices.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </OLFormSelect>
    </OLFormGroup>
  )
  const rangeField = (key: 'xFrom' | 'xTo' | 'yFrom' | 'yTo', name: string) => (
    <OLFormGroup controlId={`chart-${key}`}>
      <OLFormLabel>{t(name)}</OLFormLabel>
      <OLFormControl
        autoComplete="off"
        placeholder={t('chart_automatic')}
        value={draft[key]}
        onChange={event => change({ [key]: event.target.value })}
      />
    </OLFormGroup>
  )

  const hasLegend =
    (kind === 'bar' && plan?.kind === 'bar' && plan.series.length > 1) ||
    (kind === 'curves' && draft.curves.length > 1) ||
    kind === 'pie'
  const legends =
    kind === 'curves'
      ? LEGENDS
      : LEGENDS.filter(([place]) => place === 'above' || place === 'none')
  const showsGrid =
    draft.kind !== 'curves' ||
    draft.curves.some(({ kind }) => kind === 'data') ||
    !isEmptySheet(draft.sheet)
  const classes = plan?.kind === 'histogram' ? plan.classes.counts.length : 0
  const setClasses = (count: number) =>
    change({ classes: Math.min(MAX_CLASSES, Math.max(1, count)) })
  const readable = (value: number) => textNumber(plainNumber(value, 4))

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="chart-modal"
      dialogClassName="chart-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#chart-modal .chart-kinds input:checked'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('chart_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1}>
        <form
          id={FORM_ID}
          className="chart-maker"
          // a click beside the fields would focus the last button and scroll there
          tabIndex={-1}
          onSubmit={submit}
          noValidate
        >
          <section className="chart-input">
            <div
              role="radiogroup"
              aria-label={t('chart_kind')}
              className="chart-kinds"
            >
              {KINDS.map(([value, name]) => (
                <label key={value}>
                  <input
                    type="radio"
                    className="visually-hidden"
                    name={`${id}-kind`}
                    value={value}
                    checked={draft.kind === value}
                    onChange={() => {
                      setMessage(null)
                      change({
                        kind: value,
                        xlabel: null,
                        ylabel: null,
                        caption: null,
                      })
                    }}
                  />
                  <span>
                    <KindIcon kind={value} />
                    {t(name)}
                  </span>
                </label>
              ))}
            </div>

            {draft.kind === 'curves' && (
              <div>
                <h3>{t('chart_curves')}</h3>
                <p className="chart-quiet">{t('chart_curves_help')}</p>
                <CurveList
                  curves={draft.curves}
                  sheet={draft.sheet}
                  names={worked.curveNames}
                  problems={worked.curveProblems}
                  onChange={curves => change({ curves })}
                  onAdd={addCurve}
                />
              </div>
            )}

            <div>
              <h3>{t('chart_data')}</h3>
              <p className="chart-quiet">
                {t(KINDS.find(([value]) => value === draft.kind)![2])}
              </p>
            </div>
            <div className="chart-sources">
              <div className="chart-buttons">
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={pasteFromClipboard}
                >
                  {t('chart_paste')}
                </OLButton>
                <OLButton variant="secondary" size="sm" onClick={showFiles}>
                  {t('chart_from_file')}
                </OLButton>
                <OLButton variant="secondary" size="sm" onClick={fillExample}>
                  {t('chart_example')}
                </OLButton>
                {!isEmptySheet(draft.sheet) && (
                  <OLButton
                    variant="secondary"
                    size="sm"
                    onClick={() => newTable(emptySheet())}
                  >
                    {t('chart_clear')}
                  </OLButton>
                )}
              </div>
              {files.status === 'loading' && (
                <p className="chart-quiet" role="status">
                  {t('chart_files_loading')}
                </p>
              )}
              {files.status === 'failed' && (
                <p className="chart-problem">{t('chart_files_failed')}</p>
              )}
              {files.status === 'ready' &&
                (files.paths.length === 0 ? (
                  <p className="chart-quiet" role="status">
                    {t('chart_no_files')}
                  </p>
                ) : (
                  <OLFormSelect
                    aria-label={t('chart_from_file')}
                    value={path}
                    onChange={event => openFile(event.target.value)}
                  >
                    <option value="">{t('chart_choose_file')}</option>
                    {files.paths.map(path => (
                      <option key={path} value={path}>
                        {path}
                      </option>
                    ))}
                  </OLFormSelect>
                ))}
              <div role="alert">
                {message && <p className="chart-problem">{message}</p>}
              </div>
            </div>
            {showsGrid && (
              <DataGrid
                sheet={draft.sheet}
                uses={uses}
                bad={badByRow}
                onChange={changeSheet}
                onPaste={paste}
              />
            )}

            {draft.kind === 'bar' && (
              <div className="chart-checks">
                {(plan?.kind !== 'bar' ||
                  plan.series.length > 1 ||
                  draft.stacked) && (
                  <label className="chart-check">
                    <input
                      type="checkbox"
                      checked={draft.stacked}
                      onChange={event =>
                        change({ stacked: event.target.checked })
                      }
                    />
                    {t('chart_stacked')}
                  </label>
                )}
                <label className="chart-check">
                  <input
                    type="checkbox"
                    checked={draft.horizontal}
                    onChange={event => turnBars(event.target.checked)}
                  />
                  {t('chart_horizontal')}
                </label>
                {checkbox('hasValues', 'chart_values')}
              </div>
            )}
            {draft.kind === 'histogram' && (
              <>
                <div className="chart-classes">
                  <span id={`${id}-classes`}>{t('chart_classes')}</span>
                  <div role="group" aria-labelledby={`${id}-classes`}>
                    <button
                      type="button"
                      aria-label={t('chart_fewer')}
                      disabled={!classes || classes <= 1}
                      onClick={() => setClasses(classes - 1)}
                    >
                      −
                    </button>
                    <output aria-live="polite">{classes || '–'}</output>
                    <button
                      type="button"
                      aria-label={t('chart_more')}
                      disabled={!classes || classes >= MAX_CLASSES}
                      onClick={() => setClasses(classes + 1)}
                    >
                      +
                    </button>
                  </div>
                  {draft.classes === null ? (
                    <span className="chart-quiet">
                      {t('chart_classes_chosen')}
                    </span>
                  ) : (
                    <OLButton
                      variant="link"
                      size="sm"
                      onClick={() => change({ classes: null })}
                    >
                      {t('chart_classes_auto')}
                    </OLButton>
                  )}
                </div>
                {histogramColumns.length > 1 &&
                  select(
                    'column',
                    t('chart_readings_column'),
                    String(
                      [...worked.uses].find(
                        ([, use]) => use === 'readings'
                      )?.[0] ?? 0
                    ),
                    histogramColumns.map(column => [
                      String(column),
                      `${columnLetter(column)} ${draft.sheet.heads[column] ?? ''}`,
                    ]),
                    value => change({ column: Number(value), xlabel: null })
                  )}
                <div className="chart-checks">
                  {checkbox('inPercent', 'chart_in_percent')}
                  {checkbox('hasCurve', 'chart_normal_curve')}
                </div>
              </>
            )}
            {draft.kind === 'box' && (
              <div>
                {select<QuartileMethod>(
                  'method',
                  t('chart_quartiles'),
                  draft.method,
                  [
                    ['inclusive', t('chart_quartiles_inclusive')],
                    ['halves', t('chart_quartiles_halves')],
                  ],
                  method => change({ method })
                )}
                {checkbox('toEnds', 'chart_whiskers_to_ends')}
              </div>
            )}
            {draft.kind === 'pie' && (
              <div className="chart-checks">
                {checkbox('joinSmall', 'chart_join')}
              </div>
            )}

            <div className="chart-late">
              <h3>{t('chart_texts')}</h3>
              {draft.kind !== 'pie' && (
                <div className="chart-fields">
                  {textField('xlabel', 'chart_xlabel', xlabel)}
                  {textField('ylabel', 'chart_ylabel', ylabel)}
                </div>
              )}
              {textField('caption', 'chart_caption', caption)}
              <div className="chart-fields">
                {textField('title', 'chart_heading_above', '')}
                {textField('label', 'chart_label', label)}
              </div>
            </div>

            <div className="chart-late">
              <h3>{t('chart_look')}</h3>
              <div className="chart-fields">
                {select<Size>(
                  'size',
                  t('chart_size'),
                  draft.size,
                  [
                    ['small', t('chart_size_small')],
                    ['normal', t('chart_size_normal')],
                    ['wide', t('chart_size_wide')],
                  ],
                  size => change({ size })
                )}
                {draft.kind !== 'curves' &&
                  select<Palette>(
                    'palette',
                    t('chart_palette'),
                    draft.palette,
                    PALETTES.map(palette => [
                      palette,
                      t(PALETTE_NAMES[palette]),
                    ]),
                    palette => change({ palette })
                  )}
                {hasLegend &&
                  select<LegendPlace>(
                    'legend',
                    t('chart_legend'),
                    legends.some(([place]) => place === draft.legend)
                      ? draft.legend
                      : 'above',
                    legends.map(([place, name]) => [
                      place,
                      t(
                        draft.kind === 'pie' && place === 'above'
                          ? 'chart_legend_beside'
                          : name
                      ),
                    ]),
                    legend => change({ legend })
                  )}
              </div>
              <div className="chart-checks">
                {draft.kind !== 'curves' &&
                  checkbox('patterns', 'chart_patterns')}
                {draft.kind !== 'pie' && checkbox('grid', 'chart_grid_lines')}
                {draft.kind === 'curves' && (
                  <>
                    {checkbox('logX', 'chart_log_x')}
                    {checkbox('logY', 'chart_log_y')}
                  </>
                )}
              </div>
              {draft.kind === 'curves' && (
                <div className="chart-ranges">
                  {rangeField('xFrom', 'chart_x_from')}
                  {rangeField('xTo', 'chart_x_to')}
                  {rangeField('yFrom', 'chart_y_from')}
                  {rangeField('yTo', 'chart_y_to')}
                </div>
              )}
            </div>
          </section>

          <section className="chart-output" aria-label={t('chart_result')}>
            <div className="chart-paper">
              {plan ? (
                <>
                  <ChartPicture plan={plan} texts={texts} />
                  {caption.trim() && (
                    <p className="chart-shown-caption">
                      {t('chart_shown_caption', {
                        caption: caption.replace(/\$/g, ''),
                      })}
                    </p>
                  )}
                </>
              ) : (
                <div className="chart-empty">
                  <KindIcon kind={draft.kind} />
                  <p role="status">{problem && problemText(problem)}</p>
                  {isBlank && draft.kind !== 'curves' && (
                    <OLButton
                      variant="secondary"
                      size="sm"
                      onClick={fillExample}
                    >
                      {t('chart_show_example')}
                    </OLButton>
                  )}
                </div>
              )}
            </div>
            {plan?.kind === 'histogram' && (
              <p className="chart-quiet" data-testid="chart-summary">
                {t('chart_summary', {
                  count: plan.readings.count,
                  mean: readable(plan.readings.mean),
                  spread: readable(plan.readings.spread ?? 0),
                })}{' '}
                {t('chart_edges')}
              </p>
            )}
            {plan?.kind === 'box' && (
              <p className="chart-quiet">
                {t(
                  plan.method === 'inclusive'
                    ? 'chart_box_inclusive'
                    : 'chart_box_halves'
                )}{' '}
                {t(plan.toEnds ? 'chart_box_ends' : 'chart_box_reach')}
              </p>
            )}
            {plan?.kind === 'pie' && (
              <p className="chart-quiet">{t('chart_shares')}</p>
            )}
            <div role="status">
              {warnings.map((warning, i) => (
                <p key={i} className="chart-note">
                  {warning}
                </p>
              ))}
            </div>
            {!hasPreamble && code && (
              <div className="chart-needs">
                <p>{t('chart_no_preamble')}</p>
                <pre>
                  <code>{preambleLines(chartNeeds(code))}</code>
                </pre>
              </div>
            )}
            {code && (
              <details>
                <summary>{t('latex_to_insert')}</summary>
                <pre data-testid="chart-code">
                  <code>{code}</code>
                </pre>
              </details>
            )}
          </section>
        </form>
      </OLModalBody>
      <OLModalFooter>
        {code && labelName(label) !== '' && caption.trim() === '' && (
          <span className="chart-quiet me-auto">
            {t('chart_label_needs_caption')}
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
