import { expect } from 'chai'
import {
  insertKey,
  MAX_LENGTH,
  refusedCommand,
  waysToFinish,
  withoutDelimiters,
} from '../../frontend/js/tex-input'

describe('latex-practice input', function () {
  it('refuses definitions and links, not the usual commands', function () {
    expect(refusedCommand('\\def\\a{b}')).to.equal('\\def')
    expect(refusedCommand('x \\newcommand{\\a}{b}')).to.equal('\\newcommand')
    expect(refusedCommand('\\let\\frac\\relax')).to.equal('\\let')
    expect(refusedCommand('\\href{https://a.example}{x}')).to.equal('\\href')
    expect(refusedCommand('\\dv{x}')).to.equal('\\dv')
    expect(refusedCommand('\\left(\\delta\\\\def\\right)')).to.be.null
    expect(refusedCommand('\\frac{a}{b} \\nabla \\, \\hbar')).to.be.null
  })

  it('takes away the signs around a whole formula', function () {
    expect(withoutDelimiters(' $x^2$ ')).to.equal('x^2')
    expect(withoutDelimiters('$$x^2$$')).to.equal('x^2')
    expect(withoutDelimiters('\\[ x^2 \\]')).to.equal('x^2')
    expect(withoutDelimiters('\\(x\\)')).to.equal('x')
    expect(withoutDelimiters('[x]')).to.equal('[x]')
    expect(withoutDelimiters('$')).to.equal('$')
  })

  it('finishes braces, brackets and environments', function () {
    expect(waysToFinish('\\frac{a}{b')[0]).to.equal('\\frac{a}{b}')
    expect(waysToFinish('\\sqrt{x^{2')[0]).to.equal('\\sqrt{x^{2}}')
    expect(waysToFinish('\\left(\\frac{a}{b}')[0]).to.equal(
      '\\left(\\frac{a}{b}\\right.'
    )
    expect(waysToFinish('\\begin{pmatrix} a & b')[0]).to.equal(
      '\\begin{pmatrix} a & b\\end{pmatrix}'
    )
    expect(waysToFinish('\\begin{pmatrix} a \\end{pm')[0]).to.equal(
      '\\begin{pmatrix} a\\end{pmatrix}'
    )
    expect(waysToFinish('\\{ a')[0]).to.equal('\\{ a')
    expect(waysToFinish('a \\')[0]).to.equal('a')
    expect(waysToFinish('a \\\\')[0]).to.equal('a \\\\')
    expect(waysToFinish('\\')).to.deep.equal([])
  })

  it('offers what a command still waits for', function () {
    expect(waysToFinish('x^')).to.include('x^{}')
    expect(waysToFinish('\\frac{a}')).to.include('\\frac{a}{}')
    expect(waysToFinish('\\frac')).to.include('\\frac{}{}')
    expect(waysToFinish('\\sqrt{\\frac{a')).to.include('\\sqrt{\\frac{a}{}}')
    expect(waysToFinish('\\left')[0]).to.equal('\\left.\\right.')
  })

  it('puts the text of a key at the cursor', function () {
    expect(insertKey('a b', 1, 1, '^')).to.deep.equal({
      value: 'a^ b',
      cursor: 2,
    })
    expect(insertKey('', 0, 0, '\\frac')).to.deep.equal({
      value: '\\frac{}{}',
      cursor: 6,
    })
    expect(insertKey('a+b', 0, 3, '\\frac')).to.deep.equal({
      value: '\\frac{a+b}{}',
      cursor: 11,
    })
    expect(insertKey('x', 0, 1, '\\sqrt')).to.deep.equal({
      value: '\\sqrt{x}',
      cursor: 8,
    })
    const full = 'x'.repeat(MAX_LENGTH)
    expect(insertKey(full, 3, 3, '{').value).to.equal(full)
  })
})
