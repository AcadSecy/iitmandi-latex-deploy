import {
  DragEvent,
  FormEvent,
  ReactNode,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { FileXls, UploadSimple } from '@phosphor-icons/react'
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
} from '../../../../line-fit/frontend/js/figure-code'
import type { PageSize } from '../../../../table-fit/frontend/js/page-size'
import type { DateOrder } from '../number-format'
import { ENDINGS, MAX_FILE, openFile } from '../read-file'
import {
  Book,
  FileProblem,
  filledRange,
  MAX_COLUMNS,
  MAX_ROWS,
  Problem,
  Range,
  rangeName,
  readRange,
  Sheet,
  withWholeMerges,
} from '../sheet'
import {
  hasHindi,
  Lines,
  looksLikeHead,
  makeTable,
  ROWS_ON_PAGE,
  tableCode,
  tableNeeds,
  TextSize,
} from '../table'
import CellGrid from './cell-grid'
import TablePreview from './table-preview'
import '../../stylesheets/excel-table.scss'

const FORM_ID = 'excel-table-form'
/** More is no table that somebody reads */
const MAX_CELLS = 12000

type Opened = {
  book: Book
  file: string
  index: number
  sheet: Sheet
  range: Range
}
type Choices = {
  /** null goes by the cells */
  hasHead: boolean | null
  lines: Lines
  size: TextSize
  dates: DateOrder
  isLong: boolean
  caption: string | null
  label: string | null
}

const newChoices = (): Choices => ({
  hasHead: null,
  lines: 'booktabs',
  size: 'normal',
  dates: 'day',
  isLong: false,
  caption: null,
  label: null,
})

// Kept until the page is left, so that a second table of the same file is
// quick to take
let kept: { opened: Opened; choices: Choices } | null = null
export const forgetFile = () => {
  kept = null
}

const PROBLEMS: Record<Problem, string> = {
  old_excel: 'excel_table_problem_old',
  locked: 'excel_table_problem_locked',
  unknown_kind: 'excel_table_problem_kind',
  damaged: 'excel_table_problem_damaged',
  too_large: 'excel_table_problem_large',
  no_sheets: 'excel_table_problem_no_sheets',
  old_browser: 'excel_table_problem_browser',
}

const SMALLER: Record<TextSize, TextSize | null> = {
  normal: 'small',
  small: 'footnotesize',
  footnotesize: null,
}

const isPlainName = (name: string) => /^(?:sheet|tabelle)\s*\d*$/i.test(name)

const hasFinger = () =>
  window.matchMedia?.('(pointer: coarse)').matches ?? false

/** Turns cells of a spreadsheet into a table */
export default function ExcelTableDialog({
  hasPreamble,
  documentText,
  page,
  projectFiles,
  readProjectFile,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  documentText: string
  page: PageSize
  /** The paths of the files in the project that can be read */
  projectFiles: string[]
  readProjectFile: (path: string) => Promise<Uint8Array>
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [opened, setOpened] = useState<Opened | null>(kept?.opened ?? null)
  const [choices, setChoices] = useState<Choices>(
    () => kept?.choices ?? newChoices()
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [isOver, setIsOver] = useState(false)
  const [rangeText, setRangeText] = useState<string | null>(null)
  // only the last file that was asked for counts
  const turn = useRef(0)
  useEffect(
    () => () => {
      turn.current = -1
    },
    []
  )

  useEffect(() => {
    if (opened) kept = { opened, choices }
  }, [choices, opened])

  const change = (next: Partial<Choices>) =>
    setChoices(choices => ({ ...choices, ...next }))

  const showSheet = async (book: Book, file: string, index: number) => {
    const sheet = await book.read(index)
    return { book, file, index, sheet, range: filledRange(sheet) }
  }

  const take = async (name: string, read: () => Promise<Uint8Array>) => {
    const mine = ++turn.current
    setBusy(name)
    setProblem(null)
    try {
      const bytes = await read()
      const book = await openFile(bytes, name)
      const next = await showSheet(book, name, 0)
      if (turn.current !== mine) return
      setOpened(next)
      setRangeText(null)
      setChoices(({ lines, size, dates }) => ({
        ...newChoices(),
        lines,
        size,
        dates,
      }))
    } catch (error) {
      if (turn.current !== mine) return
      if (error instanceof FileProblem) {
        setProblem(t(PROBLEMS[error.problem]))
      } else {
        debugConsole.error(error)
        setProblem(t('excel_table_problem_reading'))
      }
    } finally {
      if (turn.current === mine) setBusy(null)
    }
  }

  const takeFile = (file: File | undefined) => {
    if (!file) return
    take(file.name, async () => {
      if (/\.xls$/i.test(file.name) && file.size > MAX_FILE) {
        throw new FileProblem('old_excel')
      }
      if (file.size > MAX_FILE) throw new FileProblem('too_large')
      return new Uint8Array(await file.arrayBuffer())
    })
  }

  const changeSheet = async (index: number) => {
    if (!opened) return
    const mine = ++turn.current
    setBusy(opened.file)
    setProblem(null)
    try {
      const next = await showSheet(opened.book, opened.file, index)
      if (turn.current !== mine) return
      setOpened(next)
      setRangeText(null)
      change({ hasHead: null, caption: null, isLong: false })
    } catch (error) {
      if (turn.current !== mine) return
      setProblem(
        t(
          error instanceof FileProblem
            ? PROBLEMS[error.problem]
            : 'excel_table_problem_reading'
        )
      )
    } finally {
      if (turn.current === mine) setBusy(null)
    }
  }

  const drop = {
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      setIsOver(true)
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setIsOver(false)
      }
    },
    onDrop: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      setIsOver(false)
      takeFile(event.dataTransfer.files[0])
    },
  }

  const sheet = opened?.sheet
  const isEmpty = sheet !== undefined && sheet.rowCount === 0
  const setRange = (range: Range) => {
    setRangeText(null)
    setOpened(opened => (opened ? { ...opened, range } : opened))
  }
  const typeRange = (text: string) => {
    setRangeText(text)
    const typed = readRange(text)
    if (!sheet || !typed) return
    if (typed.bottom >= sheet.rowCount || typed.right >= sheet.columnCount) {
      return
    }
    setOpened(
      opened =>
        opened && { ...opened, range: withWholeMerges(typed, sheet.merges) }
    )
  }
  const typed = rangeText === null ? null : readRange(rangeText)
  const isWrongRange =
    rangeText !== null &&
    sheet !== undefined &&
    (!typed ||
      typed.bottom >= sheet.rowCount ||
      typed.right >= sheet.columnCount)

  // dragging stays quick while the table of many cells follows
  const range = useDeferredValue(opened?.range)
  const shownSheet = useDeferredValue(sheet)
  const cellCount = range
    ? (range.bottom - range.top + 1) * (range.right - range.left + 1)
    : 0
  const isTooMuch = cellCount > MAX_CELLS
  const canBeLong = !page.beamer && !page.twoColumns
  const isLong = choices.isLong && canBeLong
  const hasHead = useMemo(
    () =>
      choices.hasHead ??
      (shownSheet && range ? looksLikeHead(shownSheet, range) : false),
    [choices.hasHead, range, shownSheet]
  )
  const { size, dates, lines } = choices
  const table = useMemo(
    () =>
      shownSheet && range && shownSheet.rowCount > 0 && !isTooMuch
        ? makeTable(shownSheet, range, { hasHead, size, dates }, page)
        : null,
    [dates, hasHead, isTooMuch, page, range, shownSheet, size]
  )
  const isBlank =
    table !== null && table.rows.every(row => row.every(({ cell }) => !cell))
  const caption =
    choices.caption ??
    (opened && !isPlainName(opened.sheet.name) ? opened.sheet.name : '')
  const firstLabel = useMemo(
    () => freeLabel(documentText, 'tab:data'),
    [documentText]
  )
  const label = choices.label ?? firstLabel
  const code = useMemo(
    () =>
      table && !isBlank
        ? tableCode(
            table,
            { lines, isLong, size, caption, label: labelName(label) },
            t('excel_table_goes_on')
          )
        : null,
    [caption, isBlank, isLong, label, lines, size, t, table]
  )
  const hasDates = useMemo(
    () =>
      shownSheet !== undefined &&
      range !== undefined &&
      shownSheet.rows
        .slice(range.top, range.bottom + 1)
        .some(cells =>
          cells
            .slice(range.left, range.right + 1)
            .some(cell => cell?.systemDate !== undefined)
        ),
    [range, shownSheet]
  )

  const rowCount = table?.rows.length ?? 0
  const notes: ReactNode[] = []
  if (sheet?.isCut) {
    notes.push(t('excel_table_cut', { rows: MAX_ROWS, columns: MAX_COLUMNS }))
  }
  if (sheet && sheet.hidden > 0) {
    notes.push(t('excel_table_hidden', { count: sheet.hidden }))
  }
  if (sheet && sheet.emptyFormulas > 0) {
    notes.push(t('excel_table_no_values', { count: sheet.emptyFormulas }))
  }
  if (table?.tooWide) {
    const smaller = SMALLER[size]
    notes.push(
      <>
        {t('excel_table_too_wide', {
          percent: Math.max(5, Math.round((table.tooWide - 1) * 20) * 5),
        })}{' '}
        {smaller && (
          <OLButton
            variant="link"
            size="sm"
            onClick={() => change({ size: smaller })}
          >
            {t('excel_table_smaller')}
          </OLButton>
        )}
      </>
    )
  }
  if (rowCount > ROWS_ON_PAGE && !isLong) {
    notes.push(
      canBeLong ? (
        <>
          {t('excel_table_too_long', { count: rowCount })}{' '}
          <OLButton
            variant="link"
            size="sm"
            onClick={() => change({ isLong: true })}
          >
            {t('excel_table_make_long')}
          </OLButton>
        </>
      ) : (
        t('excel_table_too_long_here', { count: rowCount })
      )
    )
  }
  if (table && hasHindi(table)) notes.push(t('excel_table_hindi'))

  const isReady =
    code !== null &&
    busy === null &&
    range === opened?.range &&
    shownSheet === sheet
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code && isReady) onInsert(code, tableNeeds(code))
  }

  const select = <T extends string>(
    key: string,
    name: string,
    value: T,
    options: [T, string][],
    onChange: (value: T) => void
  ) => (
    <OLFormGroup controlId={`excel-table-${key}`}>
      <OLFormLabel>{t(name)}</OLFormLabel>
      <OLFormSelect
        value={value}
        onChange={event => onChange(event.target.value as T)}
      >
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {t(name)}
          </option>
        ))}
      </OLFormSelect>
    </OLFormGroup>
  )

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      className="visually-hidden"
      tabIndex={-1}
      accept={[...ENDINGS, '.xls'].join(',')}
      aria-label={t('excel_table_choose')}
      data-testid="excel-table-file"
      onChange={event => {
        takeFile(event.target.files?.[0])
        // the same file can be chosen again after a change
        event.target.value = ''
      }}
    />
  )
  const projectSelect = projectFiles.length > 0 && (
    <OLFormSelect
      aria-label={t('excel_table_from_project')}
      value=""
      disabled={busy !== null}
      onChange={event => {
        const path = event.target.value
        if (path) take(path, () => readProjectFile(path))
      }}
    >
      <option value="">{t('excel_table_from_project')}</option>
      {projectFiles.map(path => (
        <option key={path} value={path}>
          {path}
        </option>
      ))}
    </OLFormSelect>
  )

  const messages = (
    <div role="status">
      {busy && (
        <p className="excel-table-quiet">
          {t('excel_table_reading', { file: busy.replace(/^.*\//, '') })}
        </p>
      )}
      {problem && <p className="excel-table-problem">{problem}</p>}
    </div>
  )

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="excel-table-modal"
      dialogClassName={classNames('excel-table-dialog', {
        'excel-table-start': !opened,
      })}
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#excel-table-modal .excel-table-drop button, #excel-table-modal [role=grid]'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('excel_table_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1} {...drop}>
        {fileInput}
        {!opened || !sheet ? (
          <div
            className={classNames('excel-table-drop', {
              'excel-table-drop-over': isOver,
            })}
          >
            <FileXls size={56} weight="duotone" aria-hidden="true" />
            <p className="excel-table-drop-title">
              {t('excel_table_drop_title')}
            </p>
            <p className="excel-table-quiet">{t('excel_table_drop_text')}</p>
            <OLButton
              variant="primary"
              disabled={busy !== null}
              leadingIcon={<UploadSimple aria-hidden="true" />}
              onClick={() => inputRef.current?.click()}
            >
              {t('excel_table_choose')}
            </OLButton>
            {projectSelect}
            {messages}
            <p className="excel-table-quiet excel-table-private">
              {t('excel_table_private')}
            </p>
          </div>
        ) : (
          <form
            id={FORM_ID}
            className={classNames('excel-table', {
              'excel-table-drop-over': isOver,
            })}
            // a click beside the fields would focus the last button
            tabIndex={-1}
            onSubmit={submit}
            noValidate
          >
            <section className="excel-table-input">
              <div className="excel-table-source">
                <FileXls size={22} weight="duotone" aria-hidden="true" />
                <b title={opened.file}>{opened.file.replace(/^.*\//, '')}</b>
                <OLButton
                  variant="secondary"
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => inputRef.current?.click()}
                >
                  {t('excel_table_other')}
                </OLButton>
              </div>
              {projectSelect}
              {messages}
              {opened.book.names.length > 1 && (
                <div
                  className="excel-table-tabs"
                  role="radiogroup"
                  aria-label={t('excel_table_sheet')}
                >
                  {opened.book.names.map((name, index) => (
                    <label key={index}>
                      <input
                        type="radio"
                        className="visually-hidden"
                        name="excel-table-sheet"
                        checked={opened.index === index}
                        onChange={() => changeSheet(index)}
                      />
                      <span>{name}</span>
                    </label>
                  ))}
                </div>
              )}
              {isEmpty ? (
                <p className="excel-table-nothing">
                  {t('excel_table_empty_sheet')}
                </p>
              ) : (
                <>
                  <p className="excel-table-quiet">
                    {t(hasFinger() ? 'excel_table_tap' : 'excel_table_drag')}
                  </p>
                  <CellGrid
                    key={`${opened.file}-${opened.index}-${sheet.rowCount}`}
                    sheet={sheet}
                    range={opened.range}
                    onChange={setRange}
                  />
                  <div className="excel-table-range">
                    <label>
                      {t('excel_table_cells')}
                      <OLFormControl
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={isWrongRange}
                        value={rangeText ?? rangeName(opened.range)}
                        onChange={event => typeRange(event.target.value)}
                        onBlur={() => setRangeText(null)}
                      />
                    </label>
                    <span className="excel-table-quiet" aria-live="polite">
                      {t('excel_table_size_of', {
                        rows: opened.range.bottom - opened.range.top + 1,
                        columns: opened.range.right - opened.range.left + 1,
                      })}
                    </span>
                    <OLButton
                      variant="link"
                      size="sm"
                      onClick={() => setRange(filledRange(sheet))}
                    >
                      {t('excel_table_all')}
                    </OLButton>
                  </div>
                </>
              )}
              <div className="excel-table-fields">
                <OLFormGroup controlId="excel-table-caption">
                  <OLFormLabel>{t('excel_table_caption')}</OLFormLabel>
                  <OLFormControl
                    autoComplete="off"
                    value={caption}
                    onChange={event => change({ caption: event.target.value })}
                  />
                </OLFormGroup>
                <OLFormGroup controlId="excel-table-label">
                  <OLFormLabel>{t('excel_table_label')}</OLFormLabel>
                  <OLFormControl
                    autoComplete="off"
                    value={label}
                    onChange={event => change({ label: event.target.value })}
                  />
                </OLFormGroup>
                {select<Lines>(
                  'lines',
                  'excel_table_lines',
                  lines,
                  [
                    ['booktabs', 'excel_table_lines_few'],
                    ['all', 'excel_table_lines_all'],
                    ['none', 'excel_table_lines_none'],
                  ],
                  lines => change({ lines })
                )}
                {select<TextSize>(
                  'size',
                  'excel_table_text_size',
                  size,
                  [
                    ['normal', 'excel_table_text_normal'],
                    ['small', 'excel_table_text_small'],
                    ['footnotesize', 'excel_table_text_smaller'],
                  ],
                  size => change({ size })
                )}
                {hasDates &&
                  select<DateOrder>(
                    'dates',
                    'excel_table_dates',
                    dates,
                    [
                      ['day', 'excel_table_dates_day'],
                      ['month', 'excel_table_dates_month'],
                      ['year', 'excel_table_dates_year'],
                    ],
                    dates => change({ dates })
                  )}
              </div>
              <div className="excel-table-checks">
                <label>
                  <input
                    type="checkbox"
                    checked={hasHead}
                    onChange={event =>
                      change({ hasHead: event.target.checked })
                    }
                  />
                  {t('excel_table_head')}
                </label>
                {canBeLong && (
                  <label>
                    <input
                      type="checkbox"
                      checked={isLong}
                      onChange={event =>
                        change({ isLong: event.target.checked })
                      }
                    />
                    {t('excel_table_long')}
                  </label>
                )}
              </div>
            </section>

            <section
              className="excel-table-output"
              aria-label={t('excel_table_result')}
            >
              <div className="excel-table-paper">
                {table && !isBlank ? (
                  <TablePreview
                    table={table}
                    lines={lines}
                    size={size}
                    caption={caption}
                  />
                ) : (
                  <p className="excel-table-nothing">
                    {isTooMuch
                      ? t('excel_table_too_many', { most: MAX_CELLS })
                      : t('excel_table_nothing')}
                  </p>
                )}
              </div>
              <div role="status">
                {notes.map((note, i) => (
                  <p key={i} className="excel-table-note">
                    {note}
                  </p>
                ))}
              </div>
              {!hasPreamble && code && (
                <div className="excel-table-needs">
                  <p>{t('excel_table_no_preamble')}</p>
                  <pre>
                    <code>
                      {(tableNeeds(code).packages ?? [])
                        .map(({ name }) => `\\usepackage{${name}}`)
                        .join('\n')}
                    </code>
                  </pre>
                </div>
              )}
              {code && (
                <details>
                  <summary>{t('latex_to_insert')}</summary>
                  <pre data-testid="excel-table-code">
                    <code>{code}</code>
                  </pre>
                </details>
              )}
            </section>
          </form>
        )}
      </OLModalBody>
      <OLModalFooter>
        {code && caption.trim() === '' && labelName(label) !== '' && (
          <span className="excel-table-quiet me-auto">
            {t('excel_table_label_needs_caption')}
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
