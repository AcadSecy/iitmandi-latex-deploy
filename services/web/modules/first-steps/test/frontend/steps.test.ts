import { expect } from 'chai'
import {
  exampleChange,
  ExampleWords,
  isDone,
  readText,
  Step,
  STEPS,
} from '../../frontend/js/steps'

const WORDS: ExampleWords = {
  title: 'My first document',
  section: 'My first section',
  sectionText: 'Some words.',
  formula: 'Mass and energy:',
  items: ['One', 'Two'],
  equation: 'Equation',
  sectionName: 'Section',
  figure: 'Figure',
  table: 'Table',
  reference: 'shows it.',
  place: 'A place',
}

const BLANK = `\\documentclass{article}
\\usepackage{graphicx} % Required for inserting images

\\title{Look here}
\\author{Me}

\\begin{document}

\\maketitle

\\section{Introduction}

\\end{document}
`

const put = (step: Step, text: string, cursor = 0) => {
  const { changes, cursor: end } = exampleChange(step, text, cursor, WORDS)
  const [{ from, to, insert }] = changes
  expect(changes).to.have.length(1)
  return { text: text.slice(0, from) + insert + text.slice(to), cursor: end }
}
const done = (step: Step, before: string, now: string) =>
  isDone(step, readText(before), readText(now))

describe('first steps: the steps', function () {
  it('go from a blank project to a whole document, each one done', function () {
    let text = BLANK
    let cursor = BLANK.indexOf('here')
    for (const step of STEPS) {
      if (step === 'compile') continue
      expect(done(step, text, text), step).to.equal(false)
      const next = put(step, text, cursor)
      expect(done(step, text, next.text), step).to.equal(true)
      text = next.text
      cursor = next.cursor
    }
    expect(text).to.equal(`\\documentclass{article}
\\usepackage{graphicx} % Required for inserting images

\\title{My first document}
\\author{Me}

\\begin{document}

\\maketitle

\\section{Introduction}

\\section{My first section}
Some words.

Mass and energy:
\\begin{equation}
    E = mc^2
    \\label{eq:energy}
\\end{equation}

\\begin{itemize}
    \\item One
    \\item Two
\\end{itemize}

Equation~\\ref{eq:energy} shows it.

\\end{document}
`)
  })

  it('begin a document in an empty file', function () {
    const { text, cursor } = put('title', '\n')
    expect(text).to.match(/^\\documentclass\{article\}/)
    expect(text).to.include('\\title{My first document}')
    expect(text.slice(cursor)).to.equal('\n\\end{document}\n')
  })

  it('write a title where there is none', function () {
    const { text } = put(
      'title',
      '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n'
    )
    expect(text).to.include(
      '\\begin{document}\n\\title{My first document}\n\\maketitle\nHi'
    )
  })

  it('put the example at the cursor, outside formulas and lists', function () {
    const before =
      '\\documentclass{article}\n\\begin{document}\nOne.\n\nA $x + y$ formula.\n\nTwo.\n\\end{document}\n'
    const { text } = put('list', before, before.indexOf('+'))
    expect(text).to.match(/One\.\n\nA \$x \+ y\$/)
    expect(text).to.match(/\\end\{itemize\}[^]*Two\./)
  })

  it('are not done by comments, listings or half a word', function () {
    expect(done('section', BLANK, BLANK + '% \\section{Mine}')).to.equal(false)
    expect(
      done(
        'formula',
        BLANK,
        BLANK.replace(
          '\\end{d',
          '\\begin{verbatim}$a + b$\\end{verbatim}\\end{d'
        )
      )
    ).to.equal(false)
    const add = (code: string) => BLANK.replace('\\end{d', `${code}\n\\end{d`)
    expect(done('section', BLANK, add('\\section{}'))).to.equal(false)
    expect(done('section', BLANK, add('\\section{M}'))).to.equal(false)
    expect(done('section', BLANK, add('\\section{परिचय}'))).to.equal(true)
    expect(done('formula', BLANK, add('$$'))).to.equal(false)
    expect(done('formula', BLANK, add('It costs \\$5 or \\$6.'))).to.equal(
      false
    )
    expect(
      done('list', BLANK, add('\\begin{itemize}\n\\item \n\\end{itemize}'))
    ).to.equal(false)
    expect(done('list', BLANK, add('\\includegraphics{a.png}'))).to.equal(true)
    expect(done('reference', BLANK, add('\\ref{eq:none}'))).to.equal(false)
  })

  it('see a heading that was changed, and not one that was taken out', function () {
    expect(
      done('section', BLANK, BLANK.replace('Introduction', 'Why rivers bend'))
    ).to.equal(true)
    expect(
      done('section', BLANK, BLANK.replace('\\section{Introduction}', ''))
    ).to.equal(false)
  })

  it('give a new name to a second formula', function () {
    const once = put('formula', BLANK, BLANK.indexOf('\\end{d'))
    const twice = put('formula', once.text, once.cursor)
    expect(twice.text).to.include('\\label{eq:energy-2}')
  })

  it('make something to point to when nothing has a name', function () {
    const { text } = put('reference', BLANK, BLANK.indexOf('\\end{d'))
    expect(text).to.include(
      '\\section{A place}\n\\label{sec:place}\nSection~\\ref{sec:place} shows it.'
    )
  })

  it('read a long text quickly', function () {
    const text = BLANK.replace(
      '\\end{d',
      'Words and $x$ and \\emph{more} words.\n'.repeat(12000) + '\\end{d'
    )
    const start = performance.now()
    readText(text)
    expect(performance.now() - start).to.be.below(500)
  })

  it('handle many labels, refs and unclosed environments quickly', function () {
    const labels = Array.from(
      { length: 20_000 },
      (_, i) => `\\label{l${i}}`
    ).join('\n')
    const refs = Array.from({ length: 20_000 }, (_, i) => `\\ref{m${i}}`).join(
      '\n'
    )
    const start = performance.now()
    expect(
      readText(BLANK.replace('\\end{d', `${labels}\n${refs}\n\\end{d`))
        .references
    ).to.deep.equal([])
    readText(
      BLANK.replace('\\end{d', '\\begin{equation}\n'.repeat(30_000) + '\\end{d')
    )
    readText(
      BLANK.replace('\\end{d', '\\begin{itemize}\n'.repeat(30_000) + '\\end{d')
    )
    expect(performance.now() - start).to.be.below(1000)
  })
})
