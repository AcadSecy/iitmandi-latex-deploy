import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { GanttChart, Row, RowKind } from '../gantt-code'
import { changeRow, possibleSources, setAfter, setKind } from '../gantt-edit'
import { rowName } from '../names'

const KINDS: RowKind[] = ['task', 'group', 'milestone']

/** What the selected row is, what it waits for and how far it is */
export default function GanttDetails({
  chart,
  row,
  onChange,
}: {
  chart: GanttChart
  row: Row
  onChange: (
    change: (chart: GanttChart) => GanttChart,
    key: string | null
  ) => void
}) {
  const { t } = useTranslation()
  const sources = possibleSources(chart, row)
  const setProgress = (text: string) => {
    const progress = Math.min(100, Math.max(0, Math.round(Number(text) || 0)))
    onChange(
      chart => changeRow(chart, row.id, { progress }),
      `progress-${row.id}`
    )
  }
  return (
    <fieldset className="gantt-details">
      <legend>{rowName(t, row)}</legend>
      <OLFormGroup controlId="gantt-kind">
        <OLFormLabel>{t('gantt_kind')}</OLFormLabel>
        <OLFormSelect
          value={row.kind}
          onChange={event => {
            const kind = event.target.value as RowKind
            onChange(chart => setKind(chart, row.id, kind), null)
          }}
        >
          {KINDS.map(kind => (
            <option key={kind} value={kind}>
              {t(`gantt_${kind}`)}
            </option>
          ))}
        </OLFormSelect>
      </OLFormGroup>
      {row.kind !== 'group' && (
        <OLFormGroup controlId="gantt-after">
          <OLFormLabel>{t('gantt_after')}</OLFormLabel>
          <OLFormSelect
            value={row.after ?? ''}
            onChange={event => {
              const { value } = event.target
              onChange(
                chart =>
                  setAfter(chart, row.id, value === '' ? null : Number(value)),
                null
              )
            }}
          >
            <option value="">{t('gantt_after_nothing')}</option>
            {sources.map(source => (
              <option key={source.id} value={source.id}>
                {rowName(t, source)}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
      )}
      {row.kind === 'task' && chart.showProgress && (
        <OLFormGroup controlId="gantt-progress" className="gantt-progress">
          <OLFormLabel>{t('gantt_progress')}</OLFormLabel>
          <div className="gantt-progress-inputs">
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={row.progress}
              aria-label={t('gantt_progress')}
              onChange={event => setProgress(event.target.value)}
            />
            <OLFormControl
              inputMode="numeric"
              value={row.progress}
              onChange={event => setProgress(event.target.value)}
            />
            <span aria-hidden>%</span>
          </div>
        </OLFormGroup>
      )}
    </fieldset>
  )
}
