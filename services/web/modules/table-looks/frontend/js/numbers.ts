/** A number that siunitx prints exactly as it is written */
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/
/** What stands for a missing number */
const MISSING = /^(?:-{1,3}|–|—|n\/a|N\/A|NA|\\textemdash|\\textendash)?$/

export type NumberFormat = { sign: boolean; before: number; after: number }

/**
 * How many digits the numbers of a column have, or null when something else
 * is in it too
 */
export function numberFormat(cells: string[]): NumberFormat | null {
  const numbers = cells.filter(cell => !MISSING.test(cell))
  if (numbers.length === 0 || !numbers.every(cell => NUMBER.test(cell))) {
    return null
  }
  const parts = numbers.map(number => number.replace('-', '').split('.'))
  return {
    sign: numbers.some(number => number.startsWith('-')),
    before: Math.max(...parts.map(([digits]) => digits.length)),
    after: Math.max(...parts.map(([, digits = '']) => digits.length)),
  }
}

/** A column of siunitx that has room for the numbers */
export function numberColumn({ sign, before, after }: NumberFormat) {
  const options = [`table-format=${sign ? '-' : ''}${before}.${after}`]
  // otherwise 12345 would get a space in it
  if (before > 4 || after > 4) options.push('group-digits=none')
  return `S[${options.join(', ')}]`
}
