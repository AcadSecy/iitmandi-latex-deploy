import { expect } from 'chai'
import {
  Blank,
  blanksFile,
  findBlanks,
  partsOf,
  wholeNotes,
  WholeNotes,
} from '../../frontend/js/blanks'

const WORDS = { answers: 'Answers', made: 'Made.', show: 'Show with' }
const notesOf = (
  body: string,
  preamble = '\\documentclass{article}\n\\newtheorem{definition}{Definition}\n',
  more: Record<string, string> = {}
) =>
  wholeNotes(
    new Map([
      ['main.tex', `${preamble}\\begin{document}\n${body}\n\\end{document}\n`],
      ...Object.entries(more),
    ]),
    'main.tex'
  )!
const answers = (blanks: Blank[]) => blanks.map(({ answer }) => answer)
const bodyOf = (file: string) =>
  file.slice(file.indexOf('stick out') + 10, file.indexOf('\\end{document}'))
const make = (notes: WholeNotes, blanks = findBlanks(notes)) =>
  bodyOf(blanksFile(notes, blanks, null, WORDS))

describe('course notes: notes with blanks', function () {
  it('puts the files of the notes in their places, as they are', function () {
    const notes = notesOf(
      'A.\n\\input{lec/one} % first\n% \\input{lec/two}\n\\input{missing}',
      undefined,
      { 'lec/one.tex': 'One % kept\n\\input{lec/one}\n' }
    )
    expect(notes.body).to.equal(
      '\nA.\nOne % kept\n\\input{lec/one} % first\n% \\input{lec/two}\n\\input{missing}\n'
    )
  })

  it('finds words, names and the right sides of formulas', function () {
    const blanks = findBlanks(
      notesOf(
        [
          '\\section{\\emph{Not} here}',
          '\\begin{definition}[Group]',
          'A \\emph{group} is a set with an \\textbf{associative} product.',
          '\\end{definition}',
          'For $x$, {\\bf not} $a = b + c$.',
          '\\begin{align} f(x) &= x^2 + 1, \\label{f} \\\\',
          ' &\\le \\left( a = b \\right)^2. \\nonumber \\end{align}',
          '\\[ \\begin{split} E &= mc^2 \\\\ p &= 0 \\end{split} \\]',
          '\\begin{description}\\item[Ring] Two operations.\\end{description}',
        ].join('\n')
      )
    )
    expect(
      blanks.map(({ kind, answer, suggested }) => [kind, answer, suggested])
    ).to.deep.equal([
      ['term', 'Group', true],
      ['word', 'associative', true],
      ['word', 'not', false],
      ['formula', 'b + c', false],
      ['formula', 'x^2 + 1', false],
      ['formula', '\\left( a = b \\right)^2', false],
      ['formula', 'mc^2', false],
      ['formula', '0', false],
      ['term', 'Ring', true],
    ])
    // the word in the definition goes with its name
    expect(blanks[0].ranges).to.have.length(2)
    expect(blanks[1].before.trim()).to.match(/is a set with an$/)
    expect(blanks[1].after.trim()).to.equal('product.')
    expect(blanks[4].before).to.equal('f(x) =')
  })

  it('leaves comments, code, drawings, captions and labels alone', function () {
    expect(
      findBlanks(
        notesOf(
          [
            '% \\emph{comment}',
            '\\begin{verbatim}\\emph{code} $a = bcd$\\end{verbatim} \\verb|\\emph{verb}|',
            '\\begin{tikzpicture}\\node {\\emph{drawing} $a = bcd$};\\end{tikzpicture}',
            '\\begin{figure}\\caption{\\emph{caption}}\\end{figure}',
            '\\footnote{\\emph{note}} It costs \\$5 = \\$5.',
            '\\emph{with \\cite{a}} \\emph{two\n\nparagraphs}',
          ].join('\n')
        )
      )
    ).to.deep.equal([])
  })

  it('knows the commands of the project for new words', function () {
    expect(
      answers(
        findBlanks(
          notesOf(
            'A \\idea{field} here.',
            '\\documentclass{article}\n\\newcommand{\\idea}[1]{\\textbf{#1}}\n'
          )
        )
      )
    ).to.deep.equal(['field'])
  })

  it('takes whole matrices and cases, and nothing half', function () {
    const sides = (math: string) => answers(findBlanks(notesOf(math)))
    expect(
      sides('\\[ A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}. \\]')
    ).to.deep.equal(['\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}'])
    expect(
      sides(
        '\\[ |x| = \\left\\{ \\begin{array}{ll} x & x > 0 \\\\ -x \\end{array} \\right. \\]'
      )
    ).to.deep.equal([
      '\\left\\{ \\begin{array}{ll} x & x > 0 \\\\ -x \\end{array} \\right.',
    ])
    expect(sides('\\[ \\sum_{i=1}^n i \\]')).to.deep.equal([])
    expect(sides('\\begin{eqnarray} a &=& bc \\end{eqnarray}')).to.deep.equal([
      'bc',
    ])
    expect(sides('\\begin{equation} a = b')).to.deep.equal([])
  })

  it('writes the lines and the answers with the same numbers', function () {
    const notes = notesOf(
      'A \\emph{group} and a \\textbf{ring of sets}.\n\\[ a = b \\]\n\\bibliography{x}'
    )
    expect(make(notes)).to.equal(
      [
        'A \\blank{1}{\\emph{group}} and a \\blank{2}{\\textbf{ring of sets}}.',
        '\\[ a = \\blank{3}{b} \\]',
        '',
        '\\clearpage',
        '\\section*{Answers}',
        '\\begin{enumerate}',
        '  \\item group',
        '  \\item ring of sets',
        '  \\item $b$',
        '\\end{enumerate}',
        '',
        '\\bibliography{x}',
        '',
        '',
      ].join('\n')
    )
  })

  it('leaves out only what is chosen', function () {
    const notes = notesOf('\\emph{One} and \\emph{two}.')
    const text = make(notes, findBlanks(notes).slice(1))
    expect(text).to.include('\\emph{One} and \\blank{1}{\\emph{two}}.')
    expect(make(notes, [])).not.to.include('Answers')
  })

  it('does not take the name of a command of the project', function () {
    const notes = notesOf(
      '\\emph{word}',
      '\\documentclass{article}\n\\newcommand{\\blank}{x}\n'
    )
    expect(make(notes)).to.include('\\notesblank{1}{\\emph{word}}')
  })

  it('makes a file of one section, with the commands before it', function () {
    const notes = notesOf(
      '\\maketitle\n\\section{One}\n\\newcommand{\\R}{\\mathbb{R}}\\emph{first}\n\\section{Two}\n\\emph{second}\n\\appendix'
    )
    const parts = partsOf(notes)
    expect(parts.map(({ title }) => title)).to.deep.equal(['One', 'Two'])
    const file = blanksFile(notes, findBlanks(notes), parts[1], WORDS)
    expect(file).to.include('\\newcommand{\\R}{\\mathbb{R}}')
    expect(bodyOf(file)).to.match(
      /^\\section\{Two\}\n\\blank\{1\}\{\\emph\{second\}\}\n\n\\clearpage/
    )
  })

  it('makes a file of a chapter in the appendix too', function () {
    const notes = notesOf(
      '\\section{One}\n\\emph{first}\n\\appendix\n\\section{Two}\n\\emph{second}\n\\bibliography{x}'
    )
    const [, two] = partsOf(notes)
    expect(notes.body.slice(two.from, two.to)).to.equal(
      '\\section{Two}\n\\emph{second}\n'
    )
  })

  it('keeps the & of a matrix in braces while TeX chooses', function () {
    const notes = notesOf(
      '\\begin{align} A &= \\begin{pmatrix} 1 & 2 \\end{pmatrix} \\end{align}'
    )
    const file = blanksFile(notes, findBlanks(notes), null, WORDS)
    // an & between \\if and \\fi would end the cell of the align
    expect(file).to.include('\\expandafter\\@secondoftwo\\fi{#2}{%')
    expect(file).not.to.match(/\\if\w+ ?#2/)
  })

  it('does not read a [ in an answer as the sign of its item', function () {
    expect(make(notesOf('\\textbf{[0, 1] is closed} here.'))).to.include(
      '  \\item {}[0, 1] is closed'
    )
  })

  it('sets the answers of slides on a slide', function () {
    const notes = notesOf(
      '\\begin{frame}{A}\\alert<2>{entropy}\\end{frame}',
      '\\documentclass{beamer}\n'
    )
    expect(make(notes)).to.include(
      '\\blank{1}{\\alert<2>{entropy}}\\end{frame}'
    )
    expect(make(notes)).to.include('\\begin{frame}[allowframebreaks]{Answers}')
  })

  it('is nothing without a main file', function () {
    expect(wholeNotes(new Map([['a.tex', 'Hi']]), 'a.tex')).to.equal(null)
  })

  it('reads long notes quickly', function () {
    const notes = notesOf(
      '\\section{S}\nA \\emph{word} and $a = b + c$ here.\n\\[ x = y + z \\]\n\n'.repeat(
        3000
      )
    )
    const start = performance.now()
    expect(findBlanks(notes)).to.have.length(9000)
    expect(performance.now() - start).to.be.below(4000)
  })
})
