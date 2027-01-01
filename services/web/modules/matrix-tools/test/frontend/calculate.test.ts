import { expect } from 'chai'
import {
  calculate,
  Finding,
  Operation,
  Problem,
  quadraticRootsLatex,
  Task,
} from '../../frontend/js/calculate'
import { parsePoly, polyLatex } from '../../frontend/js/algebra'
import { quadraticRoots } from '../../frontend/js/linear-algebra'
import { ONE, rational } from '../../frontend/js/rational'
import { mathWidth, matrixLatex } from '../../frontend/js/matrix-latex'
import { readLatexMatrices } from '../../frontend/js/matrix-input'

const grid = (text: string) =>
  text.split(';').map(row => row.trim().split(/\s+/))

function run(operation: Operation, a: string, more: Partial<Task> = {}) {
  return calculate({
    operation,
    a: grid(a),
    b: [['']],
    side: [],
    brackets: 'parentheses',
    power: 2,
    steps: false,
    ...more,
  })
}
function latex(operation: Operation, a: string, more: Partial<Task> = {}) {
  const result = run(operation, a, more)
  if (result.problem) throw new Error(JSON.stringify(result.problem))
  return result.display.code
}
const flat = (text: string) => text.replace(/\s+/g, ' ')
const problem = (
  operation: Operation,
  a: string,
  more: Partial<Task> = {}
): Problem | null => run(operation, a, more).problem
const findings = (
  operation: Operation,
  a: string,
  more: Partial<Task> = {}
): Finding[] => {
  const result = run(operation, a, more)
  return result.problem ? [] : result.findings
}
const EXAMPLE = '2 1 1;4 -6 0;-2 7 2'

describe('matrix tools: what is inserted', function () {
  it('writes a matrix in every kind of brackets', function () {
    expect(latex('insert', '1 2;3 4')).to.equal(
      '\\[\n  \\begin{pmatrix}\n    1 & 2 \\\\\n    3 & 4\n  \\end{pmatrix}\n\\]'
    )
    const environment = {
      square: 'bmatrix',
      bars: 'vmatrix',
      double_bars: 'Vmatrix',
      braces: 'Bmatrix',
      none: 'matrix',
    } as const
    for (const [brackets, name] of Object.entries(environment)) {
      expect(
        latex('insert', '1 2', { brackets: brackets as Task['brackets'] })
      ).to.include(`\\begin{${name}}`)
    }
  })

  it('writes an upright line and leaves out \\[ \\] inside math', function () {
    expect(
      latex('insert', '1 2 3;4 5 6', { bar: 2, brackets: 'square', bare: true })
    ).to.equal(
      '\\left[\\begin{array}{cc|c}\n  1 & 2 & 3 \\\\\n  4 & 5 & 6\n\\end{array}\\right]'
    )
  })

  it('keeps empty cells, fractions and entries that start with a bracket', function () {
    expect(
      matrixLatex(
        [
          ['\\frac{1}{2}', ''],
          ['[x]', '*'],
        ],
        'none'
      )
    ).to.equal(
      '\\begin{matrix}\n  \\frac{1}{2} &  \\\\[3pt]\n  {[x]} & {*}\n\\end{matrix}'
    )
  })

  it('loads again what it wrote', function () {
    for (const brackets of ['parentheses', 'braces', 'double_bars'] as const) {
      for (const bar of [undefined, 1]) {
        const cells = [
          ['a_{11}', '\\frac{1}{2}'],
          ['-3', '\\lambda'],
        ]
        const [again] = readLatexMatrices(matrixLatex(cells, brackets, bar))
        expect(again.cells).to.deep.equal(cells)
        expect(again.brackets).to.equal(brackets)
        expect(again.bar).to.equal(bar)
        expect(again.exact).to.be.true
      }
    }
  })
})

describe('matrix tools: results and steps', function () {
  it('works out small determinants the usual way', function () {
    expect(flat(latex('determinant', '1 2;3 4', { steps: true }))).to.equal(
      '\\[ \\begin{vmatrix} 1 & 2 \\\\ 3 & 4 \\end{vmatrix} = 1 \\cdot 4 - 2 \\cdot 3 = -2 \\]'
    )
    const code = flat(latex('determinant', EXAMPLE, { steps: true }))
    expect(code).to.include(
      '&= 2\\begin{vmatrix} -6 & 0 \\\\ 7 & 2 \\end{vmatrix} - \\begin{vmatrix} 4 & 0 \\\\ -2 & 2 \\end{vmatrix} + \\begin{vmatrix} 4 & -6 \\\\ -2 & 7 \\end{vmatrix}'
    )
    expect(code).to.include('= 2 \\cdot (-12) - 8 + 16 = -16')
    // first factors 0, 1, -1 and a fraction
    expect(
      flat(latex('determinant', '-1 0 1/2;1 2 3;4 5 6', { steps: true }))
    ).to.include(
      '= -(-3) + \\frac{1}{2} \\cdot (-3) = \\frac{3}{2} \\end{align*}'
    )
    expect(
      flat(latex('determinant', '0 0 0;1 2 3;4 5 6', { steps: true }))
    ).to.match(/\\end\{vmatrix\} = 0 \\\]$/)
  })

  it('writes only lines that have the right value', function () {
    let seed = 3
    const random = () =>
      (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
    const entry = () => {
      const n = Math.floor(random() * 13) - 6
      return random() < 0.7 ? `${n}` : `${n}/${2 + Math.floor(random() * 4)}`
    }
    const value = (math: string) => polyLatex(parsePoly(math))
    const matrix = (rows: number, columns: number) =>
      Array.from({ length: rows }, () =>
        Array.from({ length: columns }, entry).join(' ')
      ).join(';')
    let lines = 0
    for (let i = 0; i < 150; i++) {
      const size = 2 + (i % 2)
      const result = run('determinant', matrix(size, size), { steps: true })
      if (result.problem) throw new Error(result.problem.kind)
      const code = result.display.math
      const sides = flat(code)
        .replace(/\\(?:begin|end)\{align\*\}|\\[[\]]|&=/g, m =>
          m === '&=' ? '=' : ''
        )
        .split(/ = /)
        .filter(side => !side.includes('vmatrix'))
        .map(side => value(side.replace(/\\\\\s*$/, '').trim()))
      expect(new Set(sides).size, code).to.equal(1)
      lines += sides.length
      const product = latex('product', matrix(2, 3), {
        b: grid(matrix(3, 2)),
        steps: true,
      })
      for (const line of product.split('\n')) {
        const both = /c_\{\d\d\} &= (.*)$/.exec(line)
        const next = both && product.slice(product.indexOf(line))
        const result = next && /\n\s*= (.*?)(?: \\\\)?\n/.exec(next)
        if (both && result) {
          expect(value(both[1])).to.equal(value(result[1]))
          lines++
        }
      }
    }
    expect(lines).to.be.greaterThan(300)
  })

  it('works out larger determinants by row operations', function () {
    const code = flat(
      latex('determinant', '0 1 0 0;1 0 0 0;0 0 2 0;0 0 0 3', { steps: true })
    )
    expect(code).to.include('\\xrightarrow{R_1 \\leftrightarrow R_2}')
    expect(code).to.include(
      '\\det A &= (-1)^{1} \\cdot 1 \\cdot 1 \\cdot 2 \\cdot 3 = -6'
    )
  })

  it('writes every row operation over its arrow', function () {
    const code = flat(latex('reduced', EXAMPLE, { steps: true }))
    expect(code).to.include(
      '\\xrightarrow{\\substack{R_2 \\to R_2 - 2R_1 \\\\ R_3 \\to R_3 + R_1}}'
    )
    expect(code).to.include('\\xrightarrow{R_2 \\to -\\frac{1}{8}R_2}')
    expect(code).to.match(
      /\\begin\{pmatrix\} 1 & 0 & 0 \\\\ 0 & 1 & 0 \\\\ 0 & 0 & 1 \\end\{pmatrix\} \\end\{align\*\}$/
    )
    // more than three go above and below
    const many = flat(latex('echelon', '1 0;1 0;2 0;3 0;4 1', { steps: true }))
    expect(many).to.include(
      '\\xrightarrow[\\substack{R_4 \\to R_4 - 3R_1 \\\\ R_5 \\to R_5 - 4R_1}]{\\substack{R_2 \\to R_2 - R_1 \\\\ R_3 \\to R_3 - 2R_1}}'
    )
    expect(findings('echelon', '1 2;0 3')).to.include('already_echelon')
  })

  it('writes the inverse, or that there is none', function () {
    expect(flat(latex('inverse', '1 2;3 4'))).to.equal(
      '\\[ \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}^{-1} = \\begin{pmatrix} -2 & 1 \\\\[3pt] \\frac{3}{2} & -\\frac{1}{2} \\end{pmatrix} \\]'
    )
    expect(flat(latex('inverse', '1 2;3 4', { steps: true }))).to.include(
      '(A \\mid I) &= \\left(\\begin{array}{cc|cc}'
    )
    for (const steps of [true, false]) {
      expect(latex('inverse', '1 2;2 4', { steps })).to.include(
        '= 0, \\text{ so there is no inverse}'
      )
      expect(findings('inverse', '1 2;2 4', { steps })).to.include('singular')
    }
  })

  it('writes the solutions of Ax = b in all three cases', function () {
    const unique = { side: ['5', '-2', '9'] }
    expect(findings('solve', EXAMPLE, unique)).to.deep.equal(['one_solution'])
    expect(flat(latex('solve', EXAMPLE, unique))).to.include(
      '= \\begin{pmatrix} 1 \\\\ 1 \\\\ 2 \\end{pmatrix}'
    )
    const many = { side: ['3', '6'] }
    expect(findings('solve', '1 2 0;2 4 0', many)).to.deep.equal([
      'many_solutions',
    ])
    expect(flat(latex('solve', '1 2 0;2 4 0', many))).to.include(
      '= \\begin{pmatrix} 3 \\\\ 0 \\\\ 0 \\end{pmatrix} + t_{1} \\begin{pmatrix} -2 \\\\ 1 \\\\ 0 \\end{pmatrix}'
    )
    expect(flat(latex('solve', '1 2 0;2 4 0', many))).to.include(
      '\\text{for all numbers } t_{1}, t_{2}'
    )
    const none = { side: ['3', '7'] }
    expect(findings('solve', '1 2;2 4', none)).to.deep.equal(['no_solution'])
    expect(latex('solve', '1 2;2 4', { ...none, steps: true })).to.include(
      '\\text{Row 2 says } 0 = 1, \\text{ so there is no solution}'
    )
    expect(latex('solve', '1 2;2 4', none)).to.include('has no solution')
  })

  it('adds and multiplies matrices, also with letters', function () {
    expect(
      flat(latex('product', '1 2;3 4', { b: grid('5 6;7 8'), steps: true }))
    ).to.include(
      'AB &= \\begin{pmatrix} 1 \\cdot 5 + 2 \\cdot 7 & 1 \\cdot 6 + 2 \\cdot 8 \\\\ 3 \\cdot 5 + 4 \\cdot 7 & 3 \\cdot 6 + 4 \\cdot 8 \\end{pmatrix} = \\begin{pmatrix} 19 & 22 \\\\ 43 & 50 \\end{pmatrix}'
    )
    expect(flat(latex('product', 'a b', { b: grid('x;y') }))).to.include(
      '= \\begin{pmatrix} ax + by \\end{pmatrix}'
    )
    expect(flat(latex('sum', 'a_11 1', { b: grid('a_11 -2') }))).to.include(
      '= \\begin{pmatrix} 2a_{11} & -1 \\end{pmatrix}'
    )
    // too wide to work out inside the matrix
    const wide = latex('product', '1 2 3 4;5 6 7 8;1 2 3 4;5 6 7 8', {
      b: grid('1 2 3 4;5 6 7 8;1 2 3 4;5 6 7 8'),
      steps: true,
    })
    expect(wide).to.include('c_{44} &= 5 \\cdot 4')
    expect(wide).to.include('\\allowdisplaybreaks')
  })

  it('writes powers, rank, transpose and LU', function () {
    expect(flat(latex('power', '1 1;1 0', { power: 10 }))).to.include(
      '^{10} = \\begin{pmatrix} 89 & 55 \\\\ 55 & 34 \\end{pmatrix}'
    )
    expect(flat(latex('power', '1 1;1 0', { power: 0 }))).to.include(
      '^{0} = \\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}'
    )
    expect(latex('rank', '1 2;2 4')).to.match(/= 1\n\\\]$/)
    expect(flat(latex('transpose', 'a \\dots c'))).to.include(
      '^{T} = \\begin{pmatrix} a \\\\ \\dots \\\\ c \\end{pmatrix}'
    )
    expect(latex('lu', '0 1;1 0', { steps: true })).to.include('PA &= LU')
    expect(findings('lu', '0 1;1 0')).to.deep.equal(['row_swaps'])
  })

  it('writes eigenvalues that are whole, surds or complex', function () {
    expect(flat(latex('eigenvalues', '2 1;1 2', { steps: true }))).to.include(
      '= \\lambda^{2} - 4\\lambda + 3 \\\\ &= (\\lambda - 1)(\\lambda - 3) \\\\ &\\lambda_{1} = 1, \\quad \\lambda_{2} = 3'
    )
    expect(latex('eigenvalues', '1 2;3 4')).to.include(
      '\\lambda_{1,2} = \\frac{5 \\pm \\sqrt{33}}{2}'
    )
    expect(latex('eigenvalues', '0 -1;1 0')).to.include('\\pm i')
    expect(latex('eigenvalues', '2 0 0;0 2 0;0 0 1/2')).to.include(
      '\\lambda_{2} = \\lambda_{3} = 2'
    )
    const cubic = run('eigenvalues', '0 0 2;1 0 0;0 1 0', { steps: true })
    expect(cubic.problem).to.be.null
    expect(findings('eigenvalues', '0 0 2;1 0 0;0 1 0')).to.include(
      'eigen_rest'
    )
  })

  it('writes the roots of quadratics in lowest terms', function () {
    const roots = (c: [number, number], b: [number, number]) =>
      quadraticRootsLatex(quadraticRoots([rational(...c), rational(...b), ONE]))
    expect(roots([-2, 1], [0, 1])).to.equal('\\pm \\sqrt{2}')
    expect(roots([-3, 4], [0, 1])).to.equal('\\pm \\frac{\\sqrt{3}}{2}')
    expect(roots([-1, 1], [-2, 1])).to.equal('1 \\pm \\sqrt{2}')
    expect(roots([-4, 1], [-2, 1])).to.equal('1 \\pm \\sqrt{5}')
    expect(roots([5, 1], [-2, 1])).to.equal('1 \\pm 2i')
    expect(roots([1, 1], [1, 1])).to.equal('\\frac{-1 \\pm \\sqrt{3}\\, i}{2}')
    expect(roots([5, 16], [1, 1])).to.equal('\\frac{-2 \\pm i}{4}')
  })
})

describe('matrix tools: what can not be done', function () {
  it('names the entry that is in the way', function () {
    expect(problem('insert', ' ; ')).to.deep.equal({ kind: 'empty' })
    expect(problem('insert', '1 {;2 3')).to.include({
      kind: 'entry',
      matrix: 'A',
      row: 0,
      column: 1,
      text: '{',
    })
    expect(problem('determinant', '1 2;x 4')).to.include({
      kind: 'number',
      row: 1,
      column: 0,
      text: 'x',
    })
    expect(problem('solve', '1 2;3 4', { side: ['1', 'y'] })).to.include({
      kind: 'number',
      matrix: 'b',
      row: 1,
    })
    expect(problem('product', '1 2', { b: grid('f(x);2') })).to.include({
      kind: 'ambiguous',
      matrix: 'B',
      row: 0,
      column: 0,
    })
    expect(problem('sum', '1 \\dots', { b: grid('1 2') })).to.include({
      kind: 'unsupported',
      column: 1,
      text: '\\dots',
    })
  })

  it('checks the sizes', function () {
    for (const operation of [
      'determinant',
      'inverse',
      'power',
      'eigenvalues',
    ] as const) {
      expect(problem(operation, '1 2 3;4 5 6')).to.deep.equal({
        kind: 'square',
      })
    }
    expect(problem('sum', '1 2', { b: grid('1;2') })).to.deep.equal({
      kind: 'sum',
    })
    expect(problem('product', '1 2', { b: grid('1 2') })).to.deep.equal({
      kind: 'product',
    })
  })

  it('takes empty cells for 0 and says that decimals are exact', function () {
    const result = calculate({
      operation: 'determinant',
      a: [
        ['0.5', ''],
        ['', '3'],
      ],
      b: [],
      side: [],
      brackets: 'square',
      power: 2,
      steps: false,
    })
    expect(result.problem).to.be.null
    if (result.problem) return
    expect(result.display.code).to.include('= \\frac{3}{2}')
    expect(result.findings).to.deep.equal(['decimals'])
  })
})

describe('matrix tools: layout', function () {
  it('estimates widths', function () {
    expect(mathWidth('10')).to.be.closeTo(1, 0.1)
    expect(mathWidth('\\frac{1}{10}')).to.be.lessThan(mathWidth('1 + 10'))
    expect(
      mathWidth('\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}')
    ).to.be.closeTo(3.6, 0.3)
  })

  it('takes smaller type for what is too wide, and says when that is not enough', function () {
    const wide = Array.from({ length: 8 }, () =>
      new Array(8).fill('12345')
    ) as string[][]
    const result = calculate({
      operation: 'transpose',
      a: wide,
      b: [],
      side: [],
      brackets: 'parentheses',
      power: 2,
      steps: false,
    })
    if (result.problem) throw new Error('problem')
    expect(result.display.code).to.match(
      /^\\begingroup\n\\par\\(small|footnotesize)\n\\setlength\{\\arraycolsep\}\{3pt\}\n/
    )
    expect(result.display.code).to.match(/\n\\endgroup$/)
    expect(result.display.math).not.to.include('begingroup')
    expect(result.display.tooWide).to.be.false
    const huge = run('insert', new Array(8).fill('1234567890123').join(' '))
    expect(!huge.problem && huge.display.tooWide).to.be.true
  })

  it('never leaves an empty line in the code', function () {
    for (const operation of ['inverse', 'eigenvalues', 'lu'] as const) {
      expect(latex(operation, EXAMPLE, { steps: true })).not.to.match(/\n\s*\n/)
    }
  })
})
