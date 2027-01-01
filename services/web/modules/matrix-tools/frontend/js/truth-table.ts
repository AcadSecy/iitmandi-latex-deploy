import {
  allValues,
  evaluateLogic,
  Expression,
  logicLatex,
  Notation,
  partsOf,
  simplify,
  sumOfProducts,
  variablesOf,
} from './logic'
import {
  chain,
  Display,
  displayLatex,
  mathWidth,
  Row as MathRow,
} from './matrix-latex'

export type TableOptions = {
  /** Columns for the parts of each expression */
  parts: boolean
  /** T and F, or 1 and 0 */
  values: 'letters' | 'digits'
  notation: Notation
  rules: 'booktabs' | 'ruled'
}

export type TruthTable = {
  /** The headings, as math */
  columns: { latex: string; role: 'variable' | 'part' | 'result' }[]
  rows: boolean[][]
}

/** The table as it reads: T/F tables start with all true, 1/0 with all 0 */
export function truthTable(
  expressions: Expression[],
  { parts, values, notation }: TableOptions
): TruthTable {
  const names = variablesOf(expressions)
  const columns: (TruthTable['columns'][number] & { of: Expression })[] =
    names.map(name => ({
      latex: name,
      role: 'variable',
      of: { kind: 'variable', name },
    }))
  const latex = (e: Expression) => logicLatex(e, notation)
  if (parts) {
    const seen = new Set(expressions.map(latex))
    for (const part of expressions.flatMap(partsOf)) {
      if (seen.has(latex(part))) continue
      seen.add(latex(part))
      columns.push({ latex: latex(part), role: 'part', of: part })
    }
  }
  for (const expression of expressions) {
    columns.push({ latex: latex(expression), role: 'result', of: expression })
  }
  const choices = allValues(names)
  if (values === 'letters') choices.reverse()
  return {
    columns: columns.map(({ latex, role }) => ({ latex, role })),
    rows: choices.map(choice =>
      columns.map(({ of }) => evaluateLogic(of, choice))
    ),
  }
}

export const valueText = (value: boolean, values: TableOptions['values']) =>
  values === 'letters' ? (value ? 'T' : 'F') : value ? '1' : '0'

/** The table as a tabular in a center environment */
export function truthTableLatex(
  { columns, rows }: TruthTable,
  { values, rules }: TableOptions
) {
  const ruled = rules === 'ruled'
  const variables = columns.filter(({ role }) => role === 'variable').length
  const others = columns.length - variables
  const format = ruled
    ? `|${'c|'.repeat(variables)}${variables ? '|' : ''}${'c|'.repeat(others)}`
    : `${'c'.repeat(variables)}${variables ? '@{\\hspace{2em}}' : ''}${'c'.repeat(others)}`
  const heading = columns.map(({ latex }) => `$${latex}$`).join(' & ')
  const body = rows.map(
    row => `${row.map(value => valueText(value, values)).join(' & ')} \\\\`
  )
  const lines = ruled
    ? ['\\hline', `${heading} \\\\`, '\\hline', ...body, '\\hline']
    : [
        '\\toprule',
        `${heading} \\\\`,
        '\\midrule',
        // a little space after every fourth row of a long table
        ...body.flatMap((line, i) =>
          rows.length > 8 && i % 4 === 3 && i < rows.length - 1
            ? [line, '\\addlinespace']
            : [line]
        ),
        '\\bottomrule',
      ]
  const text = columns.reduce(
    (sum, { latex }) => sum + Math.max(mathWidth(latex), 0.7),
    variables ? 1 : 0
  )
  // the gaps between columns do not get smaller with the type
  const fits = (size: number, gap: number) =>
    text * size + columns.length * gap <= 28.5
  const sizes: [string[], boolean][] = [
    [[], fits(1, 1.2)],
    [['\\small'], fits(0.92, 1.2)],
    [['\\footnotesize'], fits(0.84, 1.2)],
  ]
  const narrow = ['\\footnotesize', '\\setlength{\\tabcolsep}{3pt}']
  const size = sizes.find(([, isEnough]) => isEnough)?.[0] ?? narrow
  return {
    code: [
      '\\begin{center}',
      ...size.map(line => `  ${line}`),
      `  \\begin{tabular}{${format}}`,
      ...lines.map(line => `    ${line}`),
      '  \\end{tabular}',
      '\\end{center}',
    ].join('\n'),
    tooWide: size === narrow && !fits(0.84, 0.6),
  }
}

export type Verdict = 'tautology' | 'contradiction' | 'neither'

export function verdictOf(expression: Expression): Verdict {
  const results = allValues(variablesOf([expression])).map(values =>
    evaluateLogic(expression, values)
  )
  if (results.every(Boolean)) return 'tautology'
  return results.some(Boolean) ? 'neither' : 'contradiction'
}

export type Comparison = {
  first: number
  second: number
  /** Values for which the two differ, or null when they are equivalent */
  difference: Record<string, boolean> | null
}

/** Whether each two of the expressions are equivalent */
export function compare(expressions: Expression[]): Comparison[] {
  const names = variablesOf(expressions)
  return expressions.flatMap((a, first) =>
    expressions.slice(first + 1).map((b, i) => ({
      first,
      second: first + 1 + i,
      difference:
        allValues(names).find(
          values => evaluateLogic(a, values) !== evaluateLogic(b, values)
        ) ?? null,
    }))
  )
}

/** The rows, numbered from all false, where the expression is true */
export const trueRows = (expression: Expression, names: string[]) =>
  allValues(names).flatMap((values, row) =>
    evaluateLogic(expression, values) ? [row] : []
  )

/** The terms of a sum, each with the "or" before it except the first */
function sumParts(sum: Expression, notation: Notation, sign: string) {
  const terms: Expression[] = []
  let rest = sum
  while (rest.kind === 'or') {
    terms.unshift(rest.right)
    rest = rest.left
  }
  terms.unshift(rest)
  const or = notation === 'digital' ? '+' : '\\lor'
  return terms.map((term, i) => {
    const latex = logicLatex(term, notation)
    const inBrackets =
      terms.length > 1 && notation === 'logic' && term.kind === 'and'
    return `${i ? or : sign} ${inBrackets ? `(${latex})` : latex}`
  })
}

/** Lines that show the forms of the expressions that the user asked for */
export function normalForms(
  expressions: Expression[],
  notation: Notation,
  { canonical, simplified }: { canonical: boolean; simplified: boolean }
): Display | null {
  if (!canonical && !simplified) return null
  const equals = notation === 'digital' ? '=' : '\\equiv'
  const rows: MathRow[] = []
  for (const expression of expressions) {
    const names = variablesOf([expression])
    const trueAt = trueRows(expression, names)
    const latex = logicLatex(expression, notation)
    // a long expression has a line of its own before its forms
    const isShort = mathWidth(latex) <= 9
    if (!isShort) rows.push({ left: '', right: latex })
    let left = isShort ? latex : ''
    const add = (parts: string[]) => {
      rows.push(...chain(left, parts, ' '))
      left = ''
    }
    if (canonical) {
      const full = 2 ** names.length - 1
      const terms = trueAt.map(value => ({ value, mask: full }))
      add(sumParts(sumOfProducts(terms, names), notation, equals))
      if (notation === 'digital' && names.length > 0 && trueAt.length > 0) {
        add([`${equals} \\sum m(${trueAt.join(', ')})`])
      }
    }
    if (simplified) {
      const terms = simplify(trueAt, names.length)
      const isSame =
        canonical && terms.every(({ mask }) => mask === 2 ** names.length - 1)
      if (!isSame) {
        add(sumParts(sumOfProducts(terms, names), notation, equals))
      }
    }
  }
  return displayLatex(rows)
}
