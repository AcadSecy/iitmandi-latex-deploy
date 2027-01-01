import { expect } from 'chai'
import { applyEdits } from '../../../table-fit/frontend/js/latex-tokens'
import { UnreadableFormula } from '../../frontend/js/math-tokens'
import { meaningOf } from '../../frontend/js/meaning'
import { findSlips } from '../../frontend/js/slips'

const r = String.raw
const corrected = (body: string) =>
  applyEdits(
    body,
    findSlips(body).flatMap(({ edits }) => edits)
  )

describe('findSlips', function () {
  const CASES: [string, string, string][] = [
    ['functions', 'sin(x)+cos^2 x', r`\sin(x)+\cos^2 x`],
    [
      'a function with its letter',
      'sinx + lnx + logn',
      r`\sin x + \ln x + \log n`,
    ],
    ['limits', 'lim_{x->0} x', r`\lim_{x \to 0} x`],
    ['a maximum in an index', 'v_{max}', r`v_{\max}`],
    ['stars between numbers', '2*3', r`2 \times 3`],
    ['stars between letters', 'm*c^2', r`m \cdot c^2`],
    ['comparisons', 'x<=5, y >= -3, a!=b', r`x \leq 5, y \geq -3, a \neq b`],
    ['comparisons with a minus', 'x>=-1', r`x \geq -1`],
    [
      'arrows',
      'a->b, p=>q, r<=>s',
      r`a \to b, p \Rightarrow q, r \Leftrightarrow s`,
    ],
    ['dots', '1,2,...,n', r`1,2,\dots,n`],
    [
      'words',
      'speed = distance/time',
      r`\text{speed} = \text{distance}/\text{time}`,
    ],
    ['words in an index', 'E_{kinetic energy}', r`E_{\text{kinetic energy}}`],
    ['words between formulas', 'y = 0 if x > 0', r`y = 0 \text{ if } x > 0`],
    [
      'words in a cell',
      r`\begin{cases} 1 & if x>0 \\ 0 & otherwise \end{cases}`,
      r`\begin{cases} 1 & \text{if } x>0 \\ 0 & \text{otherwise} \end{cases}`,
    ],
    ['norms', '||x|| + ||y||_2', r`\|x\| + \|y\|_2`],
    ['a product of numbers', '3 x 4 + 2x3', r`3 \times 4 + 2 \times 3`],
    ['dx', r`\int_0^1 f(x)dx`, r`\int_0^1 f(x)\, dx`],
    ['dx after a letter', r`\int xdx`, r`\int x\, dx`],
    ['dx after the limits', r`\int_a^bxdx`, r`\int_a^bx\, dx`],
    ['dx dy', r`\iint f dxdy`, r`\iint f\, dx\, dy`],
    [
      'd and a Greek letter',
      r`\int \sin\theta d\theta`,
      r`\int \sin\theta\, d\theta`,
    ],
    ['an upright d', r`\int f \mathrm{d}x`, r`\int f\, \mathrm{d}x`],
    ['a blank line', 'a\n\n b', 'a\n b'],
  ]
  for (const [name, before, after] of CASES) {
    it(`corrects ${name}`, function () {
      expect(corrected(before)).to.equal(after)
      // a second look finds nothing more
      expect(findSlips(after)).to.deep.equal([])
      expect(meaningOf(after, true)).to.equal(meaningOf(before, true))
    })
  }

  it('leaves alone what is right', function () {
    for (const body of [
      r`\sin x + \cos^2 x = \operatorname{sinc} x`,
      'sech(x) + sinc(x) + arcsinh(x) + arccosh(x) + arctanh(x)',
      'E = mc^2',
      'PV = nRT',
      'A^* B^{*} x*',
      'x<-1',
      'a || b',
      r`\int_0^1 dx`,
      r`\int \frac{dx}{x}`,
      r`\int x\,dx + \int y \; dy`,
      r`\frac{dy}{dx}`,
      'x_1x_2 + 2x + 3x^2',
      'x_1x2',
      '|x| + |y|',
      r`\text{if } x`,
      r`\mathrm{sin} x`,
      'abc + xyz',
      't = 5 min',
      'S = a_1 + \\dots + a_n',
      'गति = 5',
      '% sin x <= 2*3',
      r`\label{eq:sin} x`,
      r`\color{red} x`,
    ]) {
      expect(findSlips(body), body).to.deep.equal([])
    }
  })

  it('leaves it to the student where both may be meant', function () {
    for (const body of ['f*g', 'x(t)*h(t)', 'n!=6']) {
      expect(
        findSlips(body).map(({ sure }) => sure),
        body
      ).to.deep.equal([false])
    }
  })

  it('does not take two bars, a factorial or a name for something else', function () {
    for (const body of ['|a||b||c|', 'D(p||q) + D(q||p)', 'T_{sink}', '0x1F']) {
      expect(findSlips(body), body).to.deep.equal([])
    }
    for (const body of ['p!=p(p-1)!', r`\alpha!=\alpha_1!`, 'f*f', 'f_1*f_2']) {
      expect(
        findSlips(body).map(({ sure }) => sure),
        body
      ).to.deep.equal([false])
    }
    expect(corrected('| ||a|| - ||b|| |')).to.equal(r`| \|a\| - \|b\| |`)
  })

  it('does not read a formula that is not whole', function () {
    for (const [body, reason] of [
      ['a + {b', 'braces'],
      ['a + b}', 'braces'],
      [r`\left( a`, 'left_right'],
      [r`a \right)`, 'left_right'],
      [r`\begin{cases} a`, 'environment'],
      [r`\begin{cases} a \end{array}`, 'environment'],
      ['a $ b', 'dollar'],
      [r`\verb|x|`, 'verbatim'],
    ]) {
      expect(() => findSlips(body), body)
        .to.throw(UnreadableFormula)
        .with.property('reason', reason)
    }
  })
})
