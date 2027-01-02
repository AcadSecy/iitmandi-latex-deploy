import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ListNumbers } from '@phosphor-icons/react'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import {
  Digits,
  plainNumber,
  textNumber,
} from '../../../../line-fit/frontend/js/lab-numbers'
import { FormulaError, FormulaProblem, parseFormula } from '../expression'
import { expressionLatex, nameLatex } from '../expression-latex'
import {
  bareDegrees,
  EMPTY_ROW,
  mixedSizes,
  readRow,
  ReadRow,
  Row,
  resultRatio,
  RowProblem,
  spreadRow,
  unitOfResult,
} from '../measured-rows'
import type { Code } from '../place-code'
import { propagate } from '../propagation'
import type { Commands } from '../quantity'
import { parseUnit, typedUnit, Unit, unitText } from '../unit-names'
import type { PlaceStart } from '../use-place-tool'
import {
  ErrorSign,
  resultLatex,
  resultOf,
  resultPreview,
  Words,
  Work,
  workingCode,
  workingPreview,
} from '../working'
import { Choice, CodeView, ScienceDialog } from './dialog-parts'
import FormulaView from './formula-view'
import ReadingsBox from './readings-box'
import '../../stylesheets/units-tools.scss'

type Draft = {
  formula: string
  rows: Record<string, Row>
  /** The unit of the result; null follows the formula */
  unit: string | null
  digits: Digits
  sign: ErrorSign
  what: 'result' | 'working'
}

const EMPTY: Draft = {
  formula: '',
  rows: {},
  unit: null,
  digits: 'auto',
  sign: 'Delta',
  what: 'result',
}

const row = (value: string, error: string, unit: string): Row => ({
  value,
  error,
  unit,
})
const EXAMPLES: [string, string, Record<string, Row>, string | null][] = [
  [
    'units_example_pendulum',
    'g = 4*pi^2*L/T^2',
    { L: row('1.000', '0.001', 'm'), T: row('2.007', '0.010', 's') },
    null,
  ],
  [
    'units_example_resistance',
    'R = U/I',
    { U: row('5.02', '0.05', 'V'), I: row('0.210', '0.005', 'A') },
    'Ω',
  ],
  [
    'units_example_density',
    'rho = 4*m/(pi*d^2*h)',
    {
      m: row('56.20', '0.01', 'g'),
      d: row('1.520', '0.005', 'cm'),
      h: row('3.98', '0.02', 'cm'),
    },
    null,
  ],
  [
    'units_example_refraction',
    'n = sin(i)/sin(r)',
    { i: row('45', '1', 'deg'), r: row('28', '1', 'deg') },
    null,
  ],
]

// Kept until the page is left, so that closing the dialog loses no values
let keptDraft = EMPTY
export const forgetDraft = () => {
  keptDraft = EMPTY
}

function readFormula(text: string) {
  try {
    return { formula: parseFormula(text) }
  } catch (error) {
    if (error instanceof FormulaError) return { problem: error.problem }
    throw error
  }
}

export default function UncertaintyDialog({
  start,
  commands,
  onInsert,
  onCancel,
}: {
  start: PlaceStart
  commands: Commands
  onInsert: (code: Code) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(keptDraft)
  const [openReadings, setOpenReadings] = useState<string | null>(null)
  useEffect(() => {
    keptDraft = draft
  }, [draft])
  const change = (next: Partial<Draft>) =>
    setDraft(draft => ({ ...draft, ...next }))
  const changeRow = (name: string, next: (row: Row) => Row) =>
    setDraft(draft => ({
      ...draft,
      rows: { ...draft.rows, [name]: next(rowOf(draft, name)) },
    }))

  const shown = useDeferredValue(draft)
  const reading = useMemo(() => readFormula(shown.formula), [shown.formula])
  const typedReading = useMemo(
    () => readFormula(draft.formula),
    [draft.formula]
  )
  const formula = reading.formula ?? null
  const names = typedReading.formula?.names ?? []
  const resultName = formula?.result ?? 'f'

  const { rows, bad } = useMemo(() => {
    const rows = new Map<string, ReadRow>()
    const bad = new Map<string, RowProblem>()
    for (const name of formula?.names ?? []) {
      const read = readRow(rowOf(shown, name))
      if ('problem' in read) bad.set(name, read.problem)
      else rows.set(name, read)
    }
    return { rows, bad }
  }, [formula, shown])

  const units = useMemo(
    () =>
      new Map(
        [...rows].map(([name, { unit, isAngle }]) => [
          name,
          isAngle ? [] : unit,
        ])
      ),
    [rows]
  )
  const ownUnit = useMemo(
    () => formula && bad.size === 0 && unitOfResult(formula.expression, units),
    [bad, formula, units]
  )
  const autoUnit: Unit = ownUnit && 'unit' in ownUnit ? ownUnit.unit : []
  const unitReading = shown.unit === null ? null : parseUnit(shown.unit)
  const unit =
    unitReading === null
      ? autoUnit
      : 'unit' in unitReading
        ? unitReading.unit
        : []

  const answer = useMemo(
    () => (formula && bad.size === 0 ? propagate(formula, rows) : null),
    [bad, formula, rows]
  )
  const propagated = answer && 'result' in answer ? answer.result : null
  // V/mA typed as Ω changes the number, and not only its name
  const ratio =
    formula && ownUnit && 'unit' in ownUnit && unit.length > 0
      ? resultRatio(formula, rows, autoUnit, unit)
      : 1
  const changed =
    ratio !== null && ratio !== 1 ? { from: autoUnit, ratio } : undefined
  const work: Work | null =
    formula && propagated
      ? {
          name: resultName,
          formula,
          rows,
          propagated,
          unit,
          change: changed,
          digits: shown.digits,
          sign: shown.sign,
          look: { commands, per: 'power', isCompact: false },
        }
      : null
  const isWorking = shown.what === 'working' && !start.inMath
  const words: Words = {
    measured: t('units_work_measured'),
    working: t('units_work_working'),
    radians: t('units_work_radians'),
    largest: (name, percent) => t('units_work_largest', { name, percent }),
  }
  const code =
    work &&
    (isWorking
      ? workingCode(work, words)
      : start.inMath
        ? resultLatex(work)
        : `$${resultLatex(work)}$`)

  const problemText = (problem: FormulaProblem) => {
    switch (problem.kind) {
      case 'empty':
        return null
      case 'end':
        return t('units_formula_end')
      case 'long':
        return t('units_formula_long')
      case 'sign':
        return t('units_formula_sign', problem)
      case 'brackets':
        return t('units_formula_brackets')
      case 'function':
        return t('units_formula_function', problem)
      case 'left':
        return t('units_formula_left')
      case 'number':
        return t('units_formula_number', problem)
    }
  }
  const problem = reading.problem ? problemText(reading.problem) : null
  const rowProblems: Record<Exclude<RowProblem, 'empty'>, string> = {
    value: t('units_row_value'),
    error: t('units_row_error'),
    unit: t('units_row_unit'),
  }

  const notes: string[] = []
  // mgh is one quantity, and seldom meant to be
  const long = formula?.names.find(
    name =>
      /^[a-zA-Z]{2,4}$/.test(name) &&
      !/^(?:mu|nu|xi|eta|rho|tau|phi|chi|psi|beta|zeta|iota)$/.test(name)
  )
  if (long) {
    notes.push(t('units_long_name', { name: long, apart: [...long].join('*') }))
  }
  if (formula && /(?:^|[^\p{L}\d_])e(?![\p{L}\d_])/u.test(shown.formula)) {
    notes.push(t('units_is_euler'))
  }
  if (ownUnit && 'clash' in ownUnit) {
    const [a, b] = ownUnit.clash.map(one => unitText(one) || t('units_no_unit'))
    notes.push(t('units_clash', { a, b }))
  } else if (ownUnit && 'inFunction' in ownUnit) {
    notes.push(t('units_in_function'))
  } else {
    const mixed = mixedSizes([...units.values()])
    if (mixed) notes.push(t('units_mixed', { a: mixed[0], b: mixed[1] }))
  }
  const from = unitText(autoUnit)
  const to = unitText(unit)
  if (changed) {
    notes.push(t('units_result_changed', { from: from || 'rad', to }))
  } else if (
    ratio === null &&
    [...units.values()].some(one => one.length > 0)
  ) {
    notes.push(
      t('units_result_differs', { from: from || t('units_no_unit'), to })
    )
  }
  const bare = formula && bad.size === 0 && bareDegrees(formula, rows)
  if (bare) notes.push(t('units_bare_degrees', { name: bare }))
  if (propagated?.curved) {
    const { low, high } = propagated.curved
    const text = (value: number) =>
      Number.isFinite(value)
        ? textNumber(plainNumber(value * (changed?.ratio ?? 1), 3))
        : '?'
    notes.push(t('units_curved', { low: text(low), high: text(high) }))
  }
  if (propagated && propagated.error === 0) notes.push(t('units_no_errors'))

  const shares = propagated
    ? [...propagated.shares].sort((a, b) => b.share - a.share)
    : []

  const input = (
    <>
      {!start.hasPreamble && (
        <p className="science-quiet">{t('units_no_preamble_working')}</p>
      )}
      <OLFormGroup controlId="units-formula" className="science-main-field">
        <OLFormLabel>{t('units_formula')}</OLFormLabel>
        <OLFormControl
          value={draft.formula}
          onChange={event => change({ formula: event.target.value })}
          placeholder="g = 4*pi^2*L/T^2"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
        />
      </OLFormGroup>
      <div className="science-notes" role="status">
        {problem && <p className="science-problem">{problem}</p>}
      </div>
      <div className="science-chips">
        <span className="science-quiet">{t('units_examples')}</span>
        {EXAMPLES.map(([name, formula, rows, unit]) => (
          <button
            key={name}
            type="button"
            className="science-chip"
            onClick={() => change({ formula, rows, unit })}
          >
            {t(name)}
          </button>
        ))}
      </div>
      {names.length > 0 && (
        <div>
          <h3>{t('units_measured')}</h3>
          <p className="science-quiet">{t('units_measured_help')}</p>
          <table className="units-measured">
            <thead>
              <tr>
                <td />
                <th scope="col">{t('units_value')}</th>
                <th scope="col">{t('units_error')}</th>
                <th scope="col">{t('units_unit')}</th>
                <td />
              </tr>
            </thead>
            <tbody>
              {names.map(name => {
                const row = rowOf(draft, name)
                const problem = bad.get(name)
                const isOpen = openReadings === name
                const cell = (key: keyof Row, label: string) => (
                  <td>
                    <OLFormControl
                      aria-label={t('units_cell', { name, what: label })}
                      value={row[key]}
                      inputMode={key === 'unit' ? undefined : 'text'}
                      autoCapitalize="off"
                      isInvalid={problem === key}
                      onChange={event => {
                        const { value } = event.target
                        changeRow(name, row => ({ ...row, [key]: value }))
                      }}
                      onBlur={() =>
                        key === 'value' && changeRow(name, spreadRow)
                      }
                    />
                  </td>
                )
                return (
                  <Fragment key={name}>
                    <tr>
                      <th scope="row">{name}</th>
                      {cell('value', t('units_value'))}
                      {cell('error', t('units_error'))}
                      {cell('unit', t('units_unit'))}
                      <td>
                        <button
                          type="button"
                          className="units-readings-button"
                          aria-expanded={isOpen}
                          aria-label={t('units_readings_of', { name })}
                          title={t('units_readings')}
                          onClick={() => setOpenReadings(isOpen ? null : name)}
                        >
                          <ListNumbers size={20} aria-hidden />
                        </button>
                      </td>
                    </tr>
                    {problem && problem !== 'empty' && (
                      <tr>
                        <td />
                        <td colSpan={4} className="science-problem">
                          {rowProblems[problem]}
                        </td>
                      </tr>
                    )}
                    {isOpen && (
                      <tr>
                        <td colSpan={5}>
                          <ReadingsBox
                            name={name}
                            onUse={(value, error) => {
                              changeRow(name, row => ({ ...row, value, error }))
                              setOpenReadings(null)
                            }}
                          />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {names.length > 0 && (
        <>
          <div className="science-fields">
            <OLFormGroup controlId="units-result-unit">
              <OLFormLabel>{t('units_result_unit')}</OLFormLabel>
              <OLFormControl
                value={draft.unit ?? typedUnit(autoUnit)}
                isInvalid={unitReading !== null && 'problem' in unitReading}
                autoCapitalize="off"
                onChange={event => change({ unit: event.target.value })}
                // an empty field follows the formula again
                onBlur={() =>
                  draft.unit?.trim() === '' && change({ unit: null })
                }
              />
            </OLFormGroup>
            <Choice
              legend={t('units_error_digits')}
              value={String(draft.digits)}
              options={[
                { value: 'auto', name: t('units_error_digits_auto') },
                { value: '1', name: '1' },
                { value: '2', name: '2' },
              ]}
              onChange={value =>
                change({
                  digits: value === '1' ? 1 : value === '2' ? 2 : 'auto',
                })
              }
            />
          </div>
          {start.inMath ? (
            <p className="science-quiet">{t('units_goes_in_formula')}</p>
          ) : (
            <div className="science-fields">
              <Choice
                legend={t('units_what')}
                value={draft.what}
                options={[
                  { value: 'result', name: t('units_what_result') },
                  { value: 'working', name: t('units_what_working') },
                ]}
                onChange={what => change({ what })}
              />
              {draft.what === 'working' && (
                <Choice
                  legend={t('units_error_sign')}
                  value={draft.sign}
                  options={[
                    { value: 'Delta', name: <i>Δg</i>, label: 'Delta' },
                    {
                      value: 'sigma',
                      label: 'sigma',
                      name: (
                        <i>
                          σ<sub>g</sub>
                        </i>
                      ),
                    },
                  ]}
                  onChange={sign => change({ sign })}
                />
              )}
            </div>
          )}
        </>
      )}
      <details>
        <summary>{t('units_formula_how')}</summary>
        <p className="science-quiet units-more-text">
          {t('units_formula_help')}
        </p>
      </details>
    </>
  )

  const formulaShown =
    formula &&
    `${nameLatex(resultName)} = ${expressionLatex(formula.expression)}`
  const isWaiting = [...bad.values()].includes('empty')
  const output = (
    <>
      <div
        className={
          isWorking && work ? 'science-paper units-working' : 'science-paper'
        }
      >
        {work ? (
          <FormulaView
            className="science-formula"
            latex={isWorking ? workingPreview(work) : resultPreview(work)}
            label={`${resultName} = ${textNumber(plainNumber(resultOf(work).value))} ± ${textNumber(plainNumber(resultOf(work).error, 2))} ${unitText(unit)}`}
          />
        ) : formulaShown ? (
          <FormulaView
            className="science-formula"
            latex={formulaShown}
            label={shown.formula}
          />
        ) : (
          <p className="science-empty">{t('units_uncertainty_start')}</p>
        )}
      </div>
      <div className="science-notes" role="status">
        {formula && isWaiting && (
          <p className="science-quiet">{t('units_fill_values')}</p>
        )}
        {answer && 'problem' in answer && (
          <p className="science-problem">
            {answer.problem.kind === 'undefined'
              ? t('units_undefined')
              : t('units_steep', answer.problem)}
          </p>
        )}
        {notes.map(note => (
          <p key={note} className="science-note">
            {note}
          </p>
        ))}
      </div>
      {shares.length > 0 && propagated!.error > 0 && (
        <div>
          <h3>{t('units_shares')}</h3>
          <ul className="units-shares" data-testid="units-shares">
            {shares.map(({ name, share }, i) => {
              const percent = share * 100
              const text =
                percent > 0 && percent < 1
                  ? t('units_share_little', { name })
                  : t('units_share', { name, percent: Math.round(percent) })
              return (
                <li key={name}>
                  <span>{text}</span>
                  <span className="units-bar" aria-hidden>
                    <span
                      className={i === 0 ? 'units-bar-largest' : undefined}
                      style={{ width: `${Math.max(percent, 0.5)}%` }}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {code && <CodeView code={code} testId="units-code" />}
    </>
  )

  return (
    <ScienceDialog
      id="units-uncertainty"
      title={t('toolbox_uncertainty')}
      firstField="units-formula"
      input={input}
      output={output}
      canInsert={code !== null && shown === draft}
      onInsert={() =>
        code &&
        onInsert({
          text: code,
          packages: [
            ...(isWorking
              ? [{ name: 'amsmath', alternatives: ['mathtools'] }]
              : []),
            { name: 'siunitx' },
          ],
          isInline: !isWorking,
        })
      }
      onCancel={onCancel}
    />
  )
}

const rowOf = (draft: Draft, name: string) =>
  Object.hasOwn(draft.rows, name) ? draft.rows[name] : EMPTY_ROW
