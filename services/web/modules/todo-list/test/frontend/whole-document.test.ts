import { expect } from 'chai'
import {
  headingPath,
  movedTo,
  readHeadings,
  readWholeDocument,
} from '../../frontend/js/whole-document'

const files = (content: Record<string, string>) =>
  new Map(Object.entries(content))

const PROJECT = files({
  'main.tex':
    '\\documentclass{report}\n% first\n\\begin{document}\n\\input{parts/one} % second\n\\include{parts/two}\n% last\n\\end{document}\n% never\n',
  'parts/one.tex': '\\chapter{One}\nText % in one\n\\section{Deep}\nWord',
  'parts/two.tex': '\\chapter{Two}\n\\verb|%no| Text\n\\input{one}\n',
})

describe('reading the whole document', function () {
  it('has text and comments in the order of the pages', async function () {
    const document = (await readWholeDocument(PROJECT, 'main.tex'))!
    expect(
      document.comments.map(({ path, from, to }) =>
        PROJECT.get(path)!.slice(from, to)
      )
    ).to.deep.equal(['% first', '% in one', '% second', '% last'])
    expect(document.paths).to.deep.equal([
      'main.tex',
      'parts/one.tex',
      'parts/two.tex',
    ])
    const headings = readHeadings(document)
    expect(headings.map(({ title }) => title)).to.deep.equal([
      'One',
      'Deep',
      'Two',
      'One',
      'Deep',
    ])
    expect(headingPath(headings, headings[1].pos)).to.deep.equal([
      'One',
      'Deep',
    ])
    expect(headingPath(headings, 0)).to.deep.equal([])
  })

  it('knows the place of every letter', async function () {
    const document = (await readWholeDocument(PROJECT, 'main.tex'))!
    const at = document.plain.indexOf('Word')
    const spot = document.spotAt(at)
    expect(spot).to.deep.equal({
      path: 'parts/one.tex',
      line: 4,
      offset: PROJECT.get('parts/one.tex')!.indexOf('Word'),
    })
  })

  it('has nothing without a main file', async function () {
    expect(await readWholeDocument(files({ 'a.tex': 'x' }), null)).to.equal(
      null
    )
  })
})

describe('finding a place again in a changed file', function () {
  const before = 'one\ntwo % TODO\nthree\n'
  const from = before.indexOf('%')
  const to = from + 6
  const moved = (now: string) => movedTo(before, now, from, to)

  it('follows changes before and after it', function () {
    expect(moved(before)).to.equal(from)
    expect(moved(`zero\n${before}`)).to.equal(from + 5)
    expect(moved(`${before}four`)).to.equal(from)
    expect(moved(`zero\n${before}four`)).to.equal(from + 5)
  })
  it('gives up when it was changed itself', function () {
    expect(moved(before.replace('TODO', 'TODO now'))).to.equal(null)
    expect(moved(before.replace('% TODO', ''))).to.equal(null)
    expect(moved(`x\n${before.replace('TODO', 'TODa')}y`)).to.equal(null)
  })
  it('gives up when it cannot be told from another one', function () {
    expect(moved(`x\n${before}${before}y`)).to.equal(null)
  })
})
