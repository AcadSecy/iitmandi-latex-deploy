import { forwardRef, KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwise,
  ArrowsLeftRight,
  Trash,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import {
  isDevice,
  isLine,
  LinePart,
  LINE_SPECS,
  NodePart,
  Part,
  Place,
  PLACES,
} from '../circuit-model'
import { nextQuantity, swapEnds } from '../circuit-edit'
import { isInvalidText } from '../circuit-text'
import { PART_NAMES } from '../part-names'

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

/** The name, value and arrows of the selected part */
const PartPanel = forwardRef<
  HTMLInputElement,
  {
    part: Part
    parts: Part[]
    /** `tag` joins the letters typed in one field to one step for undo */
    onChange: (part: Part, tag?: string) => void
    onRotate: () => void
    onDelete: () => void
    onDone: () => void
  }
>(function PartPanel(
  { part, parts, onChange, onRotate, onDelete, onDone },
  labelRef
) {
  const { t } = useTranslation()
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    onDone()
  }

  const field = (
    name: string,
    label: string,
    value: string,
    change: (value: string) => Part,
    placeholder?: string,
    isFirst = false
  ) => {
    const invalid = value !== '' && isInvalidText(value)
    return (
      <OLFormGroup controlId={`circuit-maker-${name}`}>
        <OLFormLabel>{label}</OLFormLabel>
        <OLFormControl
          ref={isFirst ? labelRef : undefined}
          className="font-monospace"
          size="sm"
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="none"
          maxLength={80}
          placeholder={placeholder}
          value={value}
          onChange={event => onChange(change(event.target.value), name)}
          onKeyDown={onKeyDown}
          isInvalid={invalid}
        />
        {invalid && (
          <OLFormFeedback type="invalid" className="d-block">
            {t('circuit_maker_invalid')}
          </OLFormFeedback>
        )}
      </OLFormGroup>
    )
  }

  return (
    <div className="circuit-maker-part" data-testid="circuit-part-panel">
      <h3>{t(PART_NAMES[part.kind])}</h3>
      {isLine(part) ? (
        <LineFields part={part} parts={parts} field={field} change={onChange} />
      ) : (
        <NodeFields part={part} field={field} change={onChange} />
      )}
      <div className="circuit-maker-actions">
        {isLine(part) && part.kind !== 'wire' && (
          <OLButton
            variant="secondary"
            size="sm"
            onClick={() => onChange(swapEnds(part))}
          >
            <ArrowsLeftRight size={16} aria-hidden="true" />{' '}
            {t('circuit_maker_swap')}
          </OLButton>
        )}
        {part.kind !== 'dot' && part.kind !== 'terminal' && (
          <OLButton variant="secondary" size="sm" onClick={onRotate}>
            <ArrowCounterClockwise size={16} aria-hidden="true" />{' '}
            {t('circuit_maker_rotate')}
          </OLButton>
        )}
        <OLButton variant="danger-ghost" size="sm" onClick={onDelete}>
          <Trash size={16} aria-hidden="true" /> {t('delete')}
        </OLButton>
      </div>
    </div>
  )
})

export default PartPanel

type Field = (
  name: string,
  label: string,
  value: string,
  change: (value: string) => Part,
  placeholder?: string,
  isFirst?: boolean
) => JSX.Element

type Change = (part: Part, tag?: string) => void

const VALUE_EXAMPLES: Partial<Record<Part['kind'], string>> = {
  resistor: '10 k\\Omega',
  'variable-resistor': '10 k\\Omega',
  capacitor: '100 nF',
  'polar-capacitor': '47 \\mu F',
  inductor: '10 mH',
  battery: '9 V',
  'voltage-source': '5 V',
  'ac-source': '230 V',
  'current-source': '2 mA',
}

function LineFields({
  part,
  parts,
  field,
  change,
}: {
  part: LinePart
  parts: Part[]
  field: Field
  change: Change
}) {
  const { t } = useTranslation()
  const isWire = part.kind === 'wire'

  const quantity = (name: 'voltage' | 'current') => {
    const shown = part[name]
    return (
      <div className="circuit-maker-quantity">
        <OLFormCheckbox
          id={`circuit-maker-show-${name}`}
          label={t(`circuit_maker_${name}`)}
          checked={shown !== null}
          onChange={event =>
            change({
              ...part,
              [name]: event.target.checked
                ? {
                    text: nextQuantity(name === 'voltage' ? 'v' : 'i', parts),
                    reversed: false,
                  }
                : null,
            })
          }
        />
        {shown && (
          <div className="circuit-maker-quantity-fields">
            {field(name, t(`circuit_maker_${name}_name`), shown.text, text => ({
              ...part,
              [name]: { ...shown, text },
            }))}
            <OLFormCheckbox
              id={`circuit-maker-reverse-${name}`}
              label={t('circuit_maker_reverse')}
              checked={shown.reversed}
              onChange={event =>
                change({
                  ...part,
                  [name]: { ...shown, reversed: event.target.checked },
                })
              }
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      {!isWire && (
        <>
          {field(
            'label',
            t('circuit_maker_label'),
            part.label,
            label => ({ ...part, label }),
            'R_1',
            true
          )}
          {field(
            'value',
            t('circuit_maker_value'),
            part.value,
            value => ({ ...part, value }),
            VALUE_EXAMPLES[part.kind]
          )}
          <OLFormCheckbox
            id="circuit-maker-side"
            label={t('circuit_maker_other_side')}
            // the usual side is above, or on the left of an upright part
            checked={part.side === 'left' ? goesBack(part) : !goesBack(part)}
            onChange={() =>
              change({
                ...part,
                side: part.side === 'left' ? 'right' : 'left',
              })
            }
          />
        </>
      )}
      {LINE_SPECS[part.kind].voltage && quantity('voltage')}
      {quantity('current')}
    </>
  )
}

const goesBack = ({ a, b }: LinePart) => b.x < a.x || (b.x === a.x && b.y < a.y)

function NodeFields({
  part,
  field,
  change,
}: {
  part: NodePart
  field: Field
  change: Change
}) {
  const { t } = useTranslation()
  if (part.kind === 'ground') return null
  return (
    <>
      {field(
        'label',
        t('circuit_maker_label'),
        part.label,
        label => ({ ...part, label }),
        isDevice(part.kind) ? 'Q_1' : 'v_{in}',
        true
      )}
      {isDevice(part.kind) ? (
        <OLFormCheckbox
          id="circuit-maker-flip"
          label={
            part.kind === 'op-amp'
              ? t('circuit_maker_swap_inputs')
              : t('circuit_maker_flip')
          }
          checked={part.flip}
          onChange={event => change({ ...part, flip: event.target.checked })}
        />
      ) : (
        <OLFormGroup controlId="circuit-maker-place">
          <OLFormLabel>{t('circuit_maker_place')}</OLFormLabel>
          <OLFormSelect
            size="sm"
            value={part.place}
            onChange={event =>
              change({ ...part, place: event.target.value as Place })
            }
          >
            {PLACES.map(place => (
              <option key={place} value={place}>
                {t(PLACE_NAMES[place])}
              </option>
            ))}
          </OLFormSelect>
        </OLFormGroup>
      )}
    </>
  )
}
