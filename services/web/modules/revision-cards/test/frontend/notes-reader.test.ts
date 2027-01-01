import { expect } from 'chai'
import {
  endOfEnvironment,
  maskVerbatim,
  readGroup,
  readNotes,
} from '../../frontend/js/notes-reader'

const read = (
  files: Record<string, string>,
  main: string | null = 'main.tex'
) => readNotes(new Map(Object.entries(files)), main)

const body = ({ source, bodyStart, bodyEnd }: ReturnType<typeof read>[0]) =>
  source.code.slice(bodyStart, bodyEnd)

const whole = (text: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\\begin{document}\n${text}\n\\end{document}\n`

describe('revision cards: reading the notes', function () {
  it('puts every \\input and \\include in its place', function () {
    const [document, ...others] = read({
      'main.tex': whole('A \\input{b} C \\include{sub/d}\\input e.tex F'),
      'b.tex': 'B',
      'sub/d.tex': 'D \\input{sub/deep}',
      'sub/deep.tex': 'DD',
      'e.tex': 'E',
    })
    expect(body(document).trim()).to.equal('A B C D DDE F')
    expect(others).to.deep.equal([])
  })

  it('finds files beside the main file, beside the file itself and with import', function () {
    const [document] = read(
      {
        'notes/main.tex': whole(
          '\\input{one}\\import{parts/}{two}\\subfile{parts/four}'
        ),
        'notes/one.tex': '1',
        'notes/parts/two.tex': '2\\input{three}',
        'notes/parts/three.tex': '3',
        'notes/parts/four.tex':
          '\\documentclass[../main]{subfiles}\\begin{document}4\\end{document}',
      },
      'notes/main.tex'
    )
    expect(body(document).trim()).to.equal('1234')
  })

  it('leaves commented and unknown files alone and does not run in circles', function () {
    const documents = read({
      'main.tex': whole('A % \\input{b}\n\\input{missing}\\input{c}'),
      'b.tex': 'B',
      'c.tex': 'C\\input{main}',
    })
    expect(body(documents[0])).to.include('\\input{missing}C')
    expect(documents.map(({ path }) => path)).to.deep.equal([
      'main.tex',
      'b.tex',
    ])
  })

  it('tells the file and the line of a position', function () {
    const [{ source }] = read({
      'main.tex': whole('first\n\\input{b}\nlast'),
      'b.tex': 'one\ntwo % comment\nthree',
    })
    const place = (word: string) => source.locate(source.code.indexOf(word))
    expect(place('first')).to.deep.equal({ path: 'main.tex', line: 3 })
    expect(place('three')).to.deep.equal({ path: 'b.tex', line: 3 })
    expect(place('last')).to.deep.equal({ path: 'main.tex', line: 5 })
  })

  it('takes other documents after the main one, in their natural order', function () {
    const documents = read({
      'lecture10.tex': whole('10'),
      'lecture2.tex': whole('2'),
      'main.tex': whole('0'),
      'draft.tex': 'loose',
      'refs.bib': '@book{a}',
    })
    expect(documents.map(({ path }) => path)).to.deep.equal([
      'main.tex',
      'lecture2.tex',
      'lecture10.tex',
      'draft.tex',
    ])
    // a loose file is read with the preamble of the main document
    expect(documents[3].preamble).to.equal(documents[0].preamble)
  })

  it('reads a project whose main file is not there', function () {
    expect(read({ 'a.tex': whole('A') }, 'gone.tex')[0].path).to.equal('a.tex')
    expect(read({ 'a.tex': 'only a part' }, null)[0].bodyStart).to.equal(0)
    expect(read({}, null)).to.deep.equal([])
  })

  it("puts the project's own packages and class before the preamble", function () {
    const [{ preamble }] = read({
      'main.tex':
        '\\documentclass{course}\n\\usepackage{amsmath, macros}\n\\begin{document}x\\end{document}',
      'course.cls': '\\newcommand{\\a}{1} % \\newcommand{\\no}{}',
      'macros.sty': '\\RequirePackage{more}\\newcommand{\\b}{2}',
      'more.sty': '\\newcommand{\\c}{3}',
    })
    expect(preamble.indexOf('\\a}')).to.be.greaterThan(-1)
    expect(preamble.indexOf('\\c}')).to.be.lessThan(preamble.indexOf('\\b}'))
    expect(preamble).not.to.include('\\no')
  })

  it('hides verbatim text and keeps every position', function () {
    const text =
      'a \\begin{verbatim}\n\\begin{x}\n\\end{verbatim} \\verb|\\end{x}| b'
    const masked = maskVerbatim(text)
    expect(masked).to.have.length(text.length)
    expect(masked).not.to.include('{x}')
    expect(masked.split('\n')).to.have.length(3)
  })

  it('is quick on repeated unclosed verbatim environments', function () {
    const text = '\\begin{verbatim} a '.repeat(55_000)
    const started = performance.now()
    expect(maskVerbatim(text)).to.equal(text)
    expect(performance.now() - started).to.be.lessThan(1000)
  })

  it('reads groups and environments inside one another', function () {
    const text = ' {a {b} \\} c} rest'
    const group = readGroup(text, 0)!
    expect(text.slice(group.start, group.end)).to.equal('a {b} \\} c')
    expect(readGroup('[a {]} b]', 0, '[', ']')?.end).to.equal(8)
    expect(readGroup('{never closed', 0)).to.equal(null)
    expect(readGroup('x{a}', 0)).to.equal(null)
    const nested = '\\begin{a}1\\begin{a}2\\end{a}3\\end{a}'
    expect(endOfEnvironment(nested, 'a', 9)).to.equal(nested.length - 7)
    expect(endOfEnvironment('no end', 'a*', 0)).to.equal(-1)
  })

  it('is quick with braces that are never closed', function () {
    const started = performance.now()
    readNotes(
      new Map([['main.tex', '\\section{ab '.repeat(17_000)]]),
      'main.tex'
    )
    expect(performance.now() - started).to.be.lessThan(4000)
  })
})
