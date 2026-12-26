import { describe, expect, it } from 'vitest'
import {
  checkFormula,
  escapeCharacters,
  newFindings,
} from '../../../app/src/DraftText.mjs'

function escape(text) {
  const found = newFindings()
  return { tex: escapeCharacters(text, found), ...found }
}

describe('escapeCharacters', function () {
  it("escapes each of LaTeX's special characters", function () {
    expect(escape('\\ { } # $ % & _ ~ ^').tex).to.equal(
      '\\textbackslash{} \\{ \\} \\# \\$ \\% \\& \\_ \\textasciitilde{} \\textasciicircum{}'
    )
  })

  it('turns commands in the text into text, never into commands', function () {
    expect(
      escape('\\input{/etc/passwd} \\write18{rm -rf ~} $x^2$').tex
    ).to.equal(
      '\\textbackslash{}input\\{/etc/passwd\\} \\textbackslash{}write18\\{rm -rf \\textasciitilde{}\\} \\$x\\textasciicircum{}2\\$'
    )
    expect(escape('^^5cinput').tex).to.equal(
      '\\textasciicircum{}\\textasciicircum{}5cinput'
    )
  })

  it('keeps accented Latin letters and common punctuation', function () {
    const text = 'Café, naïve Größe, Łódź, “quoted” – em—dash… 20 €'
    expect(escape(text)).to.deep.equal({
      tex: text,
      unreadable: 0,
      unsupported: new Set(),
      scripts: new Set(),
    })
  })

  it('writes maths symbols and Greek letters as maths commands', function () {
    expect(escape('α ≤ β → ∞').tex).to.equal(
      '\\ensuremath{\\alpha} \\ensuremath{\\le} \\ensuremath{\\beta} \\ensuremath{\\to} \\ensuremath{\\infty}'
    )
    expect(escape('Α Β Ο').tex).to.equal('A B O')
    expect(escape('5 \u2212 3').tex).to.equal('5 \\ensuremath{-} 3')
  })

  it('reads ligatures, maths letters, full-width forms and super- and subscripts', function () {
    expect(escape('\ufb01ne').tex).to.equal('fine')
    expect(escape('\u{1d465} \uff21').tex).to.equal('x A')
    expect(escape('x\u00b2 + y\u2074 + a\u2081').tex).to.equal(
      'x\u00b2 + y\\textsuperscript{4} + a\\textsubscript{1}'
    )
  })

  it('drops invisible characters and keeps spacing characters as LaTeX spacing', function () {
    expect(escape('a\u200bb\ufeffc').tex).to.equal('abc')
    expect(escape('10\u00a0km, 5\u2009mm, co\u00adop').tex).to.equal(
      '10~km, 5\\,mm, co\\-op'
    )
  })

  it('keeps Hindi and says that it needs another engine', function () {
    const { tex, scripts, unsupported } = escape('यह हिंदी है। क्\u200dष')
    expect(tex).to.equal('यह हिंदी है। क्\u200dष')
    expect([...scripts]).to.deep.equal(['Devanagari'])
    expect(unsupported.size).to.equal(0)
    expect([...escape('Привет தமிழ்').scripts]).to.deep.equal([
      'Cyrillic',
      'Tamil',
    ])
  })

  it('boxes characters it cannot read or typeset and counts them', function () {
    const result = escape('a\ufffdb\ue000c \u2135 \u4e2d \u2135')
    expect(result.tex).to.equal(
      'a\\unreadable{?}b\\unreadable{?}c \\unreadable{U+2135} \\unreadable{U+4E2D} \\unreadable{U+2135}'
    )
    expect(result.unreadable).to.equal(2)
    expect([...result.unsupported]).to.deep.equal(['\u2135', '\u4e2d'])
    expect(escape('bell\u0007').tex).to.equal('bell\\unreadable{?}')
  })
})

describe('checkFormula', function () {
  it.each([
    'E = mc^2',
    'x^{2} + \\frac{a}{b}',
    '\\int_0^1 \\infty \\, dx',
    '\\{ a \\}',
    '\\left(\\frac{1}{2}\\right)',
    'a \\% b',
    'a \\& b',
    'a \\\\\\% b',
    '\\begin{pmatrix}a&b\\\\ c&d\\end{pmatrix}',
    '\\begin{cases}1&x>0\\\\ 0&x\\le 0\\end{cases}',
    'x = 1 \\quad\\text{if } y > 0',
    '\\mathbb{R}^{n}',
  ])('accepts %j', function (tex) {
    expect(checkFormula(tex)).to.equal(null)
  })

  it.each([
    ['', 'empty'],
    ['  \n ', 'empty'],
    [undefined, 'empty'],
    [{ toString: () => 'x' }, 'empty'],
    ['x'.repeat(20_000), 'too-long'],
    ['\\input{secret}', 'forbidden'],
    ['\\input {secret}', 'forbidden'],
    ['\\include{secret}', 'forbidden'],
    ['\\includegraphics{secret}', 'forbidden'],
    ['\\immediate\\write18{id}', 'forbidden'],
    ['\\openin5=x', 'forbidden'],
    ['\\def\\x{y}', 'forbidden'],
    ['\\let\\x=y', 'forbidden'],
    ['\\newcommand{\\x}{y}', 'forbidden'],
    ['\\catcode`\\@=11', 'forbidden'],
    ['\\csname x\\endcsname', 'forbidden'],
    ['\\text{\\input{x}}', 'forbidden'],
    ['\\text{$x$}', 'forbidden'],
    ['\\text{a}\\end{document}', 'forbidden'],
    ['x \\] \\input{secret} \\[', 'forbidden'],
    ['x \\) y', 'forbidden'],
    ['$x$', 'forbidden'],
    ['x % y', 'forbidden'],
    ['\\begin{cases}a\\\\%\\end{cases}', 'forbidden'],
    ['a \\\\# b', 'forbidden'],
    ['a \\\\~ b', 'forbidden'],
    ['a \\\\" b', 'forbidden'],
    ['a \\\\@ b', 'forbidden'],
    ['a # b', 'forbidden'],
    ['a & b', 'forbidden'],
    ['\\begin{matrix}a\\end{matrix} & b', 'forbidden'],
    ['a~b', 'forbidden'],
    ['x\ny', 'forbidden'],
    ['α', 'forbidden'],
    ['^^5cinput', 'forbidden'],
    ['\\end{document}', 'forbidden'],
    ['\\begin{verbatim}x\\end{verbatim}', 'forbidden'],
    ['\\begin{equation}x\\end{equation}', 'forbidden'],
    ['\\usepackage{x}', 'forbidden'],
    ['{a', 'unbalanced'],
    ['a}{', 'unbalanced'],
    ['\\begin{cases}x', 'unbalanced'],
    ['\\begin{cases}{x\\end{cases}}', 'unbalanced'],
    ['\\begin{cases}x\\end{pmatrix}', 'unbalanced'],
    ['x\\', 'forbidden'],
  ])('refuses %j: %s', function (tex, problem) {
    expect(checkFormula(tex)).to.equal(problem)
  })
})
