import { expect } from 'chai'
import {
  missingPackages,
  preambleFor,
  resultInsertion,
} from '../../frontend/js/insertion'
import type { TextChange } from '../../../page-setup/frontend/js/preamble'

const apply = (doc: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )
const NEEDS = { packages: [{ name: 'amsmath' }, { name: 'hyperref' }] }
const doc = (preamble: string) =>
  `\\documentclass{article}\n${preamble}\\begin{document}\na\n\\end{document}\n`

describe('The change that inserts a result', function () {
  it('loads packages and writes the text in one change', function () {
    const before = doc('\\usepackage{amsmath}\n')
    const { changes } = resultInsertion(
      before,
      before.indexOf('a\n\\end') + 1,
      'NEW',
      NEEDS,
      false
    )
    expect(apply(before, changes)).to.equal(
      doc('\\usepackage{amsmath}\n\\usepackage{hyperref}\n').replace(
        '\na\n',
        '\na\nNEW\n'
      )
    )
  })

  it('keeps several paragraphs apart from the text around them', function () {
    const put = (body: string, latex: string) => {
      const before = `\\begin{document}\n${body}\n\\end{document}\n`
      const at = before.indexOf('|')
      const clean = before.replace('|', '')
      const { changes, cursor } = resultInsertion(clean, at, latex, {}, false)
      const after = apply(clean, changes)
      expect(after.slice(0, cursor).endsWith(latex)).to.equal(true)
      return after
        .replace('\\begin{document}\n', '')
        .replace('\n\\end{document}\n', '')
    }
    const two = 'one\n\ntwo'
    expect(put('|Text', two)).to.equal(`${two}\n\nText`)
    expect(put('a|\nb', two)).to.equal(`a\n\n${two}\n\nb`)
    expect(put('a|b', two)).to.equal(`a\n\n${two}\n\nb`)
    expect(put('a\n|\nb', two)).to.equal(`a\n\n${two}\n\nb`)
    expect(put('a\n\n|\n\nb', two)).to.equal(`a\n\n${two}\n\n\nb`)
    expect(put('a|', '\\section{A}\n\nb')).to.equal('a\n\\section{A}\n\nb')
    expect(put('a|\nb', 'one')).to.equal('a\none\nb')
  })

  it('stays before cleveref', function () {
    const before = doc('\\usepackage{cleveref}\n')
    expect(apply(before, preambleFor(before, NEEDS, false))).to.equal(
      doc(
        '\\usepackage{amsmath}\n\\usepackage{hyperref}\n\\usepackage{cleveref}\n'
      )
    )
  })

  it('adds the Hindi font on request', function () {
    const before = doc('')
    const after = apply(before, preambleFor(before, NEEDS, true))
    expect(after).to.match(/article\}\n\\usepackage\{polyglossia\}/)
    expect(after).to.contain('\\usepackage{hyperref}\n\\begin{document}')
  })

  it('names the packages for a chapter file', function () {
    expect(
      missingPackages('\\documentclass{book}\\usepackage{amsmath}', NEEDS)
    ).to.deep.equal(['hyperref'])
    expect(preambleFor('\\chapter{A}\n', NEEDS, true)).to.deep.equal([])
  })

  it('keeps preamble changes before \\begin{document} on a single-line document', function () {
    const before =
      '\\documentclass{article}\\begin{document}Hello\\end{document}\n'
    const changes = preambleFor(before, NEEDS, false)
    const bodyStart = before.indexOf('\\begin{document}')
    expect(changes.length).to.be.greaterThan(0)
    expect(changes.every(change => change.to <= bodyStart)).to.equal(true)
  })

  it('does not insert before cleveref text inside a verbatim body block', function () {
    const before = [
      '\\documentclass{article}',
      '\\RequirePackage{cleveref}',
      '\\begin{document}',
      '\\begin{verbatim}',
      '\\usepackage{cleveref}',
      '\\end{verbatim}',
      '\\end{document}',
      '',
    ].join('\n')
    const after = apply(before, preambleFor(before, NEEDS, false))
    expect(after).to.contain(
      '\\usepackage{amsmath}\n\\usepackage{hyperref}\n\\RequirePackage{cleveref}'
    )
    expect(after).to.contain(
      '\\begin{verbatim}\n\\usepackage{cleveref}\n\\end{verbatim}'
    )
  })

  it('keeps TikZ libraries when cleveref is loaded', function () {
    const before = doc('\\usepackage{cleveref}\n')
    const after = apply(
      before,
      preambleFor(before, { tikzLibraries: ['arrows.meta'] }, false)
    )
    expect(after).to.contain('\\usepackage{tikz}\n\\usepackage{cleveref}')
    expect(after).to.contain('\\usetikzlibrary{arrows.meta}\n\\begin{document}')
  })

  it('loads the packages before cleveref even when it shares a line', function () {
    const before =
      '\\documentclass{article}\\usepackage{cleveref}\\begin{document}Hello\\end{document}'
    const after = apply(before, preambleFor(before, NEEDS, false))
    expect(after).to.contain(
      '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{hyperref}\n\\usepackage{cleveref}'
    )
  })

  it('does not overlap body insertion on a single-line document', function () {
    const before =
      '\\documentclass{article}\\usepackage{foo}\\begin{document}Hello\\end{document}'
    const at = before.indexOf('Hello')
    const { changes } = resultInsertion(before, at, 'NEW', NEEDS, true)
    const bodyStart = before.indexOf('\\begin{document}')
    for (const change of changes.slice(0, -1)) {
      expect(change.to).to.be.at.most(bodyStart)
    }
    expect(apply(before, changes)).to.contain(
      '\\begin{document}\nNEW\nHello\\end{document}'
    )
  })
})
