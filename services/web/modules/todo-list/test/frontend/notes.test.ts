import { expect } from 'chai'
import {
  filterNotes,
  insertionOf,
  listAsText,
  noteLine,
  readComment,
  readNotes,
  removalOf,
  splitPerson,
  type Note,
} from '../../frontend/js/notes'

const files = (content: Record<string, string>) =>
  new Map(Object.entries(content))
const inBody = (body: string) =>
  `\\documentclass{article}\n\\usepackage{todonotes}\n\\begin{document}\n${body}\n\\end{document}\n`
const read = async (content: Record<string, string>) =>
  (await readNotes(files(content), 'main.tex')).notes
const readBody = (body: string) => read({ 'main.tex': inBody(body) })

const apply = (
  text: string,
  change: { from: number; to: number; insert: string } | null
) =>
  change && text.slice(0, change.from) + change.insert + text.slice(change.to)

describe('the words of a note', function () {
  it('tells people from other words', function () {
    const people: [string, string, string][] = [
      [' Asha: add units', 'Asha', 'add units'],
      [' Asha Rao: add units', 'Asha Rao', 'add units'],
      ['(Ravi): plot', 'Ravi', 'plot'],
      ['(Ravi) plot', 'Ravi', 'plot'],
      [' [Ravi] plot', 'Ravi', 'plot'],
      [' @ravi plot', 'ravi', 'plot'],
      [' आशा: चित्र जोड़ो', 'आशा', 'चित्र जोड़ो'],
      [': add units', '', 'add units'],
      [' add units: all', '', 'add units: all'],
      [' Figure: redo', '', 'Figure: redo'],
      [' Introduction: shorten', '', 'Introduction: shorten'],
      [' see https://iitmandi.ac.in', '', 'see https://iitmandi.ac.in'],
      ['(see chapter 2)', '', '(see chapter 2)'],
      ['', '', ''],
    ]
    for (const [rest, person, text] of people) {
      expect(splitPerson(rest), rest).to.deep.equal({ person, text })
    }
  })

  it('reads comments, and leaves ordinary ones alone', function () {
    const word = (comment: string) => readComment(comment)?.word ?? null
    expect(word(' TODO: x')).to.equal('TODO')
    expect(word('% TODO x')).to.equal('TODO')
    expect(word(' todo: x')).to.equal('TODO')
    expect(word(' To-do: x')).to.equal('TODO')
    expect(word(' fix me: x')).to.equal('FIXME')
    expect(word('XXX')).to.equal('XXX')
    expect(word(' --- NOTE: x ---')).to.equal('NOTE')
    expect(word(' TBD')).to.equal('TBD')
    expect(word(' old text, FIXME')).to.equal('FIXME')
    expect(word(' what to do here')).to.equal(null)
    expect(word(' Note: this package is needed')).to.equal(null)
    expect(word(' PLEASE NOTE THE ORDER')).to.equal(null)
    expect(word(' \\todo{x}')).to.equal(null)
    expect(word(' TODOLIST')).to.equal(null)
    expect(word('!TEX root = main.tex')).to.equal(null)
  })
})

describe('the notes of a document', function () {
  it('finds all kinds in the order of the pages', async function () {
    const notes = await read({
      'main.tex': inBody(
        '\\section{Start}\n% TODO Asha: units\n\\input{two}\nA \\todo[inline]{Check {\\bf this}} b.\n% NOTE after all'
      ),
      'two.tex':
        '\\section{Methods}\n\\subsection{Samples}\nText. % FIXME 50% is wrong\n\\missingfigure[figwidth=6cm]{The rig}\n\\hl{weak words} TODO: say more\n',
      'old.tex': '% TODO Ravi: merge\n',
    })
    expect(
      notes.map(({ kind, word, person, text, path, line }) => [
        kind,
        word,
        person,
        text,
        `${path}:${line}`,
      ])
    ).to.deep.equal([
      ['comment', 'TODO', 'Asha', 'units', 'main.tex:5'],
      ['comment', 'FIXME', '', '50% is wrong', 'two.tex:3'],
      ['figure', 'TODO', '', 'The rig', 'two.tex:4'],
      ['highlight', 'TODO', '', 'weak words', 'two.tex:5'],
      ['text', 'TODO', '', 'say more', 'two.tex:5'],
      ['command', 'TODO', '', 'Check this', 'main.tex:7'],
      ['comment', 'NOTE', '', 'after all', 'main.tex:8'],
      ['comment', 'TODO', 'Ravi', 'merge', 'old.tex:1'],
    ])
    expect(notes[1].section).to.deep.equal(['Methods', 'Samples'])
    expect(notes.at(-1)!.isOutside).to.equal(true)
  })

  it('leaves code, labels, definitions and the end alone', async function () {
    expect(
      await readBody(
        '\\begin{verbatim}\n% TODO x\n\\end{verbatim}\n\\begin{lstlisting}\n# TODO y\n\\end{lstlisting}\n\\verb|% TODO|\n\\label{fig:TODO}\\ref{sec:TODO} \\listoftodos\n50\\% TODOS\n\\end{document}\n% TODO late'
      )
    ).to.deep.equal([])
    const { notes } = await readNotes(
      files({
        'main.tex':
          '\\documentclass{article}\n\\newcommand{\\note}[1]{\\todo{#1}}\n\\begin{document}\nx\n\\end{document}',
      }),
      'main.tex'
    )
    expect(notes).to.deep.equal([])
  })

  it('ignores an unclosed custom note command definition', async function () {
    const { notes } = await readNotes(
      files({
        'main.tex':
          '\\documentclass{article}\n\\newcommand{\\asha}[1]{\\todo{#1}\n\\begin{document}\n\\asha{x}\n\\end{document}',
      }),
      'main.tex'
    )
    expect(notes).to.deep.equal([])
  })

  it('knows commands of their own, and whose they are', async function () {
    const notes = (
      await readNotes(
        files({
          'main.tex':
            '\\documentclass{article}\n\\newcommand{\\asha}[1]{\\todo[color=red]{#1}}\n\\newcommand{\\rk}[2][]{\\todo[#1]{Ravi: #2}}\n\\begin{document}\n\\asha{units} \\rk{plot} \\todo[author=Meera]{text} \\todo{Anil: more}\n\\end{document}',
        }),
        'main.tex'
      )
    ).notes
    expect(notes.map(({ person, text }) => [person, text])).to.deep.equal([
      ['Asha', 'units'],
      ['Ravi', 'plot'],
      ['Meera', 'text'],
      ['Anil', 'more'],
    ])
  })

  it('reads 300 files quickly', async function () {
    const content: Record<string, string> = {}
    let main = ''
    for (let i = 0; i < 300; i++) {
      main += `\\input{c${i}}\n`
      content[`c${i}.tex`] =
        `\\section{S ${i}}\n% TODO: number ${i}\n` +
        'Words of text. '.repeat(90)
    }
    content['main.tex'] = inBody(main)
    const start = performance.now()
    expect(await read(content)).to.have.length(300)
    expect(performance.now() - start).to.be.below(4000)
  })
})

describe('ticking a note as done', function () {
  const after = async (body: string, index = 0) => {
    const text = inBody(body)
    const notes = await readBody(body)
    const next = apply(text, removalOf(notes[index], text, text))
    return next && next.slice(inBody('').indexOf('\n\n') + 1, -16)
  }

  it('takes out exactly the note', async function () {
    const cases: [string, string][] = [
      ['one\n% TODO x\ntwo', 'one\ntwo'],
      ['one\n\n  % TODO x\n\ntwo', 'one\n\ntwo'],
      ['one % TODO x\ntwo', 'one\ntwo'],
      ['one% TODO x\ntwo', 'one%\ntwo'],
      ['% keep this TODO x\ntwo', '% keep this\ntwo'],
      ['one \\todo{x} two', 'one two'],
      ['one\\todo{x} two', 'one two'],
      ['one. \\todo{x}\ntwo', 'one.\ntwo'],
      ['one\n\\todo[inline]{a\n  b}%\ntwo', 'one\ntwo'],
      ['one \\hl{two \\emph{three}} four', 'one two \\emph{three} four'],
      ['one\n\\missingfigure{x}\ntwo', 'one\ntwo'],
      ['\\item\\todo{x}First', '\\item First'],
      ['\\item\\hl{First} one', '\\item First one'],
      ['one \\\\\\todo{x}two', 'one \\\\two'],
    ]
    for (const [before, expected] of cases) {
      expect(await after(before), before).to.equal(expected)
    }
    expect(await after('TODO: write this')).to.equal(null)
  })

  it('takes both arguments of a command of the project', async function () {
    const text = inBody('one \\note{Asha}{check this} two').replace(
      '\\begin',
      '\\newcommand{\\note}[2]{\\todo[author=#1]{#2}}\n\\begin'
    )
    const [note] = await read({ 'main.tex': text })
    expect(note).to.include({ person: 'Asha', text: 'check this' })
    expect(apply(text, removalOf(note, text, text))).to.contain('\none two\n')
  })

  it('works at the very start and end of a file', async function () {
    const [note] = await read({ 'main.tex': inBody('x'), 'a.tex': '% TODO x' })
    expect(removalOf(note, '% TODO x', '% TODO x')).to.deep.equal({
      from: 0,
      to: 8,
      insert: '',
    })
    const text = 'one\n% TODO x'
    const [last] = await read({ 'main.tex': inBody('x'), 'a.tex': text })
    expect(apply(text, removalOf(last, text, text))).to.equal('one')
  })

  it('follows the note, and refuses when it has changed', async function () {
    const before = inBody('one\n% TODO x\ntwo')
    const [note] = await readBody('one\n% TODO x\ntwo')
    const typed = before.replace('one', 'one and more\nand more')
    expect(apply(typed, removalOf(note, before, typed))).to.equal(
      typed.replace('% TODO x\n', '')
    )
    for (const now of [
      before.replace('TODO x', 'TODO x and y'),
      before.replace('% TODO x\n', ''),
    ]) {
      expect(removalOf(note, before, now)).to.equal(null)
    }
  })
})

describe('adding a note', function () {
  it('writes one line', function () {
    expect(noteLine('TODO', ' Asha: ', ' add\n50% ')).to.equal(
      '% TODO Asha: add 50%'
    )
    expect(noteLine('NOTE', '', 'x')).to.equal('% NOTE: x')
  })

  it('goes above the line of the cursor', async function () {
    const text = inBody('  one\n  two')
    const at = text.indexOf('two')
    const next = apply(text, insertionOf(text, at, '% TODO: x'))!
    expect(next).to.equal(inBody('  one\n  % TODO: x\n  two'))
    expect((await read({ 'main.tex': next }))[0].text).to.equal('x')
  })

  it('stays out of code and inside the document', function () {
    const text = inBody(
      '\\begin{verbatim}\n\\begin{a}\n\\end{a}\nx\n\\end{verbatim}\ny'
    )
    expect(
      apply(text, insertionOf(text, text.indexOf('\\begin{a}'), '% TODO: x'))
    ).to.equal(text.replace('\ny', '\n% TODO: x\ny'))
    expect(apply(text, insertionOf(text, text.length, '% TODO: x'))).to.equal(
      text.replace('\\end{document}', '% TODO: x\n\\end{document}')
    )
    expect(apply('', insertionOf('', 0, '% TODO: x'))).to.equal('% TODO: x\n')
  })
})

describe('the list', function () {
  const notes = [
    { word: 'TODO', person: 'Asha', text: 'Add units', line: 3 },
    { word: 'FIXME', person: '', text: '', line: 9 },
  ].map(note => ({ ...note, path: 'a.tex', section: ['Start'] })) as Note[]

  it('is filtered by word and person', function () {
    expect(filterNotes(notes, 'asha UNITS')).to.have.length(1)
    expect(filterNotes(notes, 'fixme')).to.deep.equal([notes[1]])
    expect(filterNotes(notes, '', 'Asha')).to.deep.equal([notes[0]])
    expect(filterNotes(notes, 'nothing')).to.deep.equal([])
  })

  it('can be copied as text', function () {
    expect(
      listAsText(
        notes,
        'To do (2)',
        ({ section }) => section[0],
        line => `line ${line}`,
        'no words'
      )
    ).to.equal(
      'To do (2)\n\nStart\n[ ] TODO Asha: Add units (line 3)\n[ ] FIXME: no words (line 9)\n'
    )
  })
})
