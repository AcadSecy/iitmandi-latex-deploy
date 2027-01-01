import { forwardRef, KeyboardEvent, ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowCounterClockwise, Plus, Trash } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  Anchor,
  CORNERS,
  Fill,
  FILLS,
  Ink,
  INKS,
  isBody,
  isLink,
  isNote,
  isOn,
  isSurface,
  Item,
  LIMITS,
  Place,
  PLACES,
  round,
  SIDES,
  turn,
} from '../model'
import {
  canTurn,
  components,
  QUICK_FORCES,
  QuickForce,
  turnItem,
} from '../edit'
import { isInvalid } from '../label'
import { KIND_NAMES } from '../names'

const PLACE_NAMES: Record<Place, string> = {
  above: 'circuit_maker_place_above',
  below: 'circuit_maker_place_below',
  left: 'circuit_maker_place_left',
  right: 'circuit_maker_place_right',
  'above left': 'circuit_maker_place_above_left',
  'above right': 'circuit_maker_place_above_right',
  'below left': 'circuit_maker_place_below_left',
  'below right': 'circuit_maker_place_below_right',
}
const ANCHOR_NAMES: Record<Anchor, string> = {
  center: 'force_diagram_anchor_center',
  auto: 'force_diagram_anchor_edge',
  north: 'force_diagram_anchor_top',
  south: 'force_diagram_anchor_bottom',
  east: 'force_diagram_anchor_right',
  west: 'force_diagram_anchor_left',
  'north east': 'force_diagram_anchor_top_right',
  'north west': 'force_diagram_anchor_top_left',
  'south east': 'force_diagram_anchor_bottom_right',
  'south west': 'force_diagram_anchor_bottom_left',
}

const LABEL_EXAMPLES: Partial<Record<Item['kind'], string>> = {
  block: 'm_1',
  ball: 'm',
  force: '\\vec F',
  incline: '\\theta',
  angle: '\\theta',
  spring: 'k',
  rope: 'T',
  dimension: 'L',
  text: 'A',
  dot: 'O',
}

/** The name, sizes and look of the selected item */
const ItemPanel = forwardRef<
  HTMLInputElement,
  {
    item: Item
    items: Item[]
    /** `tag` joins what is typed in one field to one step for undo */
    onChange: (item: Item, tag?: string) => void
    onForce: (name: QuickForce) => void
    onComponents: () => void
    onDelete: () => void
    onDone: () => void
  }
>(function ItemPanel(
  { item, items, onChange, onForce, onComponents, onDelete, onDone },
  labelRef
) {
  const { t } = useTranslation()
  const onEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    onDone()
  }

  const number = (
    name: string,
    label: string,
    value: number,
    limits: readonly [number, number],
    change: (value: number) => Item,
    unit: 'cm' | '°' | null,
    step = unit === 'cm' ? 0.1 : 1
  ) => (
    <NumberField
      key={name}
      id={`force-diagram-${name}`}
      label={t(label)}
      value={value}
      limits={limits}
      step={step}
      unit={unit}
      onChange={value => onChange(change(value), name)}
      onKeyDown={onEnter}
    />
  )
  const size = (
    name: 'width' | 'height' | 'base' | 'length' | 'radius',
    label: string,
    limits: readonly [number, number] = LIMITS.size
  ) => {
    const value = (item as unknown as Record<string, number>)[name]
    return number(
      name,
      label,
      value,
      limits,
      value => ({ ...item, [name]: value }) as Item,
      'cm'
    )
  }
  const place = (
    value: string,
    first: [string, string][],
    change: (value: string) => Item
  ) => (
    <Select
      id="force-diagram-place"
      label={t('force_diagram_label_place')}
      value={value}
      options={[
        ...first.map(([value, name]) => [value, t(name)] as const),
        ...PLACES.map(place => [place, t(PLACE_NAMES[place])] as const),
      ]}
      onChange={value => onChange(change(value))}
    />
  )

  const fields: ReactNode[] = []
  if (isBody(item)) {
    if (item.kind === 'block') {
      fields.push(
        <div key="size" className="force-diagram-pair">
          {size('width', 'force_diagram_width')}
          {size('height', 'force_diagram_height')}
        </div>,
        number(
          'tilt',
          'force_diagram_tilt',
          item.angle,
          [-360, 360],
          angle => ({ ...item, angle }),
          '°'
        )
      )
    } else fields.push(size('width', 'force_diagram_diameter'))
    fields.push(
      <Swatches<Fill>
        key="fill"
        label={t('force_diagram_fill')}
        name="fill"
        values={FILLS}
        value={item.fill}
        onChange={fill => onChange({ ...item, fill })}
      />
    )
    if (item.label.trim()) {
      fields.push(
        <div key="place">
          {place(
            item.place,
            [
              ['auto', 'force_diagram_place_auto'],
              ...(item.kind === 'pulley'
                ? []
                : ([['middle', 'force_diagram_place_middle']] as [
                    string,
                    string,
                  ][])),
            ],
            value => ({ ...item, place: value as Place })
          )}
        </div>
      )
    }
  } else if (item.kind === 'incline') {
    fields.push(
      <div key="size" className="force-diagram-pair">
        {number(
          'angle',
          'force_diagram_slope_angle',
          item.angle,
          LIMITS.incline,
          angle => ({ ...item, angle }),
          '°'
        )}
        {size('base', 'force_diagram_base', [1, LIMITS.length[1]])}
      </div>
    )
  } else if (isSurface(item)) {
    fields.push(size('length', 'force_diagram_length', LIMITS.length))
  } else if (item.kind === 'force') {
    fields.push(
      <div key="size" className="force-diagram-pair">
        {number(
          'direction',
          'force_diagram_direction',
          item.angle,
          [-360, 360],
          angle => ({ ...item, angle: turn(angle) }),
          '°'
        )}
        {size('length', 'force_diagram_length', LIMITS.length)}
      </div>,
      <Swatches<Ink>
        key="ink"
        label={t('force_diagram_ink')}
        name="ink"
        values={INKS}
        value={item.ink}
        onChange={ink => onChange({ ...item, ink })}
      />
    )
    if (isOn(item.at)) {
      const spot = item.at
      const body = items.find(({ id }) => id === spot.of)
      const anchors: Anchor[] = [
        'center',
        ...SIDES,
        ...(body?.kind === 'block' ? CORNERS : []),
      ]
      fields.push(
        <Select
          key="at"
          id="force-diagram-at"
          label={t(
            item.into ? 'force_diagram_points_at' : 'force_diagram_starts_at'
          )}
          value={spot.anchor}
          options={anchors.map(anchor => [anchor, t(ANCHOR_NAMES[anchor])])}
          onChange={anchor =>
            onChange({ ...item, at: { ...spot, anchor: anchor as Anchor } })
          }
        />
      )
    }
    if (item.label.trim()) {
      fields.push(
        <div key="place">
          {place(item.place, [['auto', 'force_diagram_place_auto']], value => ({
            ...item,
            place: value as Place,
          }))}
        </div>
      )
    }
    fields.push(
      <div key="looks">
        <OLFormCheckbox
          id="force-diagram-into"
          label={t('force_diagram_into')}
          checked={item.into}
          onChange={event => onChange({ ...item, into: event.target.checked })}
        />
        <OLFormCheckbox
          id="force-diagram-dashed"
          label={t('force_diagram_dashed')}
          checked={item.dashed}
          onChange={event =>
            onChange({ ...item, dashed: event.target.checked })
          }
        />
      </div>
    )
    if (!item.dashed && components(item, items).length > 0) {
      fields.push(
        <OLButton
          key="components"
          variant="secondary"
          size="sm"
          className="force-diagram-wide-button"
          onClick={onComponents}
        >
          {t('force_diagram_components')}
        </OLButton>
      )
    }
  } else if (isLink(item)) {
    if (item.kind === 'spring') {
      fields.push(
        number(
          'coils',
          'force_diagram_coils',
          item.coils,
          LIMITS.coils,
          coils => ({ ...item, coils: Math.round(coils) }),
          null
        )
      )
    }
    if (item.kind === 'rope') {
      const pulleys = items.filter(({ kind }) => kind === 'pulley')
      if (pulleys.length > 0) {
        fields.push(
          <Select
            key="over"
            id="force-diagram-over"
            label={t('force_diagram_over')}
            value={String(item.over ?? '')}
            options={[
              ['', t('force_diagram_over_none')],
              ...pulleys.map(
                (pulley, i) =>
                  [
                    String(pulley.id),
                    t('force_diagram_over_one', {
                      name: ('label' in pulley && pulley.label.trim()) || i + 1,
                    }),
                  ] as const
              ),
            ]}
            onChange={value =>
              onChange({ ...item, over: value ? Number(value) : null })
            }
          />
        )
      }
    }
    if (item.label.trim()) {
      fields.push(
        <OLFormCheckbox
          key="side"
          id="force-diagram-side"
          label={t('circuit_maker_other_side')}
          checked={item.side === 'right'}
          onChange={event =>
            onChange({ ...item, side: event.target.checked ? 'right' : 'left' })
          }
        />
      )
    }
  } else if (item.kind === 'angle') {
    const sweep = round(item.end - item.start, 0.1)
    fields.push(
      <div key="size" className="force-diagram-pair">
        {number(
          'from',
          'force_diagram_angle_from',
          item.start,
          [-360, 360],
          value => {
            const start = turn(value)
            return { ...item, start, end: round(start + sweep, 0.1) }
          },
          '°'
        )}
        {number(
          'sweep',
          'force_diagram_angle_size',
          sweep,
          [1, 360],
          value => ({ ...item, end: round(item.start + value, 0.1) }),
          '°'
        )}
      </div>,
      size('radius', 'force_diagram_radius', LIMITS.radius),
      <OLFormCheckbox
        key="arrow"
        id="force-diagram-arrow"
        label={t('force_diagram_angle_arrow')}
        checked={item.arrow}
        onChange={event => onChange({ ...item, arrow: event.target.checked })}
      />
    )
  } else if (isNote(item) && item.kind === 'dot' && item.label.trim()) {
    fields.push(
      <div key="place">
        {place(item.place, [], value => ({ ...item, place: value as Place }))}
      </div>
    )
  }

  const hasLabel = 'label' in item
  const invalid = hasLabel && isInvalid(item.label)
  const isForced = item.kind === 'block' || item.kind === 'ball'

  return (
    <div className="force-diagram-item" data-testid="force-item-panel">
      <h3>{t(KIND_NAMES[item.kind])}</h3>
      {hasLabel && (
        <OLFormGroup controlId="force-diagram-label">
          <OLFormLabel>
            {item.kind === 'incline'
              ? t('force_diagram_angle_name')
              : item.kind === 'text'
                ? t('force_diagram_text')
                : t('circuit_maker_label')}
          </OLFormLabel>
          <OLFormControl
            ref={labelRef}
            className="font-monospace"
            size="sm"
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            maxLength={80}
            placeholder={LABEL_EXAMPLES[item.kind]}
            value={item.label}
            onChange={event =>
              onChange({ ...item, label: event.target.value }, 'label')
            }
            onKeyDown={onEnter}
            isInvalid={invalid}
          />
          {invalid && (
            <OLFormFeedback type="invalid" className="d-block">
              {t('force_diagram_invalid')}
            </OLFormFeedback>
          )}
        </OLFormGroup>
      )}
      {isForced && (
        <div
          className="force-diagram-quick"
          role="group"
          aria-label={t('force_diagram_add_force')}
        >
          <div className="force-diagram-quick-title">
            {t('force_diagram_add_force')}
          </div>
          {QUICK_FORCES.map(name => (
            <button key={name} type="button" onClick={() => onForce(name)}>
              <Plus size={12} aria-hidden="true" />
              {t(`force_diagram_force_${name}`)}
            </button>
          ))}
        </div>
      )}
      {fields}
      <div className="force-diagram-actions">
        {canTurn(item) && (
          <OLButton
            variant="secondary"
            size="sm"
            onClick={() => onChange(turnItem(item))}
          >
            <ArrowCounterClockwise size={16} aria-hidden="true" />{' '}
            {t(
              item.kind === 'incline' || item.kind === 'wall' || isLink(item)
                ? 'force_diagram_other_way'
                : 'circuit_maker_rotate'
            )}
          </OLButton>
        )}
        <OLButton variant="danger-ghost" size="sm" onClick={onDelete}>
          <Trash size={16} aria-hidden="true" /> {t('delete')}
        </OLButton>
      </div>
    </div>
  )
})

export default ItemPanel

/** A number that may be half typed; what is not a number changes nothing */
function NumberField({
  id,
  label,
  value,
  limits: [low, high],
  step,
  unit,
  onChange,
  onKeyDown,
}: {
  id: string
  label: string
  value: number
  limits: readonly [number, number]
  step: number
  unit: string | null
  onChange: (value: number) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <OLFormGroup controlId={id}>
      <OLFormLabel>
        {label}
        {unit && <span className="force-diagram-unit"> ({unit})</span>}
      </OLFormLabel>
      <OLFormControl
        type="number"
        size="sm"
        step={step}
        min={low}
        max={high}
        value={typed ?? String(round(value))}
        onChange={event => {
          const text = event.target.value
          setTyped(text)
          const next = Number(text)
          if (text.trim() && next >= low && next <= high) onChange(round(next))
        }}
        onBlur={() => setTyped(null)}
        onKeyDown={onKeyDown}
      />
    </OLFormGroup>
  )
}

function Select({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string
  label: string
  value: string
  options: (readonly [string, string])[]
  onChange: (value: string) => void
}) {
  return (
    <OLFormGroup controlId={id}>
      <OLFormLabel>{label}</OLFormLabel>
      <OLFormSelect
        size="sm"
        value={value}
        onChange={event => onChange(event.target.value)}
      >
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </OLFormSelect>
    </OLFormGroup>
  )
}

function Swatches<T extends string>({
  label,
  name,
  values,
  value,
  onChange,
}: {
  label: string
  name: 'ink' | 'fill'
  values: readonly T[]
  value: T
  onChange: (value: T) => void
}) {
  const { t } = useTranslation()
  return (
    <fieldset className="force-diagram-swatches">
      <legend>{label}</legend>
      {values.map(colour => (
        <button
          key={colour}
          type="button"
          aria-pressed={colour === value}
          aria-label={t(`force_diagram_colour_${colour}`)}
          title={t(`force_diagram_colour_${colour}`)}
          onClick={() => onChange(colour)}
        >
          <span
            className={
              name === 'ink'
                ? `force-diagram-ink-${colour} force-diagram-swatch-ink`
                : `force-diagram-swatch-${colour}`
            }
          />
        </button>
      ))}
    </fieldset>
  )
}
