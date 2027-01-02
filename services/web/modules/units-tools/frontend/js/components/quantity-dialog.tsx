import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import { Constant, constantText, roundedText } from '../constants'
import type { Code } from '../place-code'
import {
  Commands,
  Look,
  parseQuantity,
  QuantityNote,
  QuantityProblem,
  quantityLatex,
  quantityPreview,
} from '../quantity'
import type { PerMode } from '../unit-names'
import type { PlaceStart } from '../use-place-tool'
import ConstantList from './constant-list'
import { Choice, CodeView, ScienceDialog } from './dialog-parts'
import FormulaView from './formula-view'
import '../../stylesheets/units-tools.scss'

// Sorted by what is measured
const UNITS = [
  ['m', 'cm', 'mm', 'µm', 'nm', 'kg', 'g', 's', 'ms', 'min', 'h'],
  ['m/s', 'm/s²', 'N', 'J', 'eV', 'W', 'Pa', 'kPa', 'Hz', 'kg/m³'],
  ['°C', 'K', 'mol', 'mol/L', 'mL', 'J/(mol K)', 'W/(m² K)'],
  ['V', 'mV', 'A', 'mA', 'Ω', 'kΩ', 'F', 'T', '°', '%'],
]
const EXAMPLES = [
  '5.2e3 kg m/s^2',
  '3.0 10^8 m/s',
  '4.70 +- 0.05 mm',
  '25 degC',
]

// Kept until the page is left: one student writes all units in one way
let keptLook: Partial<Look> = {}
export const forgetLook = () => {
  keptLook = {}
}

export default function QuantityDialog({
  start,
  commands,
  onInsert,
  onCancel,
}: {
  start: PlaceStart
  /** What the project uses */
  commands: Commands
  onInsert: (code: Code) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [typed, setTyped] = useState(() =>
    start.selection.length < 200 ? start.selection.trim() : ''
  )
  const [constant, setConstant] = useState<Constant | null>(null)
  const [withSymbol, setWithSymbol] = useState(true)
  const [isShort, setIsShort] = useState(false)
  const [chosen, setChosen] = useState<Partial<Look>>(keptLook)
  useEffect(() => {
    keptLook = chosen
  }, [chosen])
  const field = useRef<HTMLInputElement>(null)

  const change = (text: string) => {
    setConstant(null)
    setTyped(text)
  }
  const choose = (constant: Constant, short = isShort) => {
    setConstant(constant)
    setIsShort(short)
    setTyped(short ? roundedText(constant) : constantText(constant))
  }
  const addUnit = (unit: string) => {
    const input = field.current
    const from = input?.selectionStart ?? typed.length
    const to = input?.selectionEnd ?? typed.length
    const before = typed.slice(0, from)
    const after = typed.slice(to)
    const space = before && !/[\s/(]$/.test(before) ? ' ' : ''
    const text = before + space + unit
    change(text + after)
    window.setTimeout(() => {
      input?.focus()
      input?.setSelectionRange(text.length, text.length)
    })
  }

  const shown = useDeferredValue(typed)
  const reading = useMemo(() => parseQuantity(shown), [shown])
  const quantity = 'quantity' in reading ? reading.quantity : null
  const look: Look = {
    commands,
    per: 'power',
    isCompact: 'isCompact' in reading && reading.isCompact,
    ...chosen,
  }
  const hasError = quantity?.kind === 'single' && quantity.number?.error != null
  const hasPer =
    quantity !== null &&
    quantity.kind !== 'angle' &&
    quantity.unit.some(({ power }) => power < 0)
  const symbol = constant && withSymbol ? `${constant.symbol} = ` : ''
  const command = quantity && quantityLatex(quantity, look)
  const code =
    command &&
    (symbol && !start.inMath ? `$${symbol}${command}$` : symbol + command)

  const noteText = (note: QuantityNote) => {
    switch (note.kind) {
      case 'case':
        return t('units_note_case', note)
      case 'slash':
        return t('units_note_slash', note)
      case 'coulomb':
        return t('units_note_coulomb')
      case 'milli':
        return t('units_note_milli', note)
      case 'unknown':
        return t('units_note_unknown', note)
      case 'thousands':
        return t('units_note_thousands', note)
    }
  }
  const problemText = (problem: QuantityProblem) => {
    switch (problem.kind) {
      case 'empty':
        return null
      case 'number':
        return t('units_problem_number', problem)
      case 'brackets':
        return t('units_problem_brackets')
      case 'power':
        return t('units_problem_power', problem)
      case 'sign':
        return t('units_problem_sign', problem)
    }
  }
  const problem = 'problem' in reading ? problemText(reading.problem) : null

  const input = (
    <>
      {!start.hasPreamble && (
        <p className="science-quiet">{t('units_no_preamble')}</p>
      )}
      <OLFormGroup controlId="units-quantity" className="science-main-field">
        <OLFormLabel>{t('units_quantity')}</OLFormLabel>
        <OLFormControl
          ref={field}
          value={typed}
          onChange={event => change(event.target.value)}
          placeholder="5.2e3 kg m/s^2"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </OLFormGroup>
      <div className="science-notes" role="status">
        {problem && <p className="science-problem">{problem}</p>}
        {'notes' in reading &&
          [...new Set(reading.notes.map(noteText))].map(text => (
            <p key={text} className="science-note">
              {text}
            </p>
          ))}
      </div>
      <div className="science-chips">
        <span className="science-quiet">{t('units_examples')}</span>
        {EXAMPLES.map(example => (
          <button
            key={example}
            type="button"
            className="science-chip"
            onClick={() => change(example)}
          >
            {example}
          </button>
        ))}
      </div>
      {constant && (
        <div className="units-constant-options">
          <label className="science-check">
            <input
              type="checkbox"
              checked={withSymbol}
              onChange={event => setWithSymbol(event.target.checked)}
            />
            {t('units_with_symbol')}
          </label>
          <Choice
            legend={t('units_digits')}
            value={isShort ? 'short' : 'all'}
            options={[
              { value: 'all', name: t('units_digits_all') },
              { value: 'short', name: t('units_digits_four') },
            ]}
            onChange={value => choose(constant, value === 'short')}
          />
        </div>
      )}
      {hasError && (
        <Choice
          legend={t('units_error_look')}
          value={look.isCompact ? 'compact' : 'apart'}
          options={[
            { value: 'apart', name: '4.70 ± 0.05' },
            { value: 'compact', name: '4.70(5)' },
          ]}
          onChange={value =>
            setChosen({ ...chosen, isCompact: value === 'compact' })
          }
        />
      )}
      {hasPer && (
        <Choice<PerMode>
          legend={t('units_per')}
          value={look.per}
          options={[
            {
              value: 'power',
              label: t('units_per_power'),
              name: (
                <span>
                  m s<sup>−1</sup>
                </span>
              ),
            },
            { value: 'symbol', label: t('units_per_symbol'), name: 'm/s' },
            {
              value: 'fraction',
              label: t('units_per_fraction'),
              name: (
                <span className="units-fraction">
                  <span>m</span>
                  <span>s</span>
                </span>
              ),
            },
          ]}
          onChange={per => setChosen({ ...chosen, per })}
        />
      )}
      <div>
        <span className="science-label">{t('units_common')}</span>
        {UNITS.map(row => (
          <div key={row[0]} className="science-chips units-row">
            {row.map(unit => (
              <button
                key={unit}
                type="button"
                className="science-chip"
                // the cursor stays where it is in the field
                onMouseDown={event => event.preventDefault()}
                onClick={() => addUnit(unit)}
              >
                {unit}
              </button>
            ))}
          </div>
        ))}
      </div>
      <details>
        <summary>{t('units_more')}</summary>
        <Choice<Commands>
          legend={t('units_commands')}
          value={look.commands}
          options={[
            { value: 'qty', name: '\\qty' },
            { value: 'SI', name: '\\SI' },
          ]}
          onChange={commands => setChosen({ ...chosen, commands })}
        />
        <p className="science-quiet units-more-text">
          {t('units_commands_help')}
        </p>
      </details>
    </>
  )

  const output = (
    <>
      <div className="science-paper">
        {quantity ? (
          <FormulaView
            className="science-formula"
            latex={symbol + quantityPreview(quantity, look)}
            label={shown}
          />
        ) : (
          <p className="science-empty">
            {t(problem ? 'units_wait' : 'units_start')}
          </p>
        )}
      </div>
      {code && <CodeView code={code} testId="units-code" />}
      <ConstantList chosen={constant} onChoose={choose} />
    </>
  )

  return (
    <ScienceDialog
      id="units-quantity"
      title={t('toolbox_quantity')}
      firstField="units-quantity"
      input={input}
      output={output}
      note={start.inMath && t('units_goes_in_formula')}
      canInsert={code !== null && shown === typed}
      onInsert={() =>
        code &&
        onInsert({
          text: code,
          packages: [{ name: 'siunitx' }],
          isInline: true,
        })
      }
      onCancel={onCancel}
    />
  )
}
