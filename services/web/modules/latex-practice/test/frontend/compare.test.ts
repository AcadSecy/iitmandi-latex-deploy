import { expect } from 'chai'
import { compareDrawings, Drawing, drawingOf } from '../../frontend/js/compare'
import { startMathJax } from './helpers/mathjax'

const SAME: [string, string][] = [
  ['x^2', 'x^{2}'],
  ['x^2', '{x}^2'],
  ['x_1^2', 'x^2_1'],
  ['x_1^2', 'x_{1}^{2}'],
  ['\\frac{a}{b}', '{a \\over b}'],
  ['\\frac{a}{b}', '\\dfrac{a}{b}'],
  ['\\frac{a}{b}', '\\frac ab'],
  ['\\frac{a}{b}', '\\frac{ a } { b }'],
  ['\\frac{1}{2}', '\\frac12'],
  ['a \\le b', 'a \\leq b'],
  ['a \\ge b', 'a\\geq b'],
  ['a \\ne b', 'a \\neq b'],
  ['a \\ne b', 'a \\not= b'],
  ['a \\to b', 'a \\rightarrow b'],
  ['f(x)', 'f\\left(x\\right)'],
  ['\\left(\\frac{a}{b}\\right)', '\\Bigl(\\frac{a}{b}\\Bigr)'],
  ['\\left(\\frac{a}{b}\\right)^n', '{\\left( {\\frac{a}{b}} \\right)}^{n}'],
  ['\\int_0^1 x^2 \\, dx', '\\int_{0}^{1} x^{2} dx'],
  ['\\int_0^1 x^2 \\, dx', '\\int^1_0x^2\\;dx'],
  ['\\int_1^x \\frac{1}{t} \\, dt', '\\int_1^x \\frac{1}{t} dt'],
  ['\\int u \\, dv = uv - \\int v \\, du', '\\int u dv = uv-\\int v du'],
  ['\\sum_{k=1}^{n} k', '\\sum\\limits_{k=1}^n k'],
  ['\\sum_{k=1}^{n} k', '\\sum^n_{k = 1}{k}'],
  ['\\binom{n}{k}', '{n \\choose k}'],
  ['\\binom{n}{k}', '\\dbinom{n}{k}'],
  ["f'(x)", 'f^{\\prime}(x)'],
  ["y''", 'y^{\\prime\\prime}'],
  ['|x|', '\\vert x \\vert'],
  ['|x|', '\\lvert x \\rvert'],
  ['|x|', '\\left|x\\right|'],
  ['\\|x\\|', '\\lVert x \\rVert'],
  ['\\|x\\|', '\\Vert x \\Vert'],
  ['P(A \\mid B)', 'P(A | B)'],
  ['\\{1, 2\\}', '\\lbrace 1, 2 \\rbrace'],
  ['p \\land q', 'p \\wedge q'],
  ['p \\lor q', 'p \\vee q'],
  ['\\neg p', '\\lnot p'],
  ['f * g', 'f \\ast g'],
  ['\\sin x', '\\operatorname{sin} x'],
  ['\\sin x', '\\mathrm{sin} \\, x'],
  ['\\operatorname{rank} A', '\\text{rank } A'],
  ['\\sqrt{x}', '\\sqrt x'],
  ['\\sqrt[3]{x}', '\\sqrt[{3}]{x}'],
  ['\\hat{H}', '\\hat H'],
  ['\\mathbf{x}', '\\mathbf x'],
  ['\\mathbb{R}', '\\mathbb R'],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\left(\\begin{matrix} a & b \\\\ c & d \\end{matrix}\\right)',
  ],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\left( \\begin{array}{cc} a & b \\\\ c & d \\end{array} \\right)',
  ],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\pmatrix{a & b \\cr c & d}',
  ],
  [
    '\\begin{vmatrix} a & b \\\\ c & d \\end{vmatrix}',
    '\\left|\\begin{matrix} a & b \\\\ c & d \\\\ \\end{matrix}\\right|',
  ],
  [
    '\\begin{aligned} x + y &= 5 \\\\ x - y &= 1 \\end{aligned}',
    '\\begin{align*} x+y &= 5 \\\\ x-y &= 1 \\end{align*}',
  ],
  [
    '\\begin{aligned} x + y &= 5 \\\\ x - y &= 1 \\end{aligned}',
    '\\begin{split} x+y &= 5 \\\\ x-y &= 1 \\end{split}',
  ],
  [
    '\\begin{cases} 1 & t \\ge 0 \\\\ 0 & t < 0 \\end{cases}',
    '\\begin{cases}1&t\\geq 0\\\\0&t<0\\end{cases}',
  ],
  ['\\vec{F} = m\\vec{a}', '\\vec F=m \\vec a'],
  ['1 + 1', '1+1 % a sum'],
  ['\\ce{H2O}', '\\ce{H_2O}'],
  ['\\ce{SO4^2-}', '\\ce{SO4^{2-}}'],
  ['a \\equiv 1 \\pmod{p}', 'a \\equiv 1 \\pmod p'],
]

const DIFFERENT: [string, string][] = [
  ['x^2', 'x2'],
  ['x^2', 'x_2'],
  ['x^{10}', 'x^10'],
  ['x_1^2', '{x_1}^2 x'],
  ['a_n^{-1}', '{a_n}^{-1}'],
  ['a^{b^c}', '{a^b}^c'],
  ['\\frac{a}{b}', '\\frac{b}{a}'],
  ['\\frac{a}{b}', 'a/b'],
  ['\\frac{a}{b}', '\\tfrac{a}{b}'],
  ['\\frac{a}{b} + c', '\\frac{a}{b + c}'],
  ['\\sqrt{a} b', '\\sqrt{ab}'],
  ['\\sqrt[3]{x}', '3\\sqrt{x}'],
  ['a \\le b', 'a < b'],
  ['a \\le b', 'a \\leqslant b'],
  ['a \\le b', 'a <= b'],
  ['\\left(\\frac{a}{b}\\right)', '(\\frac{a}{b})'],
  ['\\left(\\frac{a}{b}\\right)', '\\left[\\frac{a}{b}\\right]'],
  ['\\sin x', 'sin x'],
  ['\\ln x', 'lnx'],
  ['\\pi', '\\Pi'],
  ['\\varepsilon', '\\epsilon'],
  ['\\varphi', '\\phi'],
  ['\\hbar', 'h'],
  ['\\nu', 'v'],
  ['\\rho', 'p'],
  ['\\omega', 'w'],
  ['\\mu', 'u'],
  ['\\sum_{k=1}^{n} k', '\\Sigma_{k=1}^{n} k'],
  ['\\sum_{k=1}^{n} k', '\\sum\\nolimits_{k=1}^{n} k'],
  ['\\sum_{k=1}^{n} k', '\\textstyle\\sum_{k=1}^{n} k'],
  ['\\prod_{k=1}^{n} k', '\\sum_{k=1}^{n} k'],
  ['\\int_0^1 x \\, dx', '\\int_1^0 x \\, dx'],
  ['\\iint_D f', '\\int_D f'],
  ['\\oint_C f', '\\int_C f'],
  ['\\mathbf{x}', 'x'],
  ['\\mathbf{x}', '\\boldsymbol{x}'],
  ['\\mathbb{R}', 'R'],
  ['\\mathcal{N}', 'N'],
  ['\\vec{F}', 'F'],
  ['\\vec{F}', '\\hat{F}'],
  ['\\bar{x}', '\\overline{x + 1}'],
  ['\\ddot{x}', '\\dot{x}'],
  ['\\langle x, y \\rangle', '<x, y>'],
  ['A \\cup B', 'A \\cap B'],
  ['A \\cup B', 'A U B'],
  ['A \\subset B', 'A \\subseteq B'],
  ['p \\Rightarrow q', 'p \\rightarrow q'],
  ['x \\in A', 'x \\notin A'],
  ['a \\approx b', 'a \\sim b'],
  ['a \\equiv b', 'a = b'],
  ['\\pm b', '\\mp b'],
  ['a - b', 'a + b'],
  ['A = \\{1, 2, 3\\}', 'A = {1, 2, 3}'],
  ['(uv)^n', 'uv^n'],
  ['a b', 'a \\quad b'],
  ['E^\\circ', 'E^o'],
  ['E^\\circ', 'E^0'],
  ["f'(x)", 'f^1(x)'],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}',
  ],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\begin{pmatrix} a & c \\\\ b & d \\end{pmatrix}',
  ],
  [
    '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
    '\\begin{pmatrix} a b \\\\ c d \\end{pmatrix}',
  ],
  [
    '\\begin{pmatrix} 1 & -x \\\\ 1 & 1 \\end{pmatrix}',
    '\\left(\\begin{array}{cr} 1 & -x \\\\ 1 & 1 \\end{array}\\right)',
  ],
  [
    '\\begin{aligned} x + y &= 15 \\\\ x &= 1 \\end{aligned}',
    '\\begin{aligned} x + y = 15 \\\\ x = 1 \\end{aligned}',
  ],
  [
    '\\begin{aligned} x + y &= 5 \\\\ x &= 1 \\end{aligned}',
    '\\begin{gathered} x + y = 5 \\\\ x = 1 \\end{gathered}',
  ],
  [
    '\\begin{aligned} x + y &= 5 \\\\ x &= 1 \\end{aligned}',
    '\\begin{aligned} x + y =& \\, 5 \\\\ x =& \\, 1 \\end{aligned}',
  ],
  ['\\text{if } n \\text{ is even}', 'if n is even'],
  ['\\binom{n}{k}', '\\frac{n}{k}'],
  ['\\binom{n}{k}', '(\\frac{n}{k})'],
  ['\\ce{H2O}', 'H2O'],
  ['\\ce{A -> B}', '\\ce{A <=> B}'],
  ['p \\Rightarrow q', 'p \\implies q'],
  ['x', ''],
]

describe('latex-practice comparing', function () {
  this.timeout(30000)
  let running: ReturnType<typeof startMathJax>
  const draw = async (tex: string): Promise<Drawing> =>
    drawingOf(await running.MathJax.tex2svgPromise(tex))

  before(function () {
    running = startMathJax()
  })
  after(function () {
    return running.stop()
  })

  for (const [a, b] of SAME) {
    it(`sees ${b} as the same as ${a}`, async function () {
      const [first, second] = [await draw(a), await draw(b)]
      expect(first.length).to.be.greaterThan(0)
      expect(compareDrawings(first, second).match).to.equal('same')
      expect(compareDrawings(second, first).match).to.equal('same')
    })
  }

  for (const [a, b] of DIFFERENT) {
    it(`sees ${b || 'nothing'} as different from ${a}`, async function () {
      const [first, second] = [await draw(a), await draw(b)]
      expect(compareDrawings(first, second).match).not.to.equal('same')
      expect(compareDrawings(second, first).match).not.to.equal('same')
    })
  }

  it('says how many symbols are there already', async function () {
    const goal = await draw('E = mc^2')
    expect(compareDrawings(goal, await draw('E = m'))).to.deep.equal({
      match: 'different',
      found: 3,
      total: 5,
    })
    expect(compareDrawings(goal, await draw('E = mc2')).match).to.equal(
      'symbols'
    )
    expect(compareDrawings(goal, await draw('')).found).to.equal(0)
  })

  it('does not count a space as a symbol', async function () {
    expect(await draw('a\\ b\\text{ }')).to.have.length(2)
  })
})
