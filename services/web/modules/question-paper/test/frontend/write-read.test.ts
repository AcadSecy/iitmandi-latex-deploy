import { expect } from 'chai'
import {
  newPaper,
  newPart,
  newSection,
  versionOf,
} from '../../frontend/js/paper'
import { isOwnPaper, readPaper } from '../../frontend/js/read-paper'
import { writePaper } from '../../frontend/js/write-paper'
import { isEmptyFile } from '../../frontend/js/empty-file'
import { options, question, samplePaper } from './sample-paper'

const again = (code: string) => writePaper(readPaper(code)!.paper).code

describe('question paper: LaTeX', function () {
  it('writes one version in plain commands of the exam class', function () {
    const { code, problems } = writePaper(samplePaper())
    expect(problems).to.deep.equal([])
    expect(code).to.match(/^\\documentclass\[11pt,a4paper,addpoints\]\{exam\}/)
    expect(code).to.include('\n% \\printanswers\n')
    expect(code).to.include(
      '\\question[1] The SI unit of force is\n\\begin{choices}\n  \\choice joule\n  \\CorrectChoice newton\n'
    )
    expect(code).to.include('\\question[1\\half] Which')
    expect(code).to.include('  \\part[\\half] Is it')
    expect(code).to.include(
      '  \\begin{solutionorlines}[3cm]\n    They are $1$ and $3$.\n\n    Both are real.\n  \\end{solutionorlines}'
    )
    expect(code).to.include('\\makeemptybox{5cm}')
    expect(code).to.include('\\newcommand{\\papermarks}{\\numpoints}')
    // without marks a [ in the text would be read as the marks
    expect(code).to.include('\\question{} [0, 1) is closed.')
    expect(code).not.to.include('ExplSyntax')
    expect(code).not.to.include('includegraphics')
    for (const line of code.split('\n')) expect(line.length).to.be.below(101)
  })

  it('has one switch for the solutions', function () {
    const paper = samplePaper()
    const copy = { ...paper, withSolutions: true }
    expect(writePaper(copy).code).to.equal(
      writePaper(paper).code.replace('% \\printanswers', '\\printanswers')
    )
  })

  it('has one letter for the version', function () {
    const paper = samplePaper({ versions: 4 })
    expect(writePaper({ ...paper, printed: 2 }).code).to.equal(
      writePaper(paper).code.replace(
        '\\newcommand{\\paperversion}{A}',
        '\\newcommand{\\paperversion}{C}'
      )
    )
  })

  it('writes the orders that the window shows', function () {
    const paper = samplePaper({ versions: 3 })
    const { code } = writePaper(paper)
    const [, orders] = /\\begin\{mixedquestions\}\{([^}]*)\}/.exec(code)!
    const first = versionOf(paper, 0)[0].questions.map(({ id }) => id)
    const second = versionOf(paper, 1)[0].questions.map(({ id }) => id)
    expect(orders).to.match(/^B = [1-5 ]+, C = [1-5 ]+$/)
    expect(orders.split(', ')[0]).to.equal(
      `B = ${second.map(id => first.indexOf(id) + 1).join(' ')}`
    )
  })

  for (const [name, more] of [
    ['one version', {}],
    ['solutions', { withSolutions: true }],
    ['four versions', { versions: 4, printed: 3 }],
    ['two versions', { versions: 2, printed: 1 }],
    ['questions that stay', { versions: 3, mixQuestions: false }],
    ['options that stay', { versions: 2, mixOptions: false }],
  ] as const) {
    it(`reads its own paper back: ${name}`, function () {
      const { code } = writePaper(samplePaper(more))
      const read = readPaper(code)!
      expect(read.lost).to.deep.equal([])
      expect(read.paper).to.include({ ...more })
      expect(writePaper(read.paper).code).to.equal(code)
    })
  }

  it('reads the fields back as they were typed', function () {
    const sample = samplePaper()
    const { paper } = readPaper(writePaper(sample).code)!
    expect(paper.heading).to.deep.equal(sample.heading)
    expect(
      paper.items.map(item =>
        item.type === 'section' ? item.title : item.kind
      )
    ).to.deep.equal(
      sample.items.map(item =>
        item.type === 'section' ? item.title : item.kind
      )
    )
    const parts = paper.items.flatMap(item =>
      item.type === 'question' ? item.parts : []
    )
    expect(parts.map(({ space }) => space)).to.deep.equal([
      { look: 'lines', cm: 3 },
      { look: 'box', cm: 2 },
    ])
    expect(parts[0].solution).to.equal(
      'They are $1$ and $3$.\n\nBoth are real.'
    )
  })

  it('keeps Hindi and sets up its font', function () {
    const paper = samplePaper({
      items: [question('open', 'भारत की राजधानी क्या है? 50% of "छात्र"')],
    })
    const { code } = writePaper(paper)
    expect(code).to.include('\\usepackage{polyglossia}')
    expect(code).to.include('\\texthindi{भारत की राजधानी क्या है}')
    expect(readPaper(code)!.lost).to.deep.equal([])
    expect(again(code)).to.equal(code)
  })

  it('reads a paper that somebody changed by hand', function () {
    const { code } = writePaper(samplePaper())
    const changed = code
      .replace('11pt,a4paper', '12pt,a4paper')
      .replace(
        '\\usepackage{amsmath',
        '\\usepackage{siunitx}\n\\newcommand{\\R}{\\mathbb{R}}\n\\usepackage{amsmath'
      )
      .replace(
        '\\choice watt',
        '\\choice watt % not this\n  \\choice kelvin\n  \\choice\n    a \\emph{longer}\n    one'
      )
      .replace('% \\printanswers', '\\printanswers')
    const { paper } = readPaper(changed)!
    expect(paper.classOptions).to.equal('12pt,a4paper,addpoints')
    expect(paper.withSolutions).to.equal(true)
    const rewritten = writePaper(paper).code
    expect(rewritten).to.include('\\usepackage{siunitx}')
    expect(rewritten).to.include('\\newcommand{\\R}{\\mathbb{R}}')
    expect(rewritten).to.include('\\choice kelvin')
    expect(rewritten).to.include('\\choice a \\emph{longer} one')
    expect(again(rewritten)).to.equal(rewritten)
  })

  it('names the lines that it would lose', function () {
    const { code } = writePaper(samplePaper())
    const changed = code.replace(
      '\\end{questions}',
      '\\end{questions}\n\\begin{center}\n  All the best!\n\\end{center}'
    )
    expect(readPaper(changed)!.lost).to.include('All the best!')
  })

  it('does not take other files for its own', function () {
    const { code } = writePaper(samplePaper())
    expect(isOwnPaper('\\documentclass{exam}\n\\begin{questions}')).to.equal(
      false
    )
    expect(readPaper('')).to.equal(null)
    expect(isOwnPaper(code.replace('{exam}', '{article}'))).to.equal(false)
  })

  it('names the field that cannot be written', function () {
    const choice = question('choice', 'ok', {
      options: options('costs $5', '*b'),
    })
    const part = { ...newPart('\\frac{1'), marks: 1 }
    const { problems } = writePaper({
      ...newPaper(),
      heading: { ...newPaper().heading, course: 'a $ b' },
      items: [choice, question('open', 'x', { parts: [part] })],
    })
    expect(problems).to.deep.equal([
      { id: 'heading', field: 'course', problem: 'dollar' },
      { id: choice.options[0].id, field: 'text', problem: 'dollar' },
      { id: part.id, field: 'text', problem: 'braces' },
    ])
  })

  it('allows program code only where LaTeX can have it', function () {
    const items = [
      question('open', 'Run\n\\begin{verbatim}\n  x = 1 % {\n\\end{verbatim}'),
      question('open', 'Second'),
    ]
    const one = writePaper({ ...newPaper(), items })
    expect(one.problems).to.deep.equal([])
    expect(one.code).to.include(
      '\\begin{verbatim}\n  x = 1 % {\n\\end{verbatim}'
    )
    expect(again(one.code)).to.equal(one.code)
    const mixed = writePaper({ ...newPaper(), versions: 2, items })
    expect(mixed.problems.map(({ problem }) => problem)).to.deep.equal([
      'verbatim',
    ])
  })

  it('leaves out of the heading what is empty', function () {
    const { code } = writePaper({
      ...newPaper(),
      items: [newSection('Part 1'), question('open', 'x', { marks: 0 })],
    })
    expect(code).not.to.match(/Date:|Time:|Maximum|papertitle|begin\{center\}/)
    expect(again(code)).to.equal(code)
  })

  it('reads a long paper without a long wait', function () {
    const items = Array.from({ length: 200 }, (_, i) =>
      question('choice', `Question ${i} about $x_{${i}}$`, {
        options: options('a', '*b', 'c', 'd'),
      })
    )
    const { code } = writePaper({ ...newPaper(), versions: 4, items })
    const start = performance.now()
    expect(readPaper(code)!.paper.items).to.have.length(200)
    expect(performance.now() - start).to.be.below(3000)
  })
})

describe('question paper: empty files', function () {
  const blank =
    '\\documentclass{article}\n\\usepackage{graphicx} % Required for inserting images\n\n\\title{quiz}\n\\author{A B}\n\\date{January 2027}\n\n\\begin{document}\n\n\\maketitle\n\n\\section{Introduction}\n\n\\end{document}\n'
  it('knows a file where nothing was written', function () {
    expect(isEmptyFile('')).to.equal(true)
    expect(isEmptyFile(' \n')).to.equal(true)
    expect(isEmptyFile(blank)).to.equal(true)
  })
  it('never takes a text for an empty file', function () {
    expect(isEmptyFile('Hello')).to.equal(false)
    expect(isEmptyFile('\\section{Introduction}')).to.equal(false)
    expect(isEmptyFile(blank.replace('\\maketitle', 'Hi'))).to.equal(false)
    expect(
      isEmptyFile(blank.replace('Required', 'My note: required'))
    ).to.equal(false)
    expect(
      isEmptyFile(blank.replace('\\title', '\\newcommand{\\x}{y}\n\\title'))
    ).to.equal(false)
  })

  const inText = (text: string) =>
    writePaper(
      samplePaper({
        items: [
          question('open', text, { space: { look: 'lines', cm: 3 } }),
          question('open', 'The last one'),
        ],
      })
    ).code

  it('reads back code, space and braces in the middle of a text', function () {
    for (const text of [
      'What does \\verb|printf("%d\\n", x);| print?',
      'Look at this.\n\n\\vspace{1cm}\n\nWhat do you see?',
      'The set {} is empty, {\\alpha} is not.',
      '\\begin{lstlisting}\na = 1 % 2\n\\end{lstlisting}\n$a$ is what?',
    ]) {
      const code = inText(text)
      const read = readPaper(code)!
      expect(read.lost).to.deep.equal([])
      expect(again(code)).to.equal(code)
    }
  })

  it('starts a new line after code', function () {
    expect(
      inText('\\begin{lstlisting}\na\n\\end{lstlisting}\n$a$ is what?')
    ).to.include('\\end{lstlisting}\n$a$ is')
  })

  it('names a lost line that is there in another place too', function () {
    const { code } = writePaper(
      samplePaper({
        items: [
          question('open', 'One\n\n\\newpage\n\nTwo'),
          question('choice', 'Pick', { options: options('a', '*b') }),
        ],
      })
    )
    expect(readPaper(code)!.lost).to.deep.equal([])
    const changed = code.replace('\\end{choices}', '\\end{choices}\n\\newpage')
    expect(readPaper(changed)!.lost).to.deep.equal(['\\newpage'])
  })

  it('names the questions when it can read none of them', function () {
    const { lost } = readPaper(
      inText('One').replaceAll('\\question', '\\titledquestion{Name}')
    )!
    expect(lost).to.include('\\titledquestion{Name}[2] One')
  })

  it('reads marks after a space', function () {
    const code = inText('One').replace(
      '\\question[2] One',
      '\\question [7] One'
    )
    expect(again(code)).to.include('\\question[7] One')
  })

  it('keeps the look of the marks that somebody chose', function () {
    const code = inText('One').replace(
      '\\pointsinrightmargin\n\\bracketedpoints',
      '\\pointsinmargin\n\\boxedpoints'
    )
    expect(readPaper(code)!.lost).to.deep.equal([])
    expect(again(code)).to.include('\\pointsinmargin')
    expect(again(code)).not.to.match(/pointsinrightmargin|bracketedpoints/)
  })

  it('leaves choices in a part out, and says so', function () {
    const code = inText('One').replace(
      'One\n',
      'One\n\\begin{parts}\n\\part[1] a\n\\begin{choices}\n\\choice p\n\\end{choices}\n\\end{parts}\n'
    )
    const { lost, paper } = readPaper(code)!
    expect(lost).to.include('\\choice p')
    const [first] = paper.items
    expect(first.type === 'question' && first.parts[0].space.look).to.equal(
      'none'
    )
  })
})
