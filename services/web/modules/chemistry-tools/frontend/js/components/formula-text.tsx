import { Fragment } from 'react'
import { Substance } from '../reaction'

/** A formula with its small digits, such as CuSO₄·5H₂O or SO₄²⁻ */
export default function FormulaText({ core, charge }: Substance) {
  const size = Math.abs(charge)
  return (
    <span className="reaction-formula">
      {(core.match(/[^\d.]+|\d+|\./g) ?? []).map((part, i, parts) => {
        if (part === '.') return <Fragment key={i}>·</Fragment>
        const isCount =
          /\d/.test(part) && /[a-zA-Z)\]]$/.test(parts[i - 1] ?? '')
        return isCount ? (
          <sub key={i}>{part}</sub>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        )
      })}
      {charge !== 0 && (
        <sup>
          {size > 1 && size}
          {charge > 0 ? '+' : '−'}
        </sup>
      )}
    </span>
  )
}
