import { expect } from 'chai'
import {
  blankLength,
  latexLines,
  latexToTyped,
  typedLine,
  typedToLatex,
} from '../../frontend/js/typed-text'

describe('question paper: typed text', function () {
  const cases: [string, string, string][] = [
    ['signs', '50% of A & B #1 a_b', '50\\% of A \\& B \\#1 a\\_b'],
    ['a formula', 'If $x_1 = 2$ then', 'If $x_1 = 2$ then'],
    ['a percent sign in a formula', '$5%$', '$5\\%$'],
    ['money', 'It costs \\$5', 'It costs \\$5'],
    ['rupees', 'It costs ₹ 50', 'It costs Rs.~50'],
    ['quotes', 'a "big" one and "$x$"', "a ``big'' one and ``$x$''"],
    ['braces', 'the set {1, 2}', 'the set \\{1, 2\\}'],
    ['a command', '\\textbf{not} this_one', '\\textbf{not} this\\_one'],
    ['a group', '{\\bf not} this', '{\\bf not} this'],
    ['a blank', 'It is [[New Delhi]].', 'It is \\fillin[New Delhi][3.5cm].'],
    ['an empty blank', 'It is [[]].', 'It is \\fillin.'],
    ['a blank with ]', 'so [[a[1]]]', 'so \\fillin[{a[1]}]'],
    ['Hindi', 'भारत की राजधानी is', '\\texthindi{भारत की राजधानी} is'],
    ['paragraphs', 'one\ntwo\n\n\nthree', 'one two\n\nthree'],
    ['signs of maths', 'if x ≤ π', 'if x $\\leq$ $\\pi$'],
  ]
  for (const [name, typed, tex] of cases) {
    it(`writes ${name}`, function () {
      expect(typedToLatex(typed)).to.deep.equal({ tex, problem: null })
    })
    it(`reads ${name} back to the same LaTeX`, function () {
      expect(typedToLatex(latexToTyped(tex)).tex).to.equal(tex)
    })
  }

  it('shows plain words when it reads LaTeX', function () {
    expect(
      latexToTyped("50\\% of ``A'' \\& \\texthindi{भारत} \\fillin[x][3cm]")
    ).to.equal('50% of "A" & भारत [[x]]')
    expect(latexToTyped('one % a note\n  two\n\n  three')).to.equal(
      'one two\n\nthree'
    )
  })

  it('keeps environments with their lines', function () {
    const typed =
      'Look:\n\\begin{tabular}{ll}\n  a & 50\\% \\\\\n\\end{tabular}\nok'
    const { tex, problem } = typedToLatex(typed)
    expect(problem).to.equal(null)
    expect(tex).to.equal(typed)
    expect(latexToTyped(tex)).to.equal(typed)
    // without the indentation that it has in a solution
    expect(latexToTyped(typed.replaceAll('\n', '\n  '))).to.equal(typed)
  })

  it('names what LaTeX could not read', function () {
    const problems: [string, string | null][] = [
      ['costs $5', 'dollar'],
      ['$$x$', 'dollar'],
      ['\\(x', 'dollar'],
      ['$\\frac{1$', 'braces'],
      ['\\textbf{x', 'braces'],
      ['\\begin{itemize} x', 'environment'],
      ['\\question x', 'structure'],
      ['\\end{document}', 'structure'],
      ['[[x', 'blank'],
      ['{ alone', null],
      ['a \\', null],
    ]
    for (const [typed, problem] of problems) {
      expect(typedToLatex(typed).problem, typed).to.equal(problem)
    }
  })

  it('leaves [[ ]] alone where there are no blanks', function () {
    expect(typedToLatex('M[[1]]', false).tex).to.equal('M[[1]]')
  })

  it('keeps a heading on one line', function () {
    expect(typedLine('one\n\ntwo').tex).to.equal('one two')
  })

  it('breaks long lines at spaces', function () {
    const words = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')
    const lines = latexLines(words, '  ')
    expect(lines.length).to.be.greaterThan(4)
    expect(Math.max(...lines.map(line => line.length))).to.be.below(100)
    expect(lines.map(line => line.trim()).join(' ')).to.equal(words)
  })

  it('makes longer lines for longer answers', function () {
    expect(blankLength('photosynthesis')).to.be.greaterThan(blankLength('a'))
    expect(blankLength('x'.repeat(400))).to.equal(14)
  })

  it('keeps all letters of an unclosed \\texthindi command', function () {
    expect(latexToTyped('\\texthindi{नमस्ते')).to.equal('नमस्ते')
  })

  it('keeps nested environments whole when reading back LaTeX', function () {
    const nested =
      '\\begin{itemize}\n\\item A\n\\begin{itemize}\n\\item B\n\\end{itemize}\n\\item C\n\\end{itemize}'
    expect(latexToTyped(nested)).to.equal(nested)
  })
})
