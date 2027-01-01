import type { Fit } from './fit'

export type Explanation = {
  /** Translation keys of the sentences */
  sentences: string[]
  /** The formulas, the same in every language */
  formulas: string[]
}

/** How the numbers of a fit were found, in words and formulas */
export function explain({
  model,
  weights,
  freedom,
  isExact,
}: Pick<Fit, 'model' | 'weights' | 'freedom' | 'isExact'>): Explanation {
  const sentences: string[] = []
  const formulas: string[] = []
  const isOrigin = model === 'origin'

  if (model === 'power') {
    sentences.push('line_fit_how_power')
    formulas.push('ln y = ln a + n ln x', 'u(a) = a · u(ln a)')
  } else if (model === 'exponential') {
    sentences.push('line_fit_how_exponential')
    formulas.push('ln y = ln a + b x', 'u(a) = a · u(ln a)')
  }
  const isLog = formulas.length > 0
  if (weights === 'none') {
    sentences.push(
      isLog ? 'line_fit_how_plain_log' : 'line_fit_how_plain',
      freedom > 0 ? 'line_fit_how_scatter' : 'line_fit_how_two'
    )
  } else {
    sentences.push('line_fit_how_weighted')
    if (weights !== 'y') sentences.push('line_fit_how_both')
    if (isLog) sentences.push('line_fit_how_relative')
    sentences.push('line_fit_how_given')
  }
  // in logarithms the same formulas hold for ln y and ln x
  if (weights === 'none') {
    formulas.push(
      ...(isOrigin
        ? ['b = Σxy / Σx²']
        : ['b = Σ(x − x̄)(y − ȳ) / Σ(x − x̄)²', 'a = ȳ − b x̄'])
    )
    if (freedom > 0 && !isExact) {
      formulas.push(
        ...(isOrigin
          ? ['s² = Σ(y − bx)² / (N − 1)', 'u(b) = s / √Σx²']
          : [
              's² = Σ(y − a − bx)² / (N − 2)',
              'u(b) = s / √Σ(x − x̄)²',
              'u(a) = s √(1/N + x̄² / Σ(x − x̄)²)',
            ])
      )
    }
  } else {
    formulas.push(
      weights === 'y'
        ? 'w = 1 / u(y)²'
        : weights === 'x'
          ? 'w = 1 / (b u(x))²'
          : 'w = 1 / (u(y)² + (b u(x))²)'
    )
    if (weights === 'y') {
      formulas.push(
        ...(isOrigin
          ? ['b = Σwxy / Σwx²', 'u(b) = 1 / √Σwx²']
          : [
              'x̄ = Σwx / Σw,  ȳ = Σwy / Σw',
              'b = Σw(x − x̄)(y − ȳ) / Σw(x − x̄)²',
              'a = ȳ − b x̄',
              'u(b) = 1 / √Σw(x − x̄)²',
              'u(a) = √(1/Σw + x̄² / Σw(x − x̄)²)',
            ])
      )
    }
    formulas.push(isOrigin ? 'χ² = Σw(y − bx)²' : 'χ² = Σw(y − a − bx)²')
  }
  sentences.push(isOrigin ? 'line_fit_how_r_origin' : 'line_fit_how_r')
  if (isLog) sentences.push('line_fit_how_r_log')
  return { sentences, formulas }
}
