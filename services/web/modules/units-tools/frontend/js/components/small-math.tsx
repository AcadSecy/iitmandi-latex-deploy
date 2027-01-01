import { Fragment, ReactNode } from 'react'

const SIGNS: Record<string, string> = {
  hbar: 'ħ',
  varepsilon: 'ε',
  mu: 'μ',
  alpha: 'α',
  sigma: 'σ',
  lambda: 'λ',
  gamma: 'γ',
  Phi: 'Φ',
  infty: '∞',
}

/** The short symbols of the constants, such as m_{\mathrm{e}}c^2, as text */
export function SmallMath({ latex }: { latex: string }) {
  const read = (text: string): ReactNode[] =>
    (
      text.match(
        /[_^](?:\{(?:[^{}]|\{[^{}]*\})*\}|\\[a-zA-Z]+|.)|\\mathrm\{[^{}]*\}|\\[a-zA-Z]+ ?|[^\\_^]/g
      ) ?? []
    ).map((part, i) => {
      if (/^[_^]/.test(part)) {
        const inner = part.slice(1).replace(/^\{(.*)\}$/, '$1')
        return part[0] === '_' ? (
          <sub key={i}>{read(inner)}</sub>
        ) : (
          <sup key={i}>{read(inner)}</sup>
        )
      }
      const upright = /^\\mathrm\{(.*)\}$/.exec(part)
      if (upright) return <span key={i}>{upright[1]}</span>
      if (part[0] === '\\') {
        return <i key={i}>{SIGNS[part.slice(1).trim()] ?? ''}</i>
      }
      return /[a-zA-Z]/.test(part) ? (
        <i key={i}>{part}</i>
      ) : (
        <Fragment key={i}>{part === '-' ? '−' : part}</Fragment>
      )
    })
  return <span className="units-small-math">{read(latex)}</span>
}
