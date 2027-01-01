import { expect } from 'chai'
import {
  isInvalidLabel,
  labelCode,
  lineWidth,
  readLabelCode,
  wrapLabel,
} from '../../frontend/js/label'

const text = (label: string, width: number) =>
  wrapLabel(label, width).map(line =>
    line.map(piece => (piece.math ? `$${piece.text}$` : piece.text)).join('')
  )

describe('flowchart labels', function () {
  it('escapes text and keeps math', function () {
    expect(labelCode('50% of A & B_1 #2 {x} ~ ^ \\n')).to.equal(
      '50\\% of A \\& B\\_1 \\#2 \\{x\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}n'
    )
    expect(labelCode('Is $x_1 > 0$?')).to.equal('Is $x_1 > 0$?')
    expect(labelCode('$50% + \\#$')).to.equal('$50\\% + \\#$')
    expect(labelCode('$a$ and $b$')).to.equal('$a$ and $b$')
  })

  it('takes a single dollar sign for money', function () {
    expect(labelCode('Costs $5')).to.equal('Costs \\$5')
    expect(labelCode('Costs \\$5 for $n$')).to.equal('Costs \\$5 for $n$')
  })

  it('writes lines, and no line that starts like an option of \\\\', function () {
    expect(labelCode('one\ntwo')).to.equal('one\\\\two')
    expect(labelCode('one\n\n  \ntwo\n')).to.equal('one\\\\two')
    expect(labelCode('one\n[two]\n*')).to.equal('one\\\\{}[two]\\\\{}*')
  })

  it('refuses math that would break the document', function () {
    for (const label of [
      '$x$ and $y',
      '$x_{1$',
      '$}$ $x$',
      'a $$ b',
      '$ $',
      '$a & b$',
      '$x\\\\y$ z $',
      '$\\begin{matrix} a$',
      '$\\left( x$',
      '$x_$',
      '$x^{_}$',
      '$x_a_b$',
      '$x_{a}_{b}$',
    ]) {
      expect(isInvalidLabel(label), label).to.be.true
    }
    for (const label of [
      '',
      '$x$',
      '{',
      '}',
      '\\',
      '$',
      '$\\frac{1}{2}$',
      '$x_a^b y_a$',
      '$x_{a_b} a\\_$',
      '$\\sum_{i=1}^{n} x_\\mathrm{in}$',
      '$\\begin{matrix} a & b \\\\ c & d \\end{matrix}$',
    ]) {
      expect(isInvalidLabel(label), label).to.be.false
    }
  })

  it('reads back what it wrote', function () {
    for (const label of [
      '',
      'Start',
      '50% of A & B_1 #2 {x} ~ ^ \\n | <a>',
      'Is $x_1 > 0$?\nor $\\{y\\}$',
      'one\n[two]\n*three',
      'Mandi é ü; a, b = c]',
      '\\begin{document} \\input{x}',
      '$\\begin{matrix} a & b \\\\ c & d \\end{matrix}$',
    ]) {
      expect(readLabelCode(labelCode(label)), label).to.equal(label)
    }
    // the same code again, though it was typed in another way
    for (const label of ['Costs $5', 'a → b ≤ c', 'CO₂', 'α']) {
      const code = labelCode(label)
      const read = readLabelCode(code)
      expect(read && labelCode(read), label).to.equal(code)
    }
  })

  it('does not read commands and other code', function () {
    for (const code of [
      '\\textbf{a}',
      'a % b',
      'a~b',
      '{a}',
      'a & b',
      '\\cite{x}',
      '$a',
      'a_b',
    ]) {
      expect(readLabelCode(code), code).to.be.null
    }
  })

  it('wraps words like the printed text, never inside math', function () {
    expect(text('Work out the mean', 2.6)).to.deep.equal([
      'Work out the',
      'mean',
    ])
    expect(text('Start', 2.6)).to.deep.equal(['Start'])
    expect(text('one\ntwo', 2.6)).to.deep.equal(['one', 'two'])
    expect(text('Averyveryverylongword', 1)).to.deep.equal([
      'Averyveryverylongword',
    ])
    expect(text('If $a + b + c = 10$ then', 2.2)).to.deep.equal([
      'If $a + b + c = 10$',
      'then',
    ])
    expect(text('$x$', 1)).to.deep.equal(['$x$'])
  })

  it('knows about how wide text is', function () {
    // TeX sets these 9 point letters 20.05 pt = 0.705 cm wide
    expect(lineWidth([{ math: false, text: 'Start' }])).to.be.closeTo(
      0.71,
      0.06
    )
  })
})
