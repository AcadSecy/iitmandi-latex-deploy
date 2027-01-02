import { expect } from 'chai'
import en from '../../../../locales/en.json'
import { KINDS, PARTS, PHRASES } from '../../frontend/js/guide'
import { findPart, guessKind } from '../../frontend/js/find-part'
import { phraseChange, shownPhrase } from '../../frontend/js/insert-phrase'

const strings = en as Record<string, string>
const at = (text: string) => findPart(text.replace('|', ''), text.indexOf('|'))

describe('writing guide: its words', function () {
  it('has a text for every part and kind', function () {
    for (const part of PARTS) {
      const keys = [
        part.name,
        part.what,
        ...KINDS.map(kind => part.about[kind]),
        ...part.ask,
        ...part.mistakes,
      ]
      for (const key of keys) expect(strings[key], key).to.be.a('string')
      expect(new Set(keys).size).to.equal(keys.length)
      for (const id of part.phrases) {
        expect(PHRASES.some(group => group.id === id)).to.equal(true)
      }
    }
  })

  it('has phrases that can go on, and no phrase twice', function () {
    const all = PHRASES.flatMap(({ phrases }) => phrases)
    expect(new Set(all).size).to.equal(all.length)
    for (const phrase of all) {
      expect(phrase, phrase).to.match(/ $/)
      expect(shownPhrase(phrase)).not.to.match(/[\\{}|~]/)
    }
    for (const { name } of PHRASES) {
      expect(strings[name], name).to.be.a('string')
    }
  })
})

describe('writing guide: the part at the cursor', function () {
  it('goes by the heading before it', function () {
    expect(at('\\section{Introduction}\nText |')).to.equal('introduction')
    expect(
      at('\\section{Introduction}\nText\n\\section{Experimental setup}\n|')
    ).to.equal('method')
    expect(at('\\chapter{Results and Discussion}\n|')).to.equal('results')
    expect(at('\\section{Summary and conclusions}|')).to.equal('conclusion')
    expect(at('\\section{Aim}\n|')).to.equal('introduction')
  })

  it('takes the heading above when a small one does not tell', function () {
    expect(at('\\section{Method}\n\\subsection{The bridge}\n|')).to.equal(
      'method'
    )
    expect(
      at('\\section{Method}\n\\subsection{Aim}\nx\n\\section{The bridge}\n|')
    ).to.equal(null)
  })

  it('knows the abstract, and when it is over', function () {
    expect(at('\\begin{abstract}\n|\n\\end{abstract}')).to.equal('abstract')
    expect(at('\\begin{abstract}\n\\end{abstract}\n|')).to.equal(null)
  })

  it('reads the name of the file, and no comments', function () {
    expect(findPart('Text', 4, 'chapters/02-literature_review.tex')).to.equal(
      'literature'
    )
    expect(at('% \\section{Results}\n|')).to.equal(null)
  })

  it('guesses what is written', function () {
    expect(guessKind('\\documentclass{iitmandi-thesis}')).to.equal('thesis')
    expect(guessKind('\\documentclass[report]{iitmandi-thesis}')).to.equal(
      'project'
    )
    expect(guessKind('\\documentclass{article}\\section{Aim}')).to.equal('lab')
    expect(guessKind('\\documentclass[journal]{IEEEtran}')).to.equal('paper')
    expect(guessKind('\\documentclass{article}')).to.equal(null)
    expect(guessKind('\\section{One}')).to.equal(null)
    const start = performance.now()
    expect(guessKind('\\documentclass['.repeat(40_000))).to.equal(null)
    expect(performance.now() - start).to.be.below(1000)
  })
})

describe('writing guide: a phrase at the cursor', function () {
  const write = (text: string, phrase: string) => {
    const cursor = text.indexOf('|')
    const doc = text.replace('|', '')
    const change = phraseChange(doc, cursor, phrase)
    const { from, to, insert } = change.changes
    const result = doc.slice(0, from) + insert + doc.slice(to)
    return result.slice(0, change.cursor) + '|' + result.slice(change.cursor)
  }

  it('leaves one space on each side', function () {
    expect(write('One.|', 'However, ')).to.equal('One. However, |')
    expect(write('One. | two', 'However, ')).to.equal('One. However,| two')
    expect(write('|', 'However, ')).to.equal('However, |')
  })

  it('needs no package', function () {
    const all = PHRASES.flatMap(({ phrases }) => phrases)
    const commands = all.flatMap(phrase => phrase.match(/\\[a-z]+/g) ?? [])
    expect([...new Set(commands)]).to.have.members(['\\cite', '\\ref'])
    expect(shownPhrase('From Equation~(\\ref{eq:|}) it ')).to.equal(
      'From Equation 1 it …'
    )
  })

  it('puts the cursor into the reference', function () {
    expect(write('One.\n|', 'Figure~\\ref{fig:|} shows ')).to.equal(
      'One.\nFigure~\\ref{fig:|} shows '
    )
  })

  it('stays out of the preamble, comments and code', function () {
    expect(
      write(
        '\\documentclass{article}|\n\\begin{document}\nHi\n\\end{document}',
        'First, '
      )
    ).to.equal(
      '\\documentclass{article}\n\\begin{document}\nFirst, |\nHi\n\\end{document}'
    )
    expect(write('One % no|te\nTwo', 'First, ')).to.equal(
      'One % note\nFirst, |\nTwo'
    )
    expect(
      write('\\begin{verbatim}\n|\n\\end{verbatim}\n', 'First, ')
    ).to.equal('\\begin{verbatim}\n\n\\end{verbatim}\nFirst, |\n')
  })
})
