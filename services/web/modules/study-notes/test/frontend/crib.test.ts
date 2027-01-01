import { expect } from 'chai'
import { readProject } from '../../../revision-cards/frontend/js/cards'
import {
  collectCrib,
  cribFile,
  CribOptions,
  CribTopic,
} from '../../frontend/js/crib'

const OPTIONS: CribOptions = {
  columns: 4,
  fontSize: 7,
  landscape: true,
  headings: true,
  title: 'Maths & more',
}
const TEXTS = {
  made: 'Made.',
  rules: 'Check.',
  kindName: (kind: string) => kind[0].toUpperCase() + kind.slice(1),
}
const notesOf = (body: string, preamble = '', more = {}) =>
  readProject(
    new Map([
      [
        'main.tex',
        `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`,
      ],
      ...Object.entries<string>(more),
    ]),
    'main.tex'
  )
const shape = (topics: CribTopic[]) =>
  topics.map(({ heading, items }) => [
    heading,
    ...items.map(({ kind, title, suggested }) =>
      `${suggested ? '+' : '-'} ${kind} ${title}`.trim()
    ),
  ])
const all = (topics: CribTopic[]) =>
  new Set(topics.flatMap(({ items }) => items.map(({ id }) => id)))

describe('course notes: the crib sheet', function () {
  it('collects statements and formulas in the order of the notes', function () {
    const topics = collectCrib(
      notesOf(
        '\\section{One \\& only}\n\\[ a = b + c \\]\n\\input{two}\n\\section{Three}\n\\begin{theorem}[Last]Short words.\\end{theorem}',
        '',
        {
          'two.tex':
            '\\section{Two}\n\\begin{definition}[Group]A set.\\end{definition}\n\\begin{example}[E]Not this.\\end{example}\n\\begin{theorem}\n\\[ E = mc^2 \\]\n\\end{theorem}\n\\[ x = y \\]',
        }
      )
    )
    expect(shape(topics)).to.deep.equal([
      ['One \\& only', '+ formula'],
      [
        'Two',
        '+ definition Group',
        // once in the theorem, and once by itself when it is asked for
        '+ theorem',
        '- formula',
        '+ formula',
      ],
      ['Three', '+ theorem Last'],
    ])
  })

  it('writes statements short, and only with words and formulas', function () {
    const [{ items }] = collectCrib(
      notesOf(
        [
          '\\begin{definition}[Space]\\label{d}A \\textbf{vector}~\\unknown{space} has 50\\% of',
          '\\begin{enumerate}\\item one \\cite{x} \\item $a \\in',
          ' \\R$\\end{enumerate} \\[ x = y \\] and \\[ \\sum_{i=1}^n x_i y_i = \\langle x, y \\rangle \\]',
          '\\includegraphics{a.png}\\end{definition}',
        ].join('\n')
      )
    )
    expect(items[0].pieces).to.deep.equal([
      {
        type: 'text',
        tex: 'A \\textbf{vector}~space has 50\\% of (1) one [x] (2) $a \\in \\R$ $x = y$ and',
      },
      {
        type: 'formula',
        tex: '\\sum_{i=1}^n x_i y_i = \\langle x, y \\rangle',
      },
    ])
  })

  it('writes the chosen ones as one page with the commands they need', function () {
    const notes = notesOf(
      '\\section{S}\\begin{theorem}All of $\\R$.\\end{theorem}\n\\[ \\Q = 1 \\]',
      '\\newcommand{\\R}{\\mathbb{R}}\n\\newcommand{\\Q}{\\mathbb{Q}}'
    )
    const topics = collectCrib(notes)
    const [theorem] = topics[0].items
    const file = cribFile(notes, topics, new Set([theorem.id]), OPTIONS, TEXTS)
    expect(file).to.match(
      /^% Made\.\n% Check\.\n\\documentclass\[10pt,a4paper,landscape\]\{article\}/
    )
    expect(file).to.include('\\newcommand{\\R}')
    expect(file).not.to.include('\\Q')
    expect(file).to.include('\\fontsize{7}{8.05}\\selectfont')
    expect(file.slice(file.indexOf('\\begin{multicols*}'))).to.equal(
      [
        '\\begin{multicols*}{4}',
        '{\\textbf{Maths \\& more}\\par}',
        '',
        '\\cribtopic{S}',
        '',
        '\\textbf{Theorem.}',
        'All of $\\R$.',
        '\\end{multicols*}',
        '\\end{document}',
        '',
      ].join('\n')
    )
  })

  it('follows the options', function () {
    const notes = notesOf('\\section{S}\\[ a = b \\]')
    const topics = collectCrib(notes)
    const file = cribFile(
      notes,
      topics,
      all(topics),
      {
        columns: 3,
        fontSize: 9,
        landscape: false,
        headings: false,
        title: 'गणित',
      },
      TEXTS
    )
    expect(file).to.include('\\documentclass[10pt,a4paper]{article}')
    expect(file).to.include('\\begin{multicols*}{3}\n\\cribformula{a = b}')
    expect(file).not.to.include('cribtopic')
  })

  it('has nothing for notes without statements and formulas', function () {
    expect(collectCrib(notesOf('Words.'))).to.deep.equal([])
  })
})
