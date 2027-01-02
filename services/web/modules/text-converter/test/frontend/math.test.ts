import { expect } from 'chai'
import { cleanMath, MathContext } from '../../frontend/js/math'
import { Notes } from '../../frontend/js/notes'

function clean(tex: string, isBlock = false, macros: string[] = []) {
  const context: MathContext = {
    notes: new Notes(),
    packages: new Set(),
    hindi: null,
    hasAllLatin: false,
    before: '',
    macros: new Set(macros),
  }
  const result = cleanMath(tex, isBlock, context)
  return {
    tex: result?.tex ?? null,
    packages: [...context.packages],
    unknown: context.notes.list().flatMap(note => note.items),
  }
}
const inline = (tex: string) => clean(tex).tex
const block = (tex: string) => clean(tex, true).tex

describe('Formulas', function () {
  it('leaves good ones as they are', function () {
    for (const tex of [
      'E = mc^2',
      '\\frac{a}{b}',
      'x_i^2 + \\alpha y',
      '\\sum_{i=1}^{n} x_i',
      "f'(x)",
      '\\left(\\frac{a}{b}\\right)'.replace('\\right', ' \\right'),
      '\\{1, 2\\}',
      '\\hat{H}\\psi',
      'x^{\\prime}',
    ]) {
      expect(inline(tex)).to.equal(`$${tex}$`)
    }
  })

  it('mends what would stop LaTeX', function () {
    expect(inline('a^2^3')).to.equal('$a^2{}^3$')
    expect(inline("x^2'")).to.equal("$x^2{}'$")
    expect(inline("x'_i^2")).to.equal("$x'_i{}^2$")
    expect(inline("x'^2_i")).to.equal("$x'^2_i$")
    expect(inline('x²_1²')).to.equal('$x^{2}_1{}^{2}$')
    expect(inline('x_\\lim')).to.equal('$x_{\\lim}$')
    expect(inline('\\begin{aligned} [a] \\\\ b \\end{aligned}')).to.contain(
      '{[}a]'
    )
    expect(inline('\\frac12')).to.equal('$\\frac{1}{2}$')
    expect(inline('x_\\text{a_b}')).to.equal('$x_{\\text{a\\_b}}$')
    expect(inline('50%')).to.equal('$50\\%$')
    expect(inline('\\mathbb R^n')).to.equal('$\\mathbb{R}^n$')
    expect(inline('a \\\\ b')).to.equal(
      '$\\begin{aligned} a \\\\ b \\end{aligned}$'
    )
    expect(inline('x \\tag{1}')).to.equal('$x$')
  })

  it('refuses what it cannot mend', function () {
    for (const tex of [
      '\\frac{a}',
      '\\frac{a}{b',
      'x^',
      '}',
      '\\left( x',
      'x \\right)',
      '\\begin{foo} x \\end{foo}',
      '\\begin{cases} x',
      '\\input{x}',
      '\\def\\x{1}',
      '\\sqrt',
      '{a & b}',
      '',
      '\\',
      '$x$',
    ]) {
      expect(inline(tex), tex).to.equal(null)
    }
  })

  it('writes formulas on lines of their own', function () {
    expect(block('x = 1')).to.equal('\\[\n  x = 1\n\\]')
    expect(block('x = 1 \\tag{2}')).to.equal('\\[\n  x = 1 \\tag{2}\n\\]')
    expect(block('a &= b \\\\\n\nc &= d')).to.equal(
      '\\begin{align*}\n  a &= b \\\\\n  c &= d\n\\end{align*}'
    )
    expect(block('\\begin{equation} x \\label{eq:a} \\end{equation}')).to.equal(
      '\\begin{equation}\n  x \\label{eq:a}\n\\end{equation}'
    )
    expect(
      block('\\begin{align} a &= b \\notag \\\\ c &= d \\\\ \\end{align}')
    ).to.equal('\\begin{align}\n  a &= b \\notag \\\\\n  c &= d\n\\end{align}')
    expect(block('\\begin{eqnarray*} a &=& b \\end{eqnarray*}')).to.equal(
      '\\begin{align*}\n  a &= b\n\\end{align*}'
    )
  })

  it('keeps matrices and cases, also large ones', function () {
    expect(inline('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}')).to.equal(
      '$\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}$'
    )
    expect(
      inline(
        `\\begin{bmatrix} ${Array(12).fill('1').join(' & ')} \\end{bmatrix}`
      )
    ).to.contain('\\left[\\begin{array}{cccccccccccc}')
    expect(inline('\\begin{array}{c} a & b \\end{array}')).to.contain(
      '{array}{cc}'
    )
    expect(inline('\\begin{cases} a & b & c \\end{cases}')).to.contain(
      '{array}{lll}'
    )
  })

  it('writes signs as commands', function () {
    expect(inline('∑ x² ≤ ∞, α ∈ ℝ, 𝑥')).to.equal(
      '$\\sum x^{2} \\leq \\infty, \\alpha \\in \\mathbb{R}, x$'
    )
    expect(inline('गति = 3')).to.equal('$\\text{गति} = 3$')
  })

  it('knows the packages', function () {
    expect(clean('\\text{a}').packages).to.deep.equal(['amsmath'])
    expect(clean('\\mathbb{R}').packages).to.deep.equal(['amssymb'])
    expect(clean('\\bm{x}').packages).to.deep.equal(['bm'])
    expect(clean('\\ce{H2O}').packages).to.deep.equal(['mhchem'])
    expect(clean('x^2').packages).to.deep.equal([])
  })

  it('keeps mhchem notation and refuses arbitrary commands in its arguments', function () {
    const hydrate = '\\ce{CuSO4 \\cdot 5H2O}'
    expect(inline(hydrate)).to.equal(`$${hydrate}$`)
    const catalyst = '\\ce{N2 + 3H2 <=>[Fe][450\\,^{\\circ}C] 2NH3}'
    expect(inline(catalyst)).to.equal(`$${catalyst}$`)
    expect(inline('\\ce{H2O \\samplevalue}')).to.equal(null)
    expect(inline('\\pu{5 \\samplevalue}')).to.equal(null)
  })

  it('prints the name of a command that nobody defined', function () {
    expect(clean('\\softmax(x)')).to.deep.equal({
      tex: '$\\operatorname{softmax}(x)$',
      packages: ['amsmath'],
      unknown: ['\\softmax'],
    })
    expect(clean('\\softmax(x)', false, ['softmax']).tex).to.equal(
      '$\\softmax(x)$'
    )
    expect(inline('\\R')).to.equal('$\\mathbb{R}$')
  })
})
