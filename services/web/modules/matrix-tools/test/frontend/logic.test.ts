import { expect } from 'chai'
import {
  allValues,
  evaluateLogic,
  Expression,
  Implicant,
  logicLatex,
  parseLogic,
  partsOf,
  simplify,
  sumOfProducts,
  variablesOf,
} from '../../frontend/js/logic'
import {
  compare,
  normalForms,
  TableOptions,
  trueRows,
  truthTable,
  truthTableLatex,
  verdictOf,
} from '../../frontend/js/truth-table'

function read(text: string): Expression {
  const { expression, problem } = parseLogic(text)
  if (!expression) throw new Error(`${text}: ${JSON.stringify(problem)}`)
  return expression
}
const problem = (text: string) => parseLogic(text).problem?.kind ?? null
const latex = (text: string) => logicLatex(read(text), 'logic')
const digital = (text: string) => logicLatex(read(text), 'digital')

let seed = 5
const random = () =>
  (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]

type Values = Record<string, boolean>
// how each connective is worked out here, apart from the code under test
const TRUTH: Record<string, [string[], number]> = {
  // spellings, and the results for 00, 01, 10, 11 as bits
  and: [
    ['and', '∧', '&', '&&', '\\land', '\\wedge ', '*', '/\\', 'AND'],
    0b0001,
  ],
  or: [['or', '∨', '|', '||', '\\lor', '\\vee', '+', '\\/'], 0b0111],
  xor: [['xor', '⊕', '\\oplus', '!='], 0b0110],
  implies: [['implies', '→', '->', '=>', '\\to', '\\implies', '⇒'], 0b1101],
  iff: [['iff', '↔', '<->', '<=>', '\\iff', '\\leftrightarrow', '='], 0b1001],
  nand: [['nand', '↑', '\\uparrow'], 0b1110],
  nor: [['nor', '↓', '\\downarrow'], 0b1000],
}
const NOT = ['not ', '¬', '~', '!', '\\lnot ', '\\neg ']

function randomExpression(
  depth: number,
  names: string[]
): [string, (values: Values) => boolean] {
  if (depth === 0 || random() < 0.15) {
    const name = pick(names)
    return [name, values => values[name]]
  }
  if (random() < 0.25) {
    const [text, value] = randomExpression(depth - 1, names)
    return [`${pick(NOT)}(${text})`, values => !value(values)]
  }
  const [spellings, results] = TRUTH[pick(Object.keys(TRUTH))]
  const [left, leftValue] = randomExpression(depth - 1, names)
  const [right, rightValue] = randomExpression(depth - 1, names)
  return [
    `(${left}) ${pick(spellings)} (${right})`,
    values => {
      const index = (leftValue(values) ? 2 : 0) + (rightValue(values) ? 1 : 0)
      return ((results >> (3 - index)) & 1) === 1
    },
  ]
}

describe('matrix tools: logic expressions', function () {
  it('reads words, symbols, and LaTeX and program spellings', function () {
    for (const text of [
      'p and not q implies r',
      'p AND NOT q IMPLIES r',
      'p ∧ ¬q → r',
      'p & ~q -> r',
      'p && !q => r',
      'p /\\ ~q -> r',
      'p \\land \\lnot q \\to r',
      '$p \\wedge \\neg q \\Rightarrow r$',
      '(p and (not q)) implies r',
      "p * q' -> r",
      '\\left( p \\land \\overline{q} \\right) \\to r',
      'p and \\bar q \\implies r',
    ]) {
      expect(latex(text), text).to.equal('(p \\land \\lnot q) \\to r')
    }
  })

  it('knows which connective binds more tightly', function () {
    expect(latex('not p and q')).to.equal('\\lnot p \\land q')
    expect(latex('p or q and r')).to.equal('p \\lor (q \\land r)')
    expect(latex('p xor q and r')).to.equal('p \\oplus (q \\land r)')
    expect(latex('p or q xor r')).to.equal('p \\lor (q \\oplus r)')
    expect(latex('p -> q or r')).to.equal('p \\to (q \\lor r)')
    expect(latex('p <-> q -> r')).to.equal('p \\leftrightarrow (q \\to r)')
    expect(latex('p -> q -> r')).to.equal('p \\to (q \\to r)')
    expect(latex('p and q and r')).to.equal('p \\land q \\land r')
    expect(latex('p and (q and r)')).to.equal('p \\land (q \\land r)')
    expect(latex('not not p')).to.equal('\\lnot \\lnot p')
  })

  it('reads and writes the digital notation', function () {
    expect(digital("AB' + C")).to.equal('A\\overline{B} + C')
    expect(digital("(A+B)'C")).to.equal('\\overline{A + B}C')
    expect(digital('A(B+C)')).to.equal('A(B + C)')
    expect(digital('A nand B')).to.equal('\\overline{AB}')
    expect(digital('A nor B nor_'.slice(0, 7))).to.equal('\\overline{A + B}')
    expect(digital('A_1 B_2 + A3')).to.equal('A_{1}B_{2} + A_{3}')
    // the overlines must not grow together
    expect(digital("A'B'")).to.equal('\\overline{A}\\,\\overline{B}')
    expect(digital("(AB)'C'D'")).to.equal(
      '\\overline{AB}\\,\\overline{C}\\,\\overline{D}'
    )
    expect(digital("A'(B' + C)")).to.equal('\\overline{A}(\\overline{B} + C)')
    expect(digital('A 1')).to.equal('A \\cdot 1')
    expect(digital('A + 0')).to.equal('A + 0')
  })

  it('reads constants and variables with an index', function () {
    expect(latex('p or T')).to.equal('p \\lor \\top')
    expect(latex('p and false')).to.equal('p \\land \\bot')
    expect(latex('x1 and x_2 and x_{10}')).to.equal(
      'x_{1} \\land x_{2} \\land x_{10}'
    )
    expect(variablesOf([read('x10 or x2 or a or B')])).to.deep.equal([
      'a',
      'B',
      'x_{2}',
      'x_{10}',
    ])
  })

  it('says what is wrong', function () {
    const samples: [string, string][] = [
      ['', 'empty'],
      ['  ', 'empty'],
      ['p ^ q', 'caret'],
      ['p nand q nand r', 'brackets_needed'],
      ['p and q nand r', 'brackets_needed'],
      ['p nor q or r', 'brackets_needed'],
      ['(p and q', 'unbalanced'],
      ['p and q)', 'unbalanced'],
      ['(p]', 'unbalanced'],
      ['p and', 'missing'],
      ['and p', 'missing'],
      ['p or or q', 'missing'],
      ['()', 'missing'],
      ['not', 'missing'],
      ['p q', 'side_by_side'],
      ['p v q', 'side_by_side'],
      ['if p then q', 'word'],
      ['hello', 'word'],
      ['\\forall x', 'word'],
      ['\\constructor', 'word'],
      ['constructor', 'word'],
      ['p # q', 'character'],
      ['p and 2', 'character'],
      ['p % q', 'character'],
      ['é', 'character'],
    ]
    for (const [text, kind] of samples) {
      expect(problem(text), text).to.equal(kind)
    }
  })

  it('agrees with a separate evaluation, also after writing and reading again', function () {
    const names = ['p', 'q', 'r', 's', 'x_{1}']
    for (let i = 0; i < 600; i++) {
      const [text, value] = randomExpression(3, names)
      const expression = read(text)
      const rows = allValues(names)
      expect(rows.length).to.equal(32)
      const again = read(logicLatex(expression, 'logic'))
      for (const values of rows) {
        expect(evaluateLogic(expression, values), text).to.equal(value(values))
        expect(evaluateLogic(again, values), text).to.equal(value(values))
      }
      // capital letters, for the notation without a sign for "and"
      const capital = (t: string) =>
        t.replace(/\\?[a-zA-Z]+(?:_\{1\})?/g, word =>
          names.includes(word) ? word.toUpperCase() : word
        )
      const digitalText = logicLatex(read(capital(text)), 'digital')
      const fromDigital = read(digitalText)
      for (const values of rows) {
        const upper = Object.fromEntries(
          Object.entries(values).map(([name, v]) => [name.toUpperCase(), v])
        )
        expect(evaluateLogic(fromDigital, upper), digitalText).to.equal(
          value(values)
        )
      }
    }
  })
})

// the least cost of a sum of products by trying terms, for up to 3 variables
function bruteForceCosts(variables: number) {
  const size = 2 ** variables
  const terms: { rows: number; cost: number }[] = []
  for (let mask = 0; mask < size; mask++) {
    for (let value = 0; value < size; value++) {
      if ((value & mask) !== value) continue
      let rows = 0
      let letters = 0
      for (let row = 0; row < size; row++) {
        if ((row & mask) === value) rows |= 1 << row
      }
      for (let bit = 1; bit < size; bit <<= 1) if (mask & bit) letters++
      terms.push({ rows, cost: 100 + letters })
    }
  }
  const costs = new Map([[0, 0]])
  let changed = true
  while (changed) {
    changed = false
    for (const [rows, cost] of [...costs]) {
      for (const term of terms) {
        const next = rows | term.rows
        if (cost + term.cost < (costs.get(next) ?? Infinity)) {
          costs.set(next, cost + term.cost)
          changed = true
        }
      }
    }
  }
  return costs
}

const costOf = (terms: Implicant[]) =>
  terms.reduce(
    (sum, { mask }) => sum + 100 + mask.toString(2).replace(/0/g, '').length,
    0
  )

describe('matrix tools: sum of products', function () {
  const names = ['a', 'b', 'c', 'd', 'e']
  const check = (rows: number[], variables: number) => {
    const terms = simplify(rows, variables)
    const used = names.slice(0, variables)
    const expression = sumOfProducts(terms, used)
    expect(trueRows(expression, used)).to.deep.equal(rows)
    return terms
  }

  it('finds the shortest form of every function of up to 3 variables', function () {
    for (const variables of [1, 2, 3]) {
      const costs = bruteForceCosts(variables)
      for (let f = 0; f < 2 ** (2 ** variables); f++) {
        const rows = [...Array(2 ** variables).keys()].filter(
          row => (f >> row) & 1
        )
        expect(
          costOf(check(rows, variables)),
          `${variables}: ${rows}`
        ).to.equal(costs.get(f))
      }
    }
  })

  it('keeps the function for 4 and 5 variables', function () {
    this.timeout(30000)
    for (let i = 0; i < 400; i++) {
      const variables = i % 2 ? 4 : 5
      const share = random()
      const rows = [...Array(2 ** variables).keys()].filter(
        () => random() < share
      )
      check(rows, variables)
    }
  })

  it('gives known shortest forms', function () {
    // the cyclic function of three variables, and one from a textbook
    expect(simplify([1, 2, 3, 4, 5, 6], 3).length).to.equal(3)
    expect(simplify([4, 8, 10, 11, 12, 15], 4).length).to.equal(3)
    expect(simplify([0, 1, 2, 3], 2)).to.deep.equal([{ value: 0, mask: 0 }])
    expect(simplify([], 4)).to.deep.equal([])
  })
})

describe('matrix tools: truth tables', function () {
  const options: TableOptions = {
    parts: true,
    values: 'letters',
    notation: 'logic',
    rules: 'booktabs',
  }

  it('writes a booktabs table with columns for the parts', function () {
    const table = truthTable([read('not p or q')], options)
    expect(truthTableLatex(table, options).code).to.equal(
      [
        '\\begin{center}',
        '  \\begin{tabular}{cc@{\\hspace{2em}}cc}',
        '    \\toprule',
        '    $p$ & $q$ & $\\lnot p$ & $\\lnot p \\lor q$ \\\\',
        '    \\midrule',
        '    T & T & F & T \\\\',
        '    T & F & F & F \\\\',
        '    F & T & T & T \\\\',
        '    F & F & T & T \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{center}',
      ].join('\n')
    )
  })

  it('writes a ruled table with 0 and 1, from all 0', function () {
    const digits: TableOptions = {
      parts: false,
      values: 'digits',
      notation: 'digital',
      rules: 'ruled',
    }
    const table = truthTable([read("AB'")], digits)
    expect(truthTableLatex(table, digits).code).to.equal(
      [
        '\\begin{center}',
        '  \\begin{tabular}{|c|c||c|}',
        '    \\hline',
        '    $A$ & $B$ & $A\\overline{B}$ \\\\',
        '    \\hline',
        '    0 & 0 & 0 \\\\',
        '    0 & 1 & 0 \\\\',
        '    1 & 0 & 1 \\\\',
        '    1 & 1 & 0 \\\\',
        '    \\hline',
        '  \\end{tabular}',
        '\\end{center}',
      ].join('\n')
    )
  })

  it('shows each part once and no result as a part', function () {
    const { columns } = truthTable(
      [read('p -> q'), read('(p -> q) and not p'), read('not p')],
      options
    )
    expect(columns.map(({ latex }) => latex)).to.deep.equal([
      'p',
      'q',
      'p \\to q',
      '(p \\to q) \\land \\lnot p',
      '\\lnot p',
    ])
    expect(partsOf(read('p'))).to.deep.equal([])
  })

  it('agrees with a separate evaluation in every cell of the result', function () {
    for (let i = 0; i < 200; i++) {
      const names = ['a', 'b', 'c', 'd', 'e'].slice(0, 1 + (i % 5))
      const [text, value] = randomExpression(3, names)
      const values = i % 2 ? 'letters' : 'digits'
      const { columns, rows } = truthTable([read(text)], { ...options, values })
      const variables = columns.filter(({ role }) => role === 'variable')
      expect(rows.length).to.equal(2 ** variables.length)
      // every choice of values comes once
      expect(
        new Set(rows.map(row => row.slice(0, variables.length).join())).size
      ).to.equal(rows.length)
      expect(rows[0].slice(0, variables.length)).to.deep.equal(
        variables.map(() => values === 'letters')
      )
      for (const row of rows) {
        const given = Object.fromEntries(
          variables.map(({ latex }, c) => [latex, row[c]])
        )
        expect(row[row.length - 1], text).to.equal(value(given))
      }
    }
  })

  it('tells tautologies, contradictions and equivalent expressions', function () {
    expect(verdictOf(read('p or not p'))).to.equal('tautology')
    expect(verdictOf(read('((p -> q) and p) -> q'))).to.equal('tautology')
    expect(verdictOf(read('p and not p'))).to.equal('contradiction')
    expect(verdictOf(read('p -> q'))).to.equal('neither')
    expect(verdictOf(read('T'))).to.equal('tautology')
    const [same, other] = compare([
      read('not (p and q)'),
      read('not p or not q'),
      read('not p and not q'),
    ])
    expect(same).to.deep.equal({ first: 0, second: 1, difference: null })
    expect(other.difference).to.deep.equal({ p: false, q: true })
    // variables that are only in one of them count too
    expect(compare([read('p'), read('p and (q or not q)')])[0].difference).to.be
      .null
  })

  it('writes the canonical and the shortest form', function () {
    const both = { canonical: true, simplified: true }
    expect(normalForms([read('p -> q')], 'logic', both)!.code).to.equal(
      [
        '\\begin{align*}',
        '  p \\to q &\\equiv (\\lnot p \\land \\lnot q) \\lor (\\lnot p \\land q) \\lor (p \\land q) \\\\',
        '  &\\equiv q \\lor \\lnot p',
        '\\end{align*}',
      ].join('\n')
    )
    expect(normalForms([read("AB + AB'")], 'digital', both)!.code).to.equal(
      [
        '\\begin{align*}',
        '  AB + A\\overline{B} &= A\\overline{B} + AB \\\\',
        '  &= \\sum m(2, 3) \\\\',
        '  &= A',
        '\\end{align*}',
      ].join('\n')
    )
    expect(normalForms([read('p and not p')], 'logic', both)!.code).to.equal(
      '\\[\n  p \\land \\lnot p \\equiv \\bot\n\\]'
    )
    expect(
      normalForms([read('p')], 'logic', { canonical: false, simplified: false })
    ).to.be.null
  })

  it('leaves out the shortest form when it is the canonical one', function () {
    expect(
      normalForms([read('p xor q')], 'logic', {
        canonical: true,
        simplified: true,
      })!.code.match(/\\equiv/g)
    ).to.have.length(1)
  })

  it('breaks a long form over lines', function () {
    const { code } = normalForms([read('a xor b xor c xor d xor e')], 'logic', {
      canonical: true,
      simplified: false,
    })!
    expect(code.split('\\\\\n').length).to.be.greaterThan(4)
    expect(code).to.include('&\\quad {}\\lor (')
    expect(code.match(/\\land/g)!.length).to.equal(16 * 4)
  })
})
