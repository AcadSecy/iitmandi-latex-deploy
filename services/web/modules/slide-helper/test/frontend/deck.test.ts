import { expect } from 'chai'
import {
  framesIn,
  placeForSlide,
  readDeck,
  slideInsertion,
} from '../../frontend/js/deck'

const SLIDE = '\\begin{frame}{New}\n\\end{frame}'
const DOC = `\\documentclass[aspectratio=169]{beamer}
\\usetheme{Madrid}
\\begin{document}

\\begin{frame}{One}
  Text
\\end{frame}

{
\\usebackgroundtemplate{x}
\\begin{frame}[plain]{Two}
  Text
\\end{frame}
}

% \\begin{frame}{Not one}

\\frame{\\frametitle{Three} Text}

\\end{document}
`
const insert = (doc: string, cursor: number) => {
  const { at, insert } = slideInsertion(doc, cursor, SLIDE)
  return doc.slice(0, at) + insert + doc.slice(at)
}
const at = (text: string, doc = DOC) => doc.indexOf(text) + 2

describe('slide layouts: the slides of a file', function () {
  it('finds the slides', function () {
    const masked = DOC.replace(/%.*/, '')
    expect(
      framesIn(masked).map(({ title, options }) => [title, options])
    ).to.deep.equal([
      ['One', ''],
      ['Two', 'plain'],
      ['Three', ''],
    ])
  })

  it('puts a slide after the one with the cursor, never inside', function () {
    expect(insert(DOC, at('Text'))).to.include(
      `\\end{frame}\n\n${SLIDE}\n\n{\n\\usebackgroundtemplate`
    )
    // the slide keeps the { } around it to itself
    expect(insert(DOC, at('{Two}'))).to.include(`}\n\n${SLIDE}\n\n% \\begin`)
    expect(insert(DOC, at('{Three}'))).to.include(
      `Text}\n\n${SLIDE}\n\n\\end{document}`
    )
  })

  it('goes to the end from the preamble and from behind the end', function () {
    for (const cursor of [0, at('usetheme'), DOC.length]) {
      const text = insert(DOC, cursor)
      expect(text).to.include(`Text}\n\n${SLIDE}\n\n\\end{document}`)
      expect(text.length).to.be.greaterThan(DOC.length + SLIDE.length)
    }
  })

  it('stays where the cursor is between two slides', function () {
    const cursor = DOC.indexOf('\n\n{\n') + 1
    expect(insert(DOC, cursor)).to.include(
      `\\end{frame}\n\n${SLIDE}\n\n{\n\\usebackground`
    )
  })

  it('works in an empty document and in a file without a preamble', function () {
    const empty =
      '\\documentclass{beamer}\n\\begin{document}\n\\end{document}\n'
    expect(insert(empty, 0)).to.equal(
      `\\documentclass{beamer}\n\\begin{document}\n\n${SLIDE}\n\n\\end{document}\n`
    )
    expect(insert('', 0)).to.equal(`${SLIDE}\n`)
    expect(placeForSlide(DOC, at('Text')).after).to.include({
      number: 1,
      title: 'One',
    })
    expect(placeForSlide(empty, 0).after).to.equal(null)
  })

  it('reads the look of the slides', function () {
    expect(readDeck(DOC)).to.deep.equal({
      ratio: 16 / 9,
      theme: 'bar',
      themeName: 'Madrid',
      hasSectionSlides: false,
    })
    expect(readDeck('\\documentclass{beamer}')).to.include({
      theme: 'plain',
      ratio: 4 / 3,
    })
    expect(
      readDeck('\\documentclass{beamer}\n\\usetheme[x=y]{metropolis}')
    ).to.include({ theme: 'dark', hasSectionSlides: true })
    expect(readDeck('\\documentclass{article}')).to.equal(null)
    expect(readDeck('% \\documentclass{beamer}')).to.equal(null)
  })
})
