import { expect } from 'chai'
import {
  loadedTikzLibraries,
  preambleChanges,
  PreambleNeeds,
} from '../../frontend/js/preamble-needs'

function apply(doc: string, needs: PreambleNeeds) {
  return preambleChanges(doc, needs)
    .sort((a, b) => b.from - a.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )
}
const article = (...preamble: string[]) =>
  [
    '\\documentclass{article}',
    ...preamble,
    '\\begin{document}',
    'Hi',
    '\\end{document}',
    '',
  ].join('\n')
const count = (text: string, part: string) => text.split(part).length - 1

describe('what a block needs in the preamble', function () {
  it('loads packages once, and none that is there', function () {
    const packages = [{ name: 'amsmath' }, { name: 'booktabs' }]
    const once = apply(article('\\usepackage{amsmath}'), { packages })
    expect(count(once, 'amsmath')).to.equal(1)
    expect(once).to.include('\\usepackage{booktabs}\n')
    expect(preambleChanges(once, { packages })).to.deep.equal([])
  })

  it('takes another package that does the same job', function () {
    const doc = article('\\usepackage{mathtools}')
    expect(
      preambleChanges(doc, {
        packages: [{ name: 'amsmath', alternatives: ['mathtools'] }],
      })
    ).to.deep.equal([])
  })

  it('loads TikZ before its libraries, just before the document', function () {
    expect(
      apply(article('\\usepackage{xcolor}'), {
        tikzLibraries: ['arrows.meta', 'positioning'],
      })
    ).to.equal(
      article(
        '\\usepackage{xcolor}',
        '\\usepackage{tikz}',
        '\\usetikzlibrary{arrows.meta,positioning}'
      )
    )
  })

  for (const name of [
    'tikz',
    'pgfplots',
    'tikz-cd',
    'circuitikz',
    'pgfgantt',
  ]) {
    it(`does not load TikZ again after ${name}`, function () {
      const text = apply(article(`\\usepackage{${name}}`), {
        tikzLibraries: ['calc'],
      })
      expect(text).to.equal(
        article(`\\usepackage{${name}}`, '\\usetikzlibrary{calc}')
      )
    })
  }

  it('adds only the libraries that are missing, each once', function () {
    const doc = article(
      '\\usepackage{tikz}',
      '\\usetikzlibrary{calc, positioning}',
      '% \\usetikzlibrary{fit}'
    )
    expect(loadedTikzLibraries(doc)).to.deep.equal(['calc', 'positioning'])
    const text = apply(doc, { tikzLibraries: ['calc', 'fit', 'fit'] })
    expect(text).to.include('\\usetikzlibrary{fit}\n\\begin{document}')
    expect(preambleChanges(text, { tikzLibraries: ['calc', 'fit'] })).to.be
      .empty
  })

  it('reads a list over many lines, and one in brackets', function () {
    const doc = article(
      '\\usetikzlibrary{',
      '  calc,',
      '  fit',
      '}',
      '\\usetikzlibrary[shapes]'
    )
    expect(loadedTikzLibraries(doc)).to.deep.equal(['calc', 'fit', 'shapes'])
  })

  it('finds a document that starts with a space or after other text', function () {
    const spaced = '\\documentclass{article}\n\\begin {document}\nHi\n'
    expect(apply(spaced, { tikzLibraries: ['calc'] })).to.include(
      '\\usetikzlibrary{calc}\n\\begin {document}'
    )
    const oneLine = '\\documentclass{article}\\begin{document}Hi\\end{document}'
    const text = apply(oneLine, { tikzLibraries: ['calc'] })
    expect(text.indexOf('\\usepackage{tikz}')).to.be.greaterThan(-1)
    expect(text.indexOf('\\usetikzlibrary{calc}')).to.be.greaterThan(
      text.indexOf('\\usepackage{tikz}')
    )
    expect(text).to.include('\n\\begin{document}Hi')
  })

  it('is not misled by a document start in a comment', function () {
    const doc = article('% before \\begin{document}')
    expect(apply(doc, { tikzLibraries: ['calc'] })).to.include(
      '\\usetikzlibrary{calc}\n\\begin{document}\nHi'
    )
  })

  it('changes nothing in a file that is not a main file', function () {
    const needs = {
      packages: [{ name: 'amsmath' }],
      tikzLibraries: ['calc'],
    }
    for (const doc of [
      '',
      '\\section{One}\nText\n',
      // the class is in another file, so TikZ could not be loaded
      '\\input{preamble}\n\\begin{document}\nHi\n\\end{document}\n',
    ]) {
      expect(preambleChanges(doc, needs)).to.deep.equal([])
    }
  })

  it('needs nothing by default', function () {
    expect(preambleChanges(article(), {})).to.deep.equal([])
  })

  it('keeps preamble additions out of filecontents', function () {
    const listing = [
      '\\begin{filecontents*}{chapter.tex}',
      '\\usetikzlibrary{calc}',
      '\\begin{document}',
      '\\end{filecontents*}',
    ].join('\n')
    const doc = article(listing)
    const needs = { tikzLibraries: ['calc'] }
    const after = apply(doc, needs)
    expect(after).to.include(listing)
    expect(after).to.include('\\usetikzlibrary{calc}\n\\begin{document}\nHi')
    expect(preambleChanges(after, needs)).to.deep.equal([])
  })

  it('puts libraries outside a command that contains a document marker', function () {
    const macro = '\\newcommand{\\startbody}{\\begin{document}}'
    const doc = article(macro)
    const after = apply(doc, { tikzLibraries: ['calc'] })
    expect(after).to.include(macro)
    expect(after).to.include('\\usetikzlibrary{calc}\n\\begin{document}\nHi')
  })

  it('leaves an unfinished filecontents block alone', function () {
    const doc = article('\\begin{filecontents}{chapter.tex}')
    expect(preambleChanges(doc, { tikzLibraries: ['calc'] })).to.deep.equal([])
  })

  it('keeps the real preamble when a macro defines a filecontents opener', function () {
    const macro =
      '\\newcommand{\\startfile}{\\begin{filecontents}{chapter.tex}}'
    const doc = article(macro)
    const after = apply(doc, { tikzLibraries: ['calc'] })
    expect(after).to.include(macro)
    expect(after).to.include('\\usetikzlibrary{calc}\n\\begin{document}\nHi')
  })

  it('never overlaps \\begin{document} on a single-line document', function () {
    const doc =
      '\\documentclass{article}\\begin{document}Hello\\end{document}\n'
    const changes = preambleChanges(doc, {
      packages: [{ name: 'tikz' }],
      tikzLibraries: ['calc'],
    })
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes.length).to.be.greaterThan(0)
    expect(changes.every(change => change.to <= bodyStart)).to.equal(true)
  })

  it('keeps preamble changes before \\begin{document} on a single-line document', function () {
    const doc = '\\documentclass{article}\\begin{document}Hello\\end{document}'
    const changes = preambleChanges(doc, { packages: [{ name: 'booktabs' }] })
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes).to.have.length(1)
    expect(changes[0].to).to.be.at.most(bodyStart)
    expect(apply(doc, { packages: [{ name: 'booktabs' }] })).to.equal(
      '\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}Hello\\end{document}'
    )
  })
})
