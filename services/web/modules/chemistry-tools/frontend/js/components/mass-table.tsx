import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { AmountUnit, amounts, molarMass, shortNumber } from '../masses'
import { isSubstance, Reaction } from '../reaction'
import FormulaText from './formula-text'

const UNITS: AmountUnit[] = ['g', 'mg', 'kg', 'mol', 'mmol']

/** The molar masses, and what goes together when one amount is given */
export default function MassTable({
  reaction,
  isBalanced,
}: {
  reaction: Reaction
  isBalanced: boolean
}) {
  const { t } = useTranslation()
  const [given, setGiven] = useState(0)
  const [typed, setTyped] = useState('1')
  const [unit, setUnit] = useState<AmountUnit>('mol')

  const all = reaction.sides.flatMap((side, i) =>
    side.filter(isSubstance).map(substance => ({ substance, side: i }))
  )
  const weighed = all.flatMap(({ substance }, i) =>
    substance.atoms.size > 0 ? [i] : []
  )
  if (weighed.length === 0) return null
  const start = weighed.includes(given) ? given : weighed[0]
  const amount = Number(typed.trim().replace(',', '.') || NaN)
  const shares = isBalanced ? amounts(reaction, start, amount, unit) : null
  const total = (side: number) =>
    shares!.reduce(
      (sum, one) => sum + (one.side === side ? (one.gram ?? 0) : 0),
      0
    )
  const oneIsotope = [
    ...new Set(
      all.flatMap(({ substance }) => molarMass(substance)?.oneIsotope ?? [])
    ),
  ]
  // a substance on both sides is listed twice only where the amounts differ
  const listed = all
    .map((one, i) => ({ ...one, i }))
    .filter(
      ({ substance, i }) =>
        substance.atoms.size > 0 &&
        (isBalanced ||
          all.findIndex(other => other.substance.core === substance.core) === i)
    )

  return (
    <>
      <h3>{t('chemistry_masses')}</h3>
      {isBalanced && (
        <div className="reaction-amount">
          <OLFormSelect
            aria-label={t('chemistry_amount_of')}
            value={start}
            onChange={event => setGiven(Number(event.target.value))}
          >
            {weighed.map(i => (
              <option key={i} value={i}>
                {all[i].substance.formula}
              </option>
            ))}
          </OLFormSelect>
          <OLFormControl
            aria-label={t('chemistry_amount')}
            inputMode="decimal"
            value={typed}
            isInvalid={!shares}
            onChange={event => setTyped(event.target.value)}
          />
          <OLFormSelect
            aria-label={t('chemistry_amount_unit')}
            value={unit}
            onChange={event => setUnit(event.target.value as AmountUnit)}
          >
            {UNITS.map(name => (
              <option key={name}>{name}</option>
            ))}
          </OLFormSelect>
        </div>
      )}
      <div className="science-table-box">
        <table className="science-table" data-testid="reaction-masses">
          <thead>
            <tr>
              <th scope="col">{t('chemistry_substance')}</th>
              <th scope="col">g/mol</th>
              {shares && <th scope="col">mol</th>}
              {shares && <th scope="col">g</th>}
            </tr>
          </thead>
          <tbody>
            {listed.map(({ substance, i }) => (
              <tr key={i}>
                <th scope="row">
                  <FormulaText {...substance} />
                </th>
                <td>{molarMass(substance)!.text}</td>
                {shares && <td>{shortNumber(shares[i].mol)}</td>}
                {shares && <td>{shortNumber(shares[i].gram!)}</td>}
              </tr>
            ))}
            {shares && (
              <>
                <tr className="reaction-totals">
                  <th scope="row">{t('chemistry_total_left')}</th>
                  <td colSpan={3}>{shortNumber(total(0))}</td>
                </tr>
                <tr className="reaction-totals">
                  <th scope="row">{t('chemistry_total_right')}</th>
                  <td colSpan={3}>{shortNumber(total(1))}</td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
      {!isBalanced && reaction.arrows.length === 1 && (
        <p className="science-quiet">{t('chemistry_balance_first')}</p>
      )}
      {oneIsotope.length > 0 && (
        <p className="science-quiet">
          {t('chemistry_one_isotope', { elements: oneIsotope.join(', ') })}
        </p>
      )}
    </>
  )
}
