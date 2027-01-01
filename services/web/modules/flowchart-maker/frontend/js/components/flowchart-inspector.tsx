import { ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { ArrowsLeftRight, CopySimple, Trash } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  Arrow,
  Chart,
  Colour,
  COLOURS,
  Kind,
  KINDS,
  Shape,
  Side,
  SIDES,
  Width,
  WIDTHS,
} from '../chart'
import { isInvalidLabel } from '../label'
import { PAPER_COLOURS } from '../tikz-code'

export const KIND_LABELS: Record<Kind, string> = {
  start: 'flowchart_kind_start',
  process: 'flowchart_kind_process',
  decision: 'flowchart_kind_decision',
  data: 'flowchart_kind_data',
  state: 'flowchart_kind_state',
  note: 'flowchart_kind_note',
}
const COLOUR_LABELS: Record<Colour, string> = {
  plain: 'flowchart_colour_plain',
  grey: 'flowchart_colour_grey',
  blue: 'flowchart_colour_blue',
  green: 'flowchart_colour_green',
  orange: 'flowchart_colour_orange',
  red: 'flowchart_colour_red',
}
const WIDTH_LABELS: Record<Width, string> = {
  narrow: 'flowchart_width_narrow',
  normal: 'flowchart_width_normal',
  wide: 'flowchart_width_wide',
}
const SIDE_LABELS: Record<Side, string> = {
  north: 'flowchart_side_top',
  east: 'flowchart_side_right',
  south: 'flowchart_side_bottom',
  west: 'flowchart_side_left',
}

function LabelField({
  id,
  value,
  onChange,
  rows,
}: {
  id: string
  value: string
  onChange: (label: string) => void
  rows: number
}) {
  const { t } = useTranslation()
  const invalid = isInvalidLabel(value)
  return (
    <OLFormGroup controlId={id}>
      <OLFormLabel>{t('flowchart_label')}</OLFormLabel>
      <OLFormControl
        as="textarea"
        rows={rows}
        value={value}
        onChange={event => onChange(event.target.value)}
        isInvalid={invalid}
      />
      {invalid && (
        <OLFormFeedback type="invalid" className="d-block">
          {t('flowchart_label_invalid')}
        </OLFormFeedback>
      )}
    </OLFormGroup>
  )
}

export function ShapeInspector({
  chart,
  shape,
  describeShape,
  onChange,
  onConnect,
  onDuplicate,
  onDelete,
}: {
  chart: Chart
  shape: Shape
  describeShape: (shape: Shape) => string
  onChange: (change: Partial<Shape>) => void
  onConnect: (to: string) => void
  onDuplicate: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const others = chart.shapes.filter(
    ({ id }) =>
      id !== shape.id &&
      !chart.arrows.some(({ from, to }) => from === shape.id && to === id)
  )
  const [chosen, setChosen] = useState('')
  const target = others.some(({ id }) => id === chosen)
    ? chosen
    : (others[0]?.id ?? '')

  return (
    <Panel title={t(KIND_LABELS[shape.kind])}>
      <LabelField
        id="flowchart-shape-label"
        value={shape.label}
        rows={2}
        onChange={label => onChange({ label })}
      />
      {shape.kind !== 'note' && (
        <div
          role="radiogroup"
          aria-labelledby="flowchart-colour-label"
          className="flowchart-swatches"
        >
          <div id="flowchart-colour-label" className="form-label">
            {t('flowchart_colour')}
          </div>
          {COLOURS.map(colour => (
            <label
              key={colour}
              className={classNames('flowchart-swatch', {
                'is-chosen': shape.colour === colour,
              })}
              title={t(COLOUR_LABELS[colour])}
            >
              <input
                type="radio"
                name="flowchart-colour"
                className="visually-hidden"
                aria-label={t(COLOUR_LABELS[colour])}
                checked={shape.colour === colour}
                onChange={() => onChange({ colour })}
              />
              <span
                style={{
                  backgroundColor: PAPER_COLOURS[colour].fill,
                  borderColor: PAPER_COLOURS[colour].line,
                }}
              />
            </label>
          ))}
        </div>
      )}
      <div className="flowchart-fields">
        <OLFormGroup controlId="flowchart-kind">
          <OLFormLabel>{t('flowchart_shape')}</OLFormLabel>
          <OLFormSelect
            value={shape.kind}
            onChange={event => onChange({ kind: event.target.value as Kind })}
          >
            {KINDS.map(kind => (
              <option key={kind} value={kind}>
                {t(KIND_LABELS[kind])}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
        <OLFormGroup controlId="flowchart-width">
          <OLFormLabel>{t('flowchart_width')}</OLFormLabel>
          <OLFormSelect
            value={shape.width}
            onChange={event => onChange({ width: event.target.value as Width })}
          >
            {WIDTHS.map(width => (
              <option key={width} value={width}>
                {t(WIDTH_LABELS[width])}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
      </div>
      {others.length > 0 && (
        <OLFormGroup controlId="flowchart-connect">
          <OLFormLabel>{t('flowchart_connect_to')}</OLFormLabel>
          <div className="flowchart-connect">
            <OLFormSelect
              value={target}
              onChange={event => setChosen(event.target.value)}
            >
              {others.map(other => (
                <option key={other.id} value={other.id}>
                  {describeShape(other)}
                </option>
              ))}
            </OLFormSelect>
            <OLButton variant="secondary" onClick={() => onConnect(target)}>
              {t('flowchart_connect')}
            </OLButton>
          </div>
        </OLFormGroup>
      )}
      <Actions onDuplicate={onDuplicate} onDelete={onDelete} />
    </Panel>
  )
}

export function ArrowInspector({
  arrow,
  fromDecision,
  name,
  onChange,
  onTurn,
  onDelete,
}: {
  arrow: Arrow
  fromDecision: boolean
  name: string
  onChange: (change: Partial<Arrow>) => void
  onTurn: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const sideOptions = [
    <option key="auto" value="">
      {t('flowchart_side_auto')}
    </option>,
    ...SIDES.map(side => (
      <option key={side} value={side}>
        {t(SIDE_LABELS[side])}
      </option>
    )),
  ]
  return (
    <Panel title={t('flowchart_arrow')} subtitle={name}>
      <LabelField
        id="flowchart-arrow-label"
        value={arrow.label}
        rows={1}
        onChange={label => onChange({ label })}
      />
      {fromDecision && (
        <div className="flowchart-chips">
          {[t('flowchart_yes'), t('flowchart_no')].map(answer => (
            <button
              key={answer}
              type="button"
              className="flowchart-chip"
              aria-pressed={arrow.label === answer}
              onClick={() => onChange({ label: answer })}
            >
              {answer}
            </button>
          ))}
        </div>
      )}
      <OLFormGroup controlId="flowchart-line">
        <OLFormLabel>{t('flowchart_line')}</OLFormLabel>
        <OLFormSelect
          value={arrow.straight ? 'straight' : 'angles'}
          onChange={event =>
            onChange({ straight: event.target.value === 'straight' })
          }
        >
          <option value="angles">{t('flowchart_line_angles')}</option>
          <option value="straight">{t('flowchart_line_straight')}</option>
        </OLFormSelect>
      </OLFormGroup>
      {!arrow.straight && (
        <div className="flowchart-fields">
          <OLFormGroup controlId="flowchart-from-side">
            <OLFormLabel>{t('flowchart_from_side')}</OLFormLabel>
            <OLFormSelect
              value={arrow.fromSide ?? ''}
              onChange={event =>
                onChange({ fromSide: (event.target.value || null) as Side })
              }
            >
              {sideOptions}
            </OLFormSelect>
          </OLFormGroup>
          <OLFormGroup controlId="flowchart-to-side">
            <OLFormLabel>{t('flowchart_to_side')}</OLFormLabel>
            <OLFormSelect
              value={arrow.toSide ?? ''}
              onChange={event =>
                onChange({ toSide: (event.target.value || null) as Side })
              }
            >
              {sideOptions}
            </OLFormSelect>
          </OLFormGroup>
        </div>
      )}
      <OLFormCheckbox
        id="flowchart-dashed"
        label={t('flowchart_dashed')}
        checked={arrow.dashed}
        onChange={event => onChange({ dashed: event.target.checked })}
      />
      <div className="flowchart-actions">
        <OLButton
          variant="secondary"
          size="sm"
          leadingIcon={<ArrowsLeftRight />}
          onClick={onTurn}
        >
          {t('flowchart_turn')}
        </OLButton>
        <OLButton
          variant="danger-ghost"
          size="sm"
          leadingIcon={<Trash />}
          onClick={onDelete}
        >
          {t('delete')}
        </OLButton>
      </div>
    </Panel>
  )
}

function Actions({
  onDuplicate,
  onDelete,
}: {
  onDuplicate: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flowchart-actions">
      <OLButton
        variant="secondary"
        size="sm"
        leadingIcon={<CopySimple />}
        onClick={onDuplicate}
      >
        {t('duplicate')}
      </OLButton>
      <OLButton
        variant="danger-ghost"
        size="sm"
        leadingIcon={<Trash />}
        onClick={onDelete}
      >
        {t('delete')}
      </OLButton>
    </div>
  )
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <section className="flowchart-panel" aria-label={title}>
      <h3 className="flowchart-panel-title">{title}</h3>
      {subtitle && <p className="flowchart-panel-subtitle">{subtitle}</p>}
      {children}
    </section>
  )
}
