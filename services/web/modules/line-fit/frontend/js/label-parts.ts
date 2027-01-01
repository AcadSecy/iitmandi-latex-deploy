// A label as the preview shows it: x^2, $v_0$ and $\lambda$ without their signs

export type LabelPart = { text: string; shift: 'up' | 'down' | null }

const COMMANDS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  eta: 'η',
  theta: 'θ',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'µ',
  nu: 'ν',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Sigma: 'Σ',
  Phi: 'Φ',
  Omega: 'Ω',
  circ: '°',
  cdot: '·',
  times: '×',
  pm: '±',
  mathrm: '',
  text: '',
}

export function labelParts(label: string): LabelPart[] {
  const isMath = label.split('$').length % 2 === 1 && label.includes('$')
  const plain = label
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\\([a-zA-Z]+)\s*/g, (_, name) => COMMANDS[name] ?? name)
    .replace(/\\[,;! ]/g, ' ')
  const text = isMath ? plain.replace(/\$/g, '') : plain
  const parts: LabelPart[] = []
  const index = isMath
    ? '|_\\{([^{}]*)\\}|_(\\w)'
    : '|()(?<=\\b\\p{L})_(\\w)\\b'
  const signs = new RegExp(`\\^\\{([^{}]*)\\}|\\^(-?\\w+|°)${index}`, 'gu')
  let end = 0
  const add = (part: string, shift: LabelPart['shift']) => {
    const shown = isMath ? part.replace(/[{}]/g, '') : part
    if (shown) parts.push({ text: shown, shift })
  }
  for (const match of text.matchAll(signs)) {
    const [whole, group, one, lowGroup, low] = match
    add(text.slice(end, match.index), null)
    const up = group ?? one
    if (up === '°') add(up, null)
    else if (up !== undefined) add(up, 'up')
    else add(lowGroup || low || '', 'down')
    end = match.index + whole.length
  }
  add(text.slice(end), null)
  return parts
}
