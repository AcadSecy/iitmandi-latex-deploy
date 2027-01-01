import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ClipboardText,
  Plus,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import OLFormText from '@/shared/components/ol/ol-form-text'
import Notification from '@/shared/components/notification'
import {
  chartHeight,
  DEFAULT_FLOAT,
  GanttChart,
  ganttCode,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MONTHS,
  roomFor,
  Row,
  RowKind,
  Scale,
  SCALES,
  STYLES,
} from '../gantt-code'
import { addRow, removeRow, setColumns, setScale } from '../gantt-edit'
import { pasteRows } from '../gantt-paste'
import { starter, StarterId, STARTERS } from '../gantt-starters'
import { useHistory } from '../use-history'
import GanttPreview, { barId } from './gantt-preview'
import GanttRows, { nameId } from './gantt-rows'
import GanttDetails from './gantt-details'
import GanttPastePanel from './gantt-paste-panel'
import '../../stylesheets/gantt-chart.scss'

/** What the document says about a new chart */
export type ChartSetting = Pick<GanttChart, 'float' | 'label' | 'compact'>

export type ExistingChart =
  /** The cursor is in a chart that this tool wrote */
  | { status: 'readable'; chart: GanttChart; lookChanged: boolean }
  /** The cursor is in some other chart, or in one that was changed by hand */
  | { status: 'unreadable' }

// Letters that pdfLaTeX has no font for
const OTHER_SCRIPT = /[^\u0000-\u017f\u2010-\u2026\u20ac]/

// The rows are on the page only after React has drawn them
const focusSoon = (id: string) =>
  window.setTimeout(() => document.getElementById(id)?.focus())

/**
 * A work plan: a list of rows beside the chart they make, in which bars can
 * be dragged. Writes a pgfgantt chart that fits the line.
 */
export default function GanttModal({
  hasPreamble,
  existing,
  setting,
  onInsert,
  onCancel,
}: {
  hasPreamble: boolean
  existing: ExistingChart | null
  setting: ChartSetting
  /** `replace`: the chart takes the place of the one at the cursor */
  onInsert: (code: string, replace: boolean) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const readable = existing?.status === 'readable' ? existing : null
  const [editing, setEditing] = useState(readable !== null)
  const {
    present: chart,
    change,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useHistory<GanttChart>(
    readable?.chart ?? { ...starter('btech'), ...setting }
  )
  const [selected, setSelected] = useState<number | null>(
    () => chart.rows.find(({ kind }) => kind === 'task')?.id ?? null
  )
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState<{
    added: number
    skipped: string[]
  } | null>(null)

  const { rows, scale } = chart
  const row = rows.find(({ id }) => id === selected)
  const code = useMemo(() => ganttCode(chart), [chart])
  const set = (values: Partial<GanttChart>, key: string | null = null) =>
    change(chart => ({ ...chart, ...values }), key)

  const start = (id: StarterId) => {
    const next = starter(id)
    change(chart => ({
      ...next,
      style: chart.style,
      showProgress: chart.showProgress,
      compact: chart.compact,
      float: chart.float,
      caption: chart.caption,
      label: chart.label,
    }))
    setSelected(next.rows.find(({ kind }) => kind === 'task')?.id ?? null)
    setPasted(null)
  }
  const startNew = () => {
    setEditing(false)
    const next = { ...starter('btech'), ...setting }
    change(next)
    setSelected(2)
  }

  const add = (kind: RowKind, below = selected ?? undefined) => {
    const next = addRow(chart, kind, '', below)
    change(next.chart)
    setSelected(next.id)
    focusSoon(nameId(next.id))
  }
  const remove = (id: number) => {
    const index = rows.findIndex(row => row.id === id)
    const next = rows[index + 1] ?? rows[index - 1]
    const inChart = document.activeElement?.closest('.gantt-svg')
    change(chart => removeRow(chart, id))
    setSelected(next?.id ?? null)
    if (next) focusSoon(inChart ? barId(next.id) : nameId(next.id))
  }
  const goOn = (row: Row) => {
    const next = rows[rows.indexOf(row) + 1]
    if (next) document.getElementById(nameId(next.id))?.focus()
    else if (rows.length < MAX_ROWS) {
      add(row.kind === 'group' ? 'task' : row.kind, row.id)
    }
  }
  const paste = (text: string, replace: boolean) => {
    const result = pasteRows(chart, text, replace)
    change(result.chart)
    setPasted(result)
    if (result.added > 0) {
      setPasting(false)
      setSelected(result.chart.rows[replace ? 0 : rows.length].id)
    }
  }

  const dated = scale === 'months' || scale === 'quarters'
  const years = Array.from({ length: 13 }, (_, i) => chart.startYear - 6 + i)
  const tooTall = chartHeight(chart) > roomFor(chart)
  const otherScript =
    OTHER_SCRIPT.test(chart.caption) ||
    rows.some(({ name }) => OTHER_SCRIPT.test(name))
  const full = rows.length >= MAX_ROWS

  return (
    <OLModal
      show
      onHide={onCancel}
      themed
      id="gantt-chart-modal"
      dialogClassName="gantt-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById(
          editing && selected ? barId(selected) : 'gantt-starter-btech'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('gantt_chart')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="gantt-body">
        {!hasPreamble && <p className="gantt-note">{t('gantt_no_preamble')}</p>}
        {existing?.status === 'unreadable' && (
          <Notification
            type="info"
            className="mb-3"
            content={t('gantt_unreadable')}
          />
        )}
        {editing && (
          <div className="gantt-editing">
            <span>
              {t('gantt_editing')}{' '}
              {readable?.lookChanged && t('gantt_look_changed')}
            </span>
            <OLButton variant="link" size="sm" onClick={startNew}>
              {t('gantt_start_new')}
            </OLButton>
          </div>
        )}

        <div className="gantt-top">
          <div role="group" aria-labelledby="gantt-starters-label">
            <div id="gantt-starters-label" className="form-label">
              {t('gantt_start_from')}
            </div>
            <div className="gantt-starters">
              {STARTERS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  id={`gantt-starter-${id}`}
                  className="gantt-chip"
                  onClick={() => start(id)}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          </div>
          <fieldset className="gantt-styles">
            <legend className="form-label">{t('gantt_colours')}</legend>
            {STYLES.map(({ id, color, accent }) => (
              <label key={id} title={t(`gantt_style_${id}`)}>
                <input
                  type="radio"
                  name="gantt-style"
                  value={id}
                  checked={chart.style === id}
                  aria-label={t(`gantt_style_${id}`)}
                  onChange={() => set({ style: id })}
                />
                <span
                  className="gantt-swatch"
                  style={{
                    background: `linear-gradient(135deg, #${color} 62%, #${accent} 62%)`,
                  }}
                />
              </label>
            ))}
          </fieldset>
        </div>

        <div className="gantt-time">
          <OLFormGroup controlId="gantt-scale">
            <OLFormLabel>{t('gantt_scale')}</OLFormLabel>
            <OLFormSelect
              value={scale}
              onChange={event => {
                const scale = event.target.value as Scale
                change(chart => setScale(chart, scale))
              }}
            >
              {SCALES.map(scale => (
                <option key={scale} value={scale}>
                  {t(`gantt_${scale}`)}
                </option>
              ))}
            </OLFormSelect>
          </OLFormGroup>
          <OLFormGroup controlId="gantt-columns">
            <OLFormLabel>{t(`gantt_number_of_${scale}`)}</OLFormLabel>
            <OLFormSelect
              value={chart.columns}
              onChange={event => {
                const columns = Number(event.target.value)
                change(chart => setColumns(chart, columns))
              }}
            >
              {Array.from(
                { length: MAX_COLUMNS[scale] - MIN_COLUMNS + 1 },
                (_, i) => (
                  <option key={i} value={i + MIN_COLUMNS}>
                    {i + MIN_COLUMNS}
                  </option>
                )
              )}
            </OLFormSelect>
          </OLFormGroup>
          {dated && (
            <OLFormGroup controlId="gantt-start-part">
              <OLFormLabel>
                {t(
                  scale === 'months'
                    ? 'gantt_first_month'
                    : 'gantt_first_quarter'
                )}
              </OLFormLabel>
              <OLFormSelect
                value={chart.startPart}
                onChange={event =>
                  set({ startPart: Number(event.target.value) })
                }
              >
                {(scale === 'months' ? MONTHS : ['Q1', 'Q2', 'Q3', 'Q4']).map(
                  (name, i) => (
                    <option key={name} value={i + 1}>
                      {name}
                    </option>
                  )
                )}
              </OLFormSelect>
            </OLFormGroup>
          )}
          {dated && (
            <OLFormGroup controlId="gantt-start-year">
              <OLFormLabel>{t('gantt_year')}</OLFormLabel>
              <OLFormSelect
                value={chart.startYear}
                onChange={event =>
                  set({ startYear: Number(event.target.value) })
                }
              >
                {years.map(year => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </OLFormSelect>
            </OLFormGroup>
          )}
        </div>

        <div className="gantt-columns">
          <section className="gantt-left" aria-label={t('gantt_rows')}>
            <GanttRows
              chart={chart}
              selected={selected}
              onSelect={setSelected}
              onChange={change}
              onRemove={remove}
              onEnter={goOn}
              onPaste={text => paste(text, false)}
            />
            <div className="gantt-add">
              {(['task', 'group', 'milestone'] as const).map(kind => (
                <button
                  key={kind}
                  type="button"
                  className="gantt-chip"
                  disabled={full}
                  aria-label={t(`gantt_add_${kind}`)}
                  onClick={() => add(kind)}
                >
                  <Plus size={14} aria-hidden /> {t(`gantt_${kind}`)}
                </button>
              ))}
              <button
                type="button"
                className="gantt-chip"
                aria-expanded={pasting}
                onClick={() => setPasting(open => !open)}
              >
                <ClipboardText size={16} aria-hidden /> {t('gantt_paste')}
              </button>
            </div>
            {pasting && (
              <GanttPastePanel
                onPaste={paste}
                onClose={() => setPasting(false)}
              />
            )}
            <div role="status" className="gantt-pasted">
              {pasted && t('gantt_pasted', { count: pasted.added })}
              {pasted && pasted.skipped.length > 0 && (
                <>
                  {' '}
                  {t('gantt_not_read', {
                    names: pasted.skipped.filter(Boolean).join(', '),
                  })}
                </>
              )}
            </div>
          </section>

          <section className="gantt-right" aria-label={t('gantt_preview')}>
            <div className="gantt-bar-tools">
              <p id="gantt-preview-help" className="gantt-help">
                <span className="gantt-help-mouse">{t('gantt_drag_help')}</span>
                <span className="visually-hidden">{t('gantt_key_help')}</span>
              </p>
              <button
                type="button"
                className="gantt-icon-button"
                aria-label={t('undo')}
                title={t('undo')}
                disabled={!canUndo}
                onClick={undo}
              >
                <ArrowCounterClockwise size={18} aria-hidden />
              </button>
              <button
                type="button"
                className="gantt-icon-button"
                aria-label={t('redo')}
                title={t('redo')}
                disabled={!canRedo}
                onClick={redo}
              >
                <ArrowClockwise size={18} aria-hidden />
              </button>
            </div>
            {rows.length > 0 ? (
              <GanttPreview
                chart={chart}
                selected={selected}
                onSelect={setSelected}
                onChange={change}
                onRemove={remove}
              />
            ) : (
              <p className="gantt-empty">{t('gantt_empty')}</p>
            )}
            {row && <GanttDetails chart={chart} row={row} onChange={change} />}
          </section>
        </div>

        {tooTall && (
          <p className="gantt-note" role="status">
            {t(chart.compact ? 'gantt_too_tall_slide' : 'gantt_too_tall')}
          </p>
        )}
        {otherScript && (
          <p className="gantt-note" role="status">
            {t('gantt_other_script')}
          </p>
        )}

        <div className="gantt-options">
          <div className="gantt-checks">
            <OLFormCheckbox
              id="gantt-show-progress"
              label={t('gantt_show_progress')}
              checked={chart.showProgress}
              onChange={event => set({ showProgress: event.target.checked })}
            />
            <OLFormCheckbox
              id="gantt-compact"
              label={t('gantt_compact')}
              checked={chart.compact}
              onChange={event => set({ compact: event.target.checked })}
            />
            <OLFormCheckbox
              id="gantt-figure"
              label={t('gantt_figure')}
              checked={chart.float !== null}
              onChange={event =>
                set({
                  float: event.target.checked
                    ? (setting.float ?? DEFAULT_FLOAT)
                    : null,
                })
              }
            />
          </div>
          {chart.float !== null && (
            <div className="gantt-caption">
              <OLFormGroup controlId="gantt-caption">
                <OLFormLabel>{t('gantt_caption')}</OLFormLabel>
                <OLFormControl
                  autoComplete="off"
                  aria-describedby="gantt-math-help"
                  value={chart.caption}
                  onChange={event =>
                    set({ caption: event.target.value }, 'caption')
                  }
                />
              </OLFormGroup>
              <OLFormGroup controlId="gantt-label">
                <OLFormLabel>{t('gantt_label')}</OLFormLabel>
                <OLFormControl
                  autoComplete="off"
                  spellCheck={false}
                  className="font-monospace"
                  value={chart.label}
                  onChange={event =>
                    set({ label: event.target.value }, 'label')
                  }
                />
              </OLFormGroup>
            </div>
          )}
          <OLFormText id="gantt-math-help">{t('gantt_math_help')}</OLFormText>
        </div>

        {code && (
          <details className="gantt-code">
            <summary>{t('latex_to_insert')}</summary>
            <pre data-testid="gantt-code">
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
          disabled={!code}
          onClick={() => code && onInsert(code, editing)}
        >
          {editing ? t('gantt_update') : t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
