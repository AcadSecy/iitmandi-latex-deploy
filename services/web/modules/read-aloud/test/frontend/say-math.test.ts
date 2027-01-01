import { expect } from 'chai'
import { sayMath } from '../../frontend/js/say-math'

describe('read aloud: formulas', function () {
  const SIMPLE: [string, string][] = [
    ['x', 'x'],
    ['3.14', '3.14'],
    ['x^2', 'x squared'],
    ['x^{3}', 'x cubed'],
    ['x^n', 'x to the power n'],
    ['x^{2n}', 'x to the power 2 n'],
    ['10^{-3}', '10 to the power minus 3'],
    ['E=mc^2', 'E equals m c squared'],
    ['x^{n+1}', 'x to the power bracket n plus 1 bracket closed'],
    ['x^n+1', 'x to the power n plus 1'],
    ['x_{n+1}', 'x sub bracket n plus 1 bracket closed'],
    ['x_n+1', 'x sub n plus 1'],
    ['\\sqrt{x+1}', 'square root of bracket x plus 1 bracket closed'],
    ['\\sqrt{x}+1', 'square root of x plus 1'],
    ['x_1', 'x sub 1'],
    ['a_{ij}', 'a sub i j'],
    ['T_{max}', 'T sub max'],
    ['T_{\\text{room}}', 'T sub room'],
    ['x_1^2', 'x sub 1 squared'],
    ["f'(x)", 'f prime of x'],
    ['f(x) = \\sin(x)', 'f of x equals sine of x'],
    ['O(n^2)', 'O of n squared'],
    ['(x, y)', 'x, y'],
    ['\\frac{1}{2}', '1 over 2'],
    ['\\frac12', '1 over 2'],
    ['\\frac{a+b}{2}', 'a plus b all over 2'],
    ['\\sqrt{2}', 'square root of 2'],
    ['\\sqrt[3]{x}', 'cube root of x'],
    ['\\alpha + \\varepsilon', 'alpha plus epsilon'],
    ['a \\leq b', 'a is at most b'],
    ['a<b', 'a is less than b'],
    ['n \\to \\infty', 'n to infinity'],
    ['x \\in \\mathbb{R}', 'x in R'],
    ['90^\\circ', '90 degrees'],
    ['5\\,\\mathrm{kg}', '5 kg'],
    ['\\pm 5\\%', 'plus or minus 5 percent'],
    ['\\hat{x}', 'x hat'],
    ['\\vec{F} = m\\vec{a}', 'vector F equals m vector a'],
    ['^{th}', 'th'],
    ['1,000', '1,000'],
    ['\\left( x \\right)', 'x'],
    ['', ''],
  ]
  for (const [tex, words] of SIMPLE) {
    it(`reads $${tex}$`, function () {
      expect(sayMath(tex)).to.equal(words)
    })
  }

  const LONG = [
    '\\int_0^1 f(x)\\,dx',
    '\\sum_{i=1}^n i',
    '2(a+b)',
    'a-(b+c)',
    '(a+b)c',
    '(a+b)^2',
    '\\frac{1}{1+x}',
    'P(A|B)',
    '\\begin{pmatrix}1\\end{pmatrix}',
    'a \\\\ b',
    '\\constructor',
    '\\unknown{x}',
    'x^',
    '\\frac{1}',
    '{x',
    'a+b+c+d+e+f+g+h+i+j',
  ]
  for (const tex of LONG) {
    it(`leaves $${tex}$ to the word "formula"`, function () {
      expect(sayMath(tex)).to.equal(null)
    })
  }
})
