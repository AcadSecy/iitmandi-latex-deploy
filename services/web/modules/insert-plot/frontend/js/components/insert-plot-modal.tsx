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
import OLCol from '@/shared/components/ol/ol-col'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import OLFormText from '@/shared/components/ol/ol-form-text'
import OLRow from '@/shared/components/ol/ol-row'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import { debugConsole } from '@/utils/debugging'
import {
  Column,
  DataTable,
  expressionProblem,
  ExpressionProblem,
  functionPlotCode,
  isSafePath,
  parseNumber,
  parseSamples,
  readDataTable,
  tablePlotCode,
} from '../plot-code'

type Mode = 'function' | 'data'

type FilesState =
  | { status: 'idle' | 'loading' | 'failed' }
  | { status: 'ready'; paths: string[] }

type TableState =
  | { status: 'none' | 'loading' | 'failed' }
  | { status: 'ready'; table: DataTable | null }

const FORM_ID = 'insert-plot-form'

/**
 * Builds a pgfplots figure from a function of x or from two columns of a
 * .csv file in the project, and shows the LaTeX that Insert writes.
 */
export default function InsertPlotModal({
  hasPreamble,
  listFiles,
  readFile,
  onInsert,
  onCancel,
}: {
  /** Whether the open file has a preamble that pgfplots can be added to */
  hasPreamble: boolean
  listFiles: () => Promise<string[]>
  readFile: (path: string) => Promise<string>
  onInsert: (code: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [mode, setMode] = useState<Mode>('function')
  const [expression, setExpression] = useState('x^2')
  const [from, setFrom] = useState('-2')
  const [to, setTo] = useState('2')
  const [samples, setSamples] = useState('100')
  const [xlabel, setXlabel] = useState('')
  const [ylabel, setYlabel] = useState('')
  const [caption, setCaption] = useState('')
  const [files, setFiles] = useState<FilesState>({ status: 'idle' })
  const [path, setPath] = useState('')
  const [table, setTable] = useState<TableState>({ status: 'none' })
  const [xIndex, setXIndex] = useState(0)
  const [yIndex, setYIndex] = useState(1)

  // the project's data files are looked up the first time they are needed
  useEffect(() => {
    if (mode !== 'data' || files.status !== 'idle') return
    setFiles({ status: 'loading' })
    listFiles().then(
      paths => {
        setFiles({ status: 'ready', paths })
        setPath(paths[0] ?? '')
      },
      error => {
        debugConsole.error(error)
        setFiles({ status: 'failed' })
      }
    )
  }, [mode, files.status, listFiles])

  useEffect(() => {
    if (!path) {
      setTable({ status: 'none' })
      return
    }
    let cancelled = false
    setTable({ status: 'loading' })
    readFile(path).then(
      text => {
        if (cancelled) return
        const table = readDataTable(text, path)
        setTable({ status: 'ready', table })
        setXIndex(0)
        setYIndex(table && table.columns.length > 1 ? 1 : 0)
      },
      error => {
        debugConsole.error(error)
        if (!cancelled) setTable({ status: 'failed' })
      }
    )
    return () => {
      cancelled = true
    }
  }, [path, readFile])

  const problem = expressionProblem(expression)
  const fromValue = parseNumber(from)
  const toValue = parseNumber(to)
  const domainValid =
    fromValue !== null && toValue !== null && fromValue < toValue
  const samplesValue = parseSamples(samples)

  const columns: Column[] =
    table.status === 'ready' && table.table ? table.table.columns : []
  const tooFewColumns = table.status === 'ready' && columns.length < 2
  const unsafePath = path !== '' && !isSafePath(path)

  const code = useMemo(() => {
    const labels = { xlabel, ylabel, caption }
    if (mode === 'function') {
      if (problem || !domainValid || samplesValue === null) return null
      return functionPlotCode({
        ...labels,
        expression,
        from: fromValue!,
        to: toValue!,
        samples: samplesValue,
      })
    }
    if (table.status !== 'ready' || !table.table || tooFewColumns) return null
    if (unsafePath) return null
    return tablePlotCode({
      ...labels,
      path,
      separator: table.table.separator,
      skip: table.table.skip,
      x: table.table.columns[xIndex],
      y: table.table.columns[yIndex],
    })
  }, [
    mode,
    xlabel,
    ylabel,
    caption,
    problem,
    domainValid,
    samplesValue,
    expression,
    fromValue,
    toValue,
    table,
    tooFewColumns,
    unsafePath,
    path,
    xIndex,
    yIndex,
  ])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code) onInsert(code)
  }

  const problemMessage = (problem: ExpressionProblem) => {
    switch (problem.kind) {
      case 'character':
        return t('plot_expression_character', {
          character: problem.character,
        })
      case 'brackets':
        return t('plot_expression_brackets')
      case 'name':
        return t('plot_expression_name', { name: problem.name })
      case 'multiply':
        return t('plot_expression_multiply', { text: problem.text })
      case 'incomplete':
        return t('plot_expression_incomplete', { text: problem.text })
      default:
        return null
    }
  }
  const expressionMessage = problem && problemMessage(problem)

  const columnName = (column: Column) =>
    column.name || t('plot_column_number', { number: column.index + 1 })

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      id="insert-plot-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('insert-plot-expression') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('insert_plot')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <form id={FORM_ID} onSubmit={submit} noValidate>
          {!hasPreamble && (
            <p className="text-muted">{t('plot_no_preamble')}</p>
          )}

          <div className="mb-3">
            <div id="insert-plot-mode-label" className="form-label">
              {t('plot_source')}
            </div>
            <OLToggleButtonGroup
              type="radio"
              name="insert-plot-mode"
              value={mode}
              onChange={setMode}
              aria-labelledby="insert-plot-mode-label"
            >
              <OLToggleButton
                variant="secondary"
                id="insert-plot-mode-function"
                value="function"
              >
                {t('plot_function')}
              </OLToggleButton>
              <OLToggleButton
                variant="secondary"
                id="insert-plot-mode-data"
                value="data"
              >
                {t('plot_data_file')}
              </OLToggleButton>
            </OLToggleButtonGroup>
          </div>

          {mode === 'function' ? (
            <>
              <OLFormGroup controlId="insert-plot-expression">
                <OLFormLabel>{t('plot_expression')}</OLFormLabel>
                <OLFormControl
                  className="font-monospace"
                  spellCheck={false}
                  autoComplete="off"
                  value={expression}
                  onChange={event => setExpression(event.target.value)}
                  isInvalid={Boolean(expressionMessage)}
                  aria-describedby="insert-plot-expression-help"
                />
                {expressionMessage && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {expressionMessage}
                  </OLFormFeedback>
                )}
                <OLFormText id="insert-plot-expression-help">
                  {t('plot_expression_help')}
                </OLFormText>
              </OLFormGroup>
              <OLRow>
                <OLCol sm={4}>
                  <OLFormGroup controlId="insert-plot-from">
                    <OLFormLabel>{t('plot_domain_from')}</OLFormLabel>
                    <OLFormControl
                      inputMode="decimal"
                      value={from}
                      onChange={event => setFrom(event.target.value)}
                      isInvalid={!domainValid}
                    />
                  </OLFormGroup>
                </OLCol>
                <OLCol sm={4}>
                  <OLFormGroup controlId="insert-plot-to">
                    <OLFormLabel>{t('plot_domain_to')}</OLFormLabel>
                    <OLFormControl
                      inputMode="decimal"
                      value={to}
                      onChange={event => setTo(event.target.value)}
                      isInvalid={!domainValid}
                    />
                  </OLFormGroup>
                </OLCol>
                <OLCol sm={4}>
                  <OLFormGroup controlId="insert-plot-samples">
                    <OLFormLabel>{t('plot_samples')}</OLFormLabel>
                    <OLFormControl
                      inputMode="numeric"
                      value={samples}
                      onChange={event => setSamples(event.target.value)}
                      isInvalid={samplesValue === null}
                    />
                  </OLFormGroup>
                </OLCol>
              </OLRow>
              {!domainValid && (
                <OLFormFeedback type="invalid" className="d-block mb-3">
                  {t('plot_domain_invalid')}
                </OLFormFeedback>
              )}
              {samplesValue === null && (
                <OLFormFeedback type="invalid" className="d-block mb-3">
                  {t('plot_samples_invalid')}
                </OLFormFeedback>
              )}
            </>
          ) : (
            <>
              {(files.status === 'loading' || files.status === 'idle') && (
                <div className="mb-3">
                  <LoadingSpinner loadingText={t('plot_loading_files')} />
                </div>
              )}
              {files.status === 'failed' && (
                <Notification
                  type="error"
                  className="mb-3"
                  content={t('plot_files_failed')}
                />
              )}
              {files.status === 'ready' && files.paths.length === 0 && (
                <Notification
                  type="info"
                  className="mb-3"
                  content={t('plot_no_files')}
                />
              )}
              {files.status === 'ready' && files.paths.length > 0 && (
                <>
                  <OLFormGroup controlId="insert-plot-file">
                    <OLFormLabel>{t('plot_file')}</OLFormLabel>
                    <OLFormSelect
                      value={path}
                      onChange={event => setPath(event.target.value)}
                      isInvalid={unsafePath}
                    >
                      {files.paths.map(path => (
                        <option key={path} value={path}>
                          {path}
                        </option>
                      ))}
                    </OLFormSelect>
                    {unsafePath && (
                      <OLFormFeedback type="invalid" className="d-block">
                        {t('plot_file_name_unsafe')}
                      </OLFormFeedback>
                    )}
                  </OLFormGroup>
                  {table.status === 'loading' && (
                    <div className="mb-3">
                      <LoadingSpinner />
                    </div>
                  )}
                  {table.status === 'failed' && (
                    <Notification
                      type="error"
                      className="mb-3"
                      content={t('plot_file_failed')}
                    />
                  )}
                  {tooFewColumns && (
                    <Notification
                      type="warning"
                      className="mb-3"
                      content={t('plot_file_columns')}
                    />
                  )}
                  {columns.length > 1 && (
                    <OLRow>
                      <OLCol sm={6}>
                        <OLFormGroup controlId="insert-plot-x-column">
                          <OLFormLabel>{t('plot_x_column')}</OLFormLabel>
                          <OLFormSelect
                            value={xIndex}
                            onChange={event =>
                              setXIndex(Number(event.target.value))
                            }
                          >
                            {columns.map(column => (
                              <option key={column.index} value={column.index}>
                                {columnName(column)}
                              </option>
                            ))}
                          </OLFormSelect>
                        </OLFormGroup>
                      </OLCol>
                      <OLCol sm={6}>
                        <OLFormGroup controlId="insert-plot-y-column">
                          <OLFormLabel>{t('plot_y_column')}</OLFormLabel>
                          <OLFormSelect
                            value={yIndex}
                            onChange={event =>
                              setYIndex(Number(event.target.value))
                            }
                          >
                            {columns.map(column => (
                              <option key={column.index} value={column.index}>
                                {columnName(column)}
                              </option>
                            ))}
                          </OLFormSelect>
                        </OLFormGroup>
                      </OLCol>
                    </OLRow>
                  )}
                </>
              )}
            </>
          )}

          <OLRow>
            <OLCol sm={6}>
              <OLFormGroup controlId="insert-plot-xlabel">
                <OLFormLabel>{t('plot_x_label')}</OLFormLabel>
                <OLFormControl
                  value={xlabel}
                  onChange={event => setXlabel(event.target.value)}
                  aria-describedby="insert-plot-label-help"
                />
              </OLFormGroup>
            </OLCol>
            <OLCol sm={6}>
              <OLFormGroup controlId="insert-plot-ylabel">
                <OLFormLabel>{t('plot_y_label')}</OLFormLabel>
                <OLFormControl
                  value={ylabel}
                  onChange={event => setYlabel(event.target.value)}
                  aria-describedby="insert-plot-label-help"
                />
              </OLFormGroup>
            </OLCol>
          </OLRow>
          <OLFormGroup controlId="insert-plot-caption">
            <OLFormLabel>{t('plot_caption')}</OLFormLabel>
            <OLFormControl
              value={caption}
              onChange={event => setCaption(event.target.value)}
              aria-describedby="insert-plot-label-help"
            />
            <OLFormText id="insert-plot-label-help">
              {t('plot_label_help')}
            </OLFormText>
          </OLFormGroup>

          {code && (
            <div>
              <div id="insert-plot-code-label" className="form-label">
                {t('latex_to_insert')}
              </div>
              <pre
                className="border rounded p-2 mb-0 small overflow-auto"
                style={{ maxHeight: '12rem' }}
                aria-labelledby="insert-plot-code-label"
                data-testid="insert-plot-code"
              >
                <code>{code}</code>
              </pre>
            </div>
          )}
        </form>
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
