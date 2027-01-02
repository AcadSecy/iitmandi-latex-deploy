import { expect } from 'chai'
import { readProse } from '../../frontend/js/prose'
import { findSymbols, symbolsIn } from '../../frontend/js/symbols'
import { isUnitText, plainUnit, unitLatex } from '../../frontend/js/units'
import { readWholeDocument } from '../../../todo-list/frontend/js/whole-document'

const read = async (body: string, preamble = '') => {
  const source = `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`
  const document = (await readWholeDocument(
    new Map([['main.tex', source]]),
    'main.tex'
  ))!
  const { prose, formulas } = readProse(document.plain, document.bodyStart)
  return findSymbols(document, prose, formulas)
}
const meanings = async (body: string, preamble = '') =>
  Object.fromEntries(
    (await read(body, preamble)).map(({ tex, meaning, unit }) => [
      tex,
      unit ? `${meaning} [${unit}]` : meaning,
    ])
  )

describe('the symbols of a formula', function () {
  const cases: [string, string[]][] = [
    ['E = mc^2', ['E', 'm', 'c']],
    ['F = m \\frac{d^2 x}{d t^2}', ['F', 'm', 'x', 't']],
    ['Q = \\int_0^{T} \\dot{m} c_p \\, dT', ['Q', 'T', '\\dot{m}', 'c_p', 'T']],
    [
      '\\vec{F} = q\\left(\\mathbf{E} + \\vec v \\times \\vec{B}\\right)',
      ['\\vec{F}', 'q', '\\mathbf{E}', '\\vec{v}', '\\vec{B}'],
    ],
    [
      '\\bar{x} = \\frac{1}{N} \\sum_{i=1}^{N} x_i',
      ['\\bar{x}', 'N', 'N', 'x_i'],
    ],
    ['T_{\\text{max}} = T_{0} e^{-k t}', ['T_{\\text{max}}', 'T_0', 'k', 't']],
    [
      '\\sigma_{xy} = \\mu \\frac{\\partial u}{\\partial y}',
      ['\\sigma_{xy}', '\\mu', 'u', 'y'],
    ],
    [
      '\\Delta T = \\alpha \\sin(\\omega t) + \\pi r^2',
      ['\\Delta T', '\\alpha', '\\omega', 't', 'r'],
    ],
    [
      '\\mathrm{Re} = \\frac{\\rho v L}{\\mu}',
      ['\\mathrm{Re}', '\\rho', 'v', 'L', '\\mu'],
    ],
    ['A = B^{\\mathsf{T}} C^T \\in \\mathbb{R}^{n}', ['A', 'B', 'C', 'n']],
    ['\\text{Power} = VI \\quad \\text{for all } t > 0', ['V', 'I', 't']],
    ['Accuracy = \\log_{10} x', ['x']],
    ["\\begin{array}{cc} a & b \\\\ c' & d \\end{array}", ['a', 'b', 'c', 'd']],
    ['y = ax + b \\label{eq:line} \\tag{A}', ['y', 'a', 'x', 'b']],
    ['', []],
    ['\\frac{', []],
    ['x_', ['x']],
  ]
  for (const [tex, symbols] of cases) {
    it(tex || 'nothing', function () {
      expect(symbolsIn(tex)).to.deep.equal(symbols)
    })
  }
})

describe('what the text says about symbols', function () {
  it('reads "where v is the speed"', async function () {
    expect(
      await meanings(
        `\\[ E = \\tfrac12 m v^2 + mgh + \\eta I \\]
where $m$ is the mass in kg, $v$ is the speed of the car (in m/s), and $h$ denotes the height above the road [m].
Here $g = 9.81$ is the acceleration due to gravity, measured in $\\mathrm{m\\,s^{-2}}$. The value $E$ is large.
The dynamic viscosity $\\eta$ grows.`
      )
    ).to.deep.equal({
      E: '',
      g: 'acceleration due to gravity [m s^-2]',
      h: 'height above the road [m]',
      I: '',
      m: 'mass [kg]',
      v: 'speed of the car [m/s]',
      '\\eta': 'dynamic viscosity',
    })
  })

  it('gives one meaning to symbols that are named together', async function () {
    expect(
      await meanings(
        '\\begin{equation} c = a + b \\end{equation} where $a$ and $b$ are the lengths of the sides, and $c$ is constant.'
      )
    ).to.deep.equal({
      a: 'lengths of the sides',
      b: 'lengths of the sides',
      c: '',
    })
  })

  it('does not take a place for a unit', async function () {
    expect(
      await meanings(
        '$$ c = f \\lambda $$ with $c$ the speed of light in vacuum.'
      )
    ).to.deep.equal({ c: 'speed of light in vacuum', f: '', '\\lambda': '' })
  })

  it('reads Hindi sentences and units of siunitx', async function () {
    expect(
      await meanings(
        '\\[ v = at \\] जहाँ $v$ अंतिम चाल है और $a$ त्वरण है। The time $t$ (in \\si{\\second}).'
      )
    ).to.deep.equal({
      a: 'त्वरण',
      t: 'time [\\si{\\second}]',
      v: 'अंतिम चाल',
    })
  })

  it('writes out the commands of the project', async function () {
    expect(
      await meanings(
        '\\begin{align} \\vv &= \\pd{u} + \\rhoa \\end{align} where $\\vv$ is the velocity and $\\rhoa$ is the density of air.',
        '\\newcommand{\\vv}{\\mathbf{v}}\\newcommand{\\pd}[1]{\\frac{\\partial #1}{\\partial x}}\\newcommand{\\rhoa}{\\rho_{a}}'
      )
    ).to.deep.equal({
      '\\mathbf{v}': 'velocity',
      '\\rho_a': 'density of air',
      u: '',
      x: '',
    })
  })

  it('takes the meanings of a list that is there', async function () {
    const [symbol] = await read(
      '\\section*{List of symbols}\\begin{tabular}{lll}$v$ & Speed & m/s \\\\\\end{tabular}\\section{A}\\[ v = 1 \\]'
    )
    expect(symbol).to.include({
      tex: 'v',
      meaning: 'Speed',
      unit: 'm/s',
      isListed: true,
      count: 1,
    })
    expect(symbol.first.line).to.equal(4)
  })

  it('leaves formulas in the text alone', async function () {
    expect(await read('Text $a+b$ and \\(c\\).')).to.deep.equal([])
  })
})

describe('units', function () {
  const escape = (text: string) => `<${text}>`
  it('are told from words', function () {
    for (const unit of [
      'm/s',
      'kg m^-3',
      'W/m²K',
      '°C',
      'kN',
      'µm',
      '%',
      'J/(kg K)',
      '1/s',
      'dB',
    ]) {
      expect(isUnitText(unit), unit).to.equal(true)
    }
    for (const unit of ['vacuum', 'air', 'the', '', 'metres of road', '5']) {
      expect(isUnitText(unit), unit).to.equal(false)
    }
  })
  it('become LaTeX', function () {
    const cases = [
      ['m/s', 'm/s'],
      ['m/s2', '$\\mathrm{m/s^{2}}$'],
      ['m s^-1', '$\\mathrm{m\\,s^{-1}}$'],
      ['kg·m⁻³', '$\\mathrm{kg\\,m^{-3}}$'],
      ['°C', '$\\mathrm{{}^{\\circ}C}$'],
      ['kΩ', '$\\mathrm{k}\\Omega$'],
      ['Ω m', '$\\Omega\\mathrm{\\,m}$'],
      ['µm', '$\\mu\\mathrm{m}$'],
      ['%', '$\\mathrm{\\%}$'],
      ['none', '<none>'],
      ['$\\mathrm{m}$', '$\\mathrm{m}$'],
      ['\\si{\\metre}', '\\si{\\metre}'],
    ]
    for (const [typed, latex] of cases) {
      expect(unitLatex(typed, escape), typed).to.equal(latex)
    }
  })
  it('are read from LaTeX', function () {
    expect(plainUnit('\\mathrm{m\\,s^{-1}}')).to.equal('m s^-1')
    expect(plainUnit('x + y')).to.equal(null)
  })
})
