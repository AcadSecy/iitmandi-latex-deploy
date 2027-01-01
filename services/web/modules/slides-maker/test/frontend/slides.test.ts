import { expect } from 'chai'
import { readReport, Report } from '../../frontend/js/report'
import {
  change,
  choose,
  chosenSlides,
  citedPapers,
  Deck,
  isFull,
  makeDeck,
  move,
  Slide,
  typedToLatex,
} from '../../frontend/js/deck'
import { slidesFile, THEMES } from '../../frontend/js/write-slides'
import { editableNames, editableText } from '../../frontend/js/editable-text'
import { files, MAIN, PATHS } from './report'

const everything = (deck: Deck): Deck => ({
  ...deck,
  slides: deck.slides.map(slide => ({ ...slide, on: true })),
})
const only = <K extends Slide['kind']>(deck: Deck, kind: K) =>
  deck.slides.filter(
    (slide): slide is Extract<Slide, { kind: K }> => slide.kind === kind
  )
const wrap = (body: string, preamble = '') =>
  new Map([
    [
      'main.tex',
      `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}`,
    ],
  ])
const read = async (
  sources: Map<string, string>,
  paths = [...sources.keys()]
) => (await readReport(sources, 'main.tex', paths, 'My project'))!
const options = { theme: 'simple', shape: '169' } as const

describe('slides: reading the report', function () {
  let report: Report
  let deck: Deck
  before(async function () {
    report = await read(files(), PATHS)
    deck = makeDeck(report)
  })

  it('reads title, authors and date', function () {
    expect(report.details).to.deep.equal({
      title: 'Slopes \\& Rain',
      author: 'Asha Verma \\and Rohan Thakur',
      institute: '',
      date: 'May 2026',
    })
  })

  it('follows \\include and keeps the order of the report', function () {
    expect(
      report.sections.map(({ plain, level, aside }) => [plain, level, aside])
    ).to.deep.equal([
      ['Acknowledgements', 1, true],
      ['Abstract', 2, false],
      ['Introduction', 1, false],
      ['Goals', 2, false],
      ['Results', 1, false],
      ['Parts', 1, true],
    ])
    expect(deck.groups).to.deep.equal(['Introduction', 'Results'])
  })

  it('takes whole sentences and writes out the citations', function () {
    const intro = only(deck, 'points').find(
      ({ title }) => title === 'Introduction'
    )!
    expect(intro.lines.map(({ tex }) => tex)).to.deep.equal([
      'Landslides close the roads every monsoon.',
      'They cost 50\\% of the budget (Rao and Sen, 2021).',
      'Rao and Sen (2021) show that rain is the \\alert{main cause}.',
      'This chapter is organised as follows.',
      'Figure~1.1 shows the sensor node on the slope.',
    ])
    // what only speaks of the text itself is left for the student to add
    expect(intro.lines.map(({ on }) => on)).to.deep.equal([
      true,
      true,
      true,
      false,
      true,
    ])
  })

  it('makes a slide of a list, with the words before it', function () {
    const [list] = only(deck, 'list')
    expect(list.lead?.tex).to.equal('The goals of this work are:')
    expect(list.lines.map(({ tex }) => tex)).to.deep.equal([
      'A sensor for less than \\SI{900}{INR}.',
      'A warning for $\\vect{x} \\in \\R$.',
    ])
  })

  it('makes a slide of every figure, and says which ones are lost', function () {
    const [node, flow] = only(deck, 'figure')
    expect(node.figure).to.deep.equal({
      pictures: [
        {
          path: 'node',
          file: 'figures/node.png',
          options: 'trim=1 2 3 4,clip',
          caption: '',
        },
      ],
      drawing: '',
      caption: 'The node on slope 7.',
    })
    expect(flow.figure.drawing).to.match(/^\\begin\{tikzpicture\}/)
    expect(flow.figure.drawing).not.to.match(/\n\s*\n/)
    expect(report.leftOut).to.deep.equal({
      pictures: 1,
      tables: 1,
      drawings: 0,
      code: 0,
    })
  })

  it('makes slides of tables that fit and of numbered equations', function () {
    const tables = only(deck, 'table')
    expect(tables).to.have.length(1)
    expect(tables[0].table.rows).to.deep.equal([
      ['Part', 'Price'],
      ['Box', '100'],
    ])
    expect(tables[0].table.caption).to.equal(
      'What it costs (Rao and Sen, 2021).'
    )
    const equations = only(deck, 'equation')
    expect(equations).to.have.length(1)
    expect(equations[0].equation.tex).to.equal('F = \\frac{c}{\\gamma z},')
    expect(equations[0].equation.lead?.tex).to.equal('The safety of a slope is')
    expect(equations[0].equation.after?.tex).to.equal(
      'where $c$ is the cohesion of the soil.'
    )
  })

  it('reads a report without a title command or headings', async function () {
    const plain = await read(
      wrap(
        'Water boils at a hundred degrees. It is hot then.',
        '\\newcommand{\\experimenttitle}{Boiling}\\newcommand{\\studentname}{Asha}'
      )
    )
    expect(plain.details.title).to.equal('Boiling')
    expect(plain.details.author).to.equal('Asha')
    expect(only(makeDeck(plain), 'points')).to.have.length(1)
    const none = await read(wrap('\\section{A}'))
    expect(none.details.title).to.equal('My project')
  })

  it('takes the names of papers from a thebibliography', async function () {
    const report = await read(
      wrap(
        "\\section{A}\nEarlier work was slow \\cite{h}. Others do not agree \\cite{x}.\n\\begin{thebibliography}{1}\\bibitem{h} S. Han, J. Pool, and K. Lee, ``Learning weights,'' 2015.\\bibitem{x} Website of the town.\\end{thebibliography}"
      )
    )
    const [slide] = only(makeDeck(report), 'points')
    expect(slide.lines.map(({ tex }) => tex)).to.deep.equal([
      'Earlier work was slow (Han et~al., 2015).',
      'Others do not agree.',
    ])
  })

  it('answers null without a main file, and survives broken LaTeX', async function () {
    expect(await readReport(new Map([['a.txt', 'x']]), null, [], 'x')).to.equal(
      null
    )
    for (const body of [
      '\\section{A',
      '\\section{A}\\begin{figure}\\includegraphics{a}',
      '\\section{A} $a {b',
      '\\begin{itemize}\\item',
      '\\section{}\\begin{equation}',
      '\\begin{table}\\begin{tabular}{l}a\\end{table}',
    ]) {
      const report = await read(wrap(body))
      slidesFile(everything(makeDeck(report)), report, options)
    }
  })

  it('takes tables and pictures outside a table or figure too', async function () {
    const report = await read(
      wrap(
        '\\section{A}\n\\begin{center}\\begin{tabular}{lr} A & B \\\\ 1 & 2 \\end{tabular}\\end{center}\n\\begin{tabular}{lr} C & D \\\\ 3 & 4 \\end{tabular}\n\\begin{center}\\includegraphics{p}\\end{center}\n\\begin{longtable}{l}' +
          'a \\\\ '.repeat(40) +
          '\\end{longtable}'
      ),
      ['main.tex', 'p.png']
    )
    expect(
      report.sections[0].items.map(item =>
        item.type === 'table' ? item.table.rows[0] : item.type
      )
    ).to.deep.equal([['A', 'B'], ['C', 'D'], 'figure'])
    expect(report.leftOut.tables).to.equal(1)
  })

  it('counts code, and never takes it for text', async function () {
    const report = await read(
      wrap(
        `\\section{Code}
The program is short.
\\begin{verbatim}
Enter the value of the first number.

It costs $5 and no more than that.
\\end{verbatim}
It runs well on every machine.
\\begin{lstlisting}[language=C]
// This adds two numbers, \\section{x}.
\\end{lstlisting}
\\lstinputlisting[caption={a}]{code/a.py}
\\inputminted{python}{b.py}
It also runs on a phone.
\\begin{algorithm}\\begin{algorithmic}\\State The sum of all the numbers.\\end{algorithmic}\\end{algorithm}
\\begin{figure}\\begin{minted}{c}
Now a very long line stands here.
\\end{minted}\\caption{Code.}\\end{figure}
\\begin{comment}
Nobody should read this one here.
\\end{comment}`
      )
    )
    expect(
      report.sections.flatMap(({ items }) =>
        items.flatMap(item =>
          item.type === 'text' ? item.points.map(({ tex }) => tex) : [item.type]
        )
      )
    ).to.deep.equal([
      'The program is short.',
      'It runs well on every machine.',
      'It also runs on a phone.',
    ])
    expect(report.leftOut.code).to.equal(6)
  })

  it('makes two slides of a figure with many pictures', async function () {
    const report = await read(
      wrap(
        `\\section{A}\\begin{figure}${Array.from({ length: 8 }, (_, i) => `\\includegraphics{p${i}}`).join('')}\\caption{C}\\end{figure}`
      ),
      ['main.tex', ...Array.from({ length: 8 }, (_, i) => `p${i}.png`)]
    )
    expect(
      only(makeDeck(report), 'figure').map(
        ({ figure }) => figure.pictures.length
      )
    ).to.deep.equal([6, 2])
  })

  it('names every paper, however many there are', async function () {
    const keys = Array.from({ length: 14 }, (_, i) => `k${i}`)
    const sources = wrap(
      `\\section{A}${keys.map(key => `\n\nThis is known since long~\\cite{${key}}.`).join('')}\\bibliography{r}`
    )
    sources.set(
      'r.bib',
      keys
        .map(
          key => `@book{${key}, author={Rao ${key}}, title={T}, year={2001}}`
        )
        .join('\n')
    )
    const report = await read(sources)
    const deck = makeDeck(report)
    for (const slide of only(deck, 'points')) {
      slide.lines = slide.lines.map(line => ({ ...line, on: true }))
    }
    const text = slidesFile(everything(deck), report, options)
    const count = citedPapers(everything(deck)).length
    expect(text.match(/\\emph\{T\}/g)).to.have.length(count)
  })

  it('reads a long thesis in good time', async function () {
    const sources = files()
    const text = `${sources.get('chapters/one.tex')}\n`
    for (let i = 0; i < 250; i++) sources.set(`chapters/c${i}.tex`, text)
    sources.set(
      'main.tex',
      MAIN.replace(
        '\\bibliography{refs}',
        Array.from({ length: 250 }, (_, i) => `\\include{chapters/c${i}}`).join(
          '\n'
        )
      )
    )
    const start = performance.now()
    const deck = makeDeck(await read(sources, PATHS))
    expect(performance.now() - start).to.be.lessThan(5000)
    expect(deck.slides.length).to.be.lessThan(160)
  })
})

describe('slides: choosing', function () {
  let deck: Deck
  before(async function () {
    deck = makeDeck(await read(files(), PATHS))
  })

  it('takes more slides for a longer talk', function () {
    const counts = ([5, 10, 15] as const).map(
      minutes => chosenSlides(choose(deck, minutes)).length
    )
    expect(counts[0]).to.be.lessThan(counts[1] + 1)
    expect(counts[0]).to.be.at.most(7)
    expect(counts[2]).to.be.at.least(counts[1])
  })

  it('never ticks what nobody shows', function () {
    const chosen = chosenSlides(choose(deck, 15)).map(({ title }) => title)
    expect(chosen).not.to.include('Acknowledgements')
    expect(chosen).not.to.include('Parts')
    expect(chosen).to.include('Introduction')
    expect(chosen).to.include('Results')
  })

  it('moves and changes slides', function () {
    const ids = deck.slides.map(({ id }) => id)
    const moved = move(deck, ids[2], 4).slides.map(({ id }) => id)
    expect(moved.slice(2, 5)).to.deep.equal([ids[3], ids[4], ids[2]])
    expect(move(deck, ids[0], -3)).to.equal(deck)
    const changed = change(deck, ids[2], slide => ({ ...slide, title: 'New' }))
    expect(changed.slides[2].title).to.equal('New')
    expect(deck.slides[2].title).not.to.equal('New')
  })

  it('shows the references only for papers that are named', function () {
    expect(citedPapers(choose(deck, 10))).to.deep.equal(['rao'])
    const none = {
      ...deck,
      slides: deck.slides.map(slide => ({
        ...slide,
        on: slide.kind === 'title' || slide.kind === 'references',
      })),
    }
    expect(chosenSlides(none).map(({ kind }) => kind)).to.deep.equal(['title'])
  })

  it('knows a slide that is too full', function () {
    const line = {
      tex: 'x',
      plain: 'word '.repeat(40),
      cites: [],
      refers: false,
      on: true,
    }
    const slide = (count: number) =>
      ({
        ...deck.slides[0],
        kind: 'points',
        lines: Array.from({ length: count }, () => line),
      }) as Slide
    expect(isFull(slide(3))).to.equal(false)
    expect(isFull(slide(6))).to.equal(true)
  })

  it('reads what somebody types as words, with formulas', function () {
    expect(typedToLatex('50% of A & B_1 {x} ~ \\')).to.equal(
      '50\\% of A \\& B\\_1 \\{x\\} \\textasciitilde{} \\textbackslash{}'
    )
    expect(typedToLatex('The gain $G_1$ & more')).to.equal(
      'The gain $G_1$ \\& more'
    )
    expect(typedToLatex('It costs $5')).to.equal('It costs \\$5')
    expect(typedToLatex('a $\\frac{1$ b')).to.equal(null)
    expect(typedToLatex('$a$ $b')).to.equal(null)
    expect(editableText('The \\emph{gain} $G_1$ \\& more', [])).to.equal(
      'The gain $G_1$ & more'
    )
    expect(editableNames('A B (1)\\\\ C D \\and E', [])).to.equal(
      'A B (1)\nC D\nE'
    )
  })
})

describe('slides: the file', function () {
  let report: Report
  let code: string
  before(async function () {
    report = await read(files(), PATHS)
    code = slidesFile(everything(makeDeck(report)), report, options)
  })

  it('loads what the slides use, and nothing else', function () {
    const preamble = code.slice(0, code.indexOf('\\begin{document}'))
    expect(preamble).to.include(
      '\\documentclass[aspectratio=169,11pt,xcolor={table}]{beamer}'
    )
    for (const line of [
      '\\usepackage{booktabs}',
      '\\usepackage{siunitx}',
      '\\usepackage{tikz}',
      '\\usetikzlibrary{arrows.meta}',
      '\\graphicspath{{figures/}}',
      '\\newcommand{\\R}{\\mathbb{R}}',
      '\\newcommand{\\vect}[1]{\\mathbf{#1}}',
      '\\definecolor{brand}{HTML}{AA3311}',
    ]) {
      expect(preamble).to.include(line)
    }
    expect(preamble).not.to.match(/geometry|enumitem|natbib|unused|\{other\}/)
  })

  it('gives commands another name that beamer has already', function () {
    expect(code).to.include('\\newcommand{\\reportalert}[1]')
    expect(code).to.include('\\reportalert{main cause}')
    expect(code).not.to.match(/\\alert/)
  })

  it('has no labels, references or citations left', function () {
    expect(code).not.to.match(
      /\\(?:label|ref|eqref|cite[a-z]*|footnote|thanks|include|input)(?![a-zA-Z])/
    )
    expect(code).to.include(
      '\\item Rao and Sen (2021), \\emph{Rain \\& Roads}.'
    )
  })

  it('opens each chapter once, in the order of the slides', function () {
    expect(code.match(/\\section\{[^}]*\}/g)).to.deep.equal([
      '\\section{Introduction}',
      '\\section{Results}',
    ])
    expect(code).to.include('\\tableofcontents')
  })

  it('writes figures, tables and formulas that compile', function () {
    expect(code).to.include(
      '\\includegraphics[width=0.9\\textwidth, height=0.64\\textheight, keepaspectratio, trim=1 2 3 4,clip]{node}'
    )
    expect(code).to.include('\\begin{frame}[fragile]{Results}')
    expect(code).to.include('\\begin{equation*}')
    expect(code.match(/\\begin\{/g)).to.have.length(
      code.match(/\\end\{/g)!.length
    )
  })

  it('leaves the look of headings and line breaks to beamer', async function () {
    const sources = wrap(
      '\\section{One}\nThe \\own{} sentence of this text is here.',
      '\\usepackage{mine}\\title{A\\\\ B}\\newcommand{\\own}{own}'
    )
    sources.set(
      'mine.sty',
      '\\renewcommand{\\section}[1]{#1}\\pdfstringdefDisableCommands{\\def\\\\{, }}'
    )
    const report = await read(sources)
    const text = slidesFile(everything(makeDeck(report)), report, options)
    expect(text).to.include('\\newcommand{\\own}{own}')
    expect(text).not.to.match(/\\renewcommand|\\def/)
  })

  it('keeps the lines short', function () {
    const long = code.split('\n').filter(line => line.length > 125)
    expect(long).to.deep.equal([])
  })

  it('has a shape and a theme', function () {
    for (const theme of THEMES) {
      const text = slidesFile(makeDeck(report), report, { theme, shape: '43' })
      expect(text).to.match(/\\documentclass\[11pt/)
      if (theme === 'metropolis') {
        expect(text).to.include('\\usetheme{metropolis}')
      }
    }
  })

  const fileOf = async (body: string, preamble = '') => {
    const report = await read(wrap(body, preamble))
    return slidesFile(everything(makeDeck(report)), report, options)
  }

  it('compiles with words that TeX would take for something else', async function () {
    const text = await fileOf(
      '\\section{My file_name}\nThe file_name stands here now. A\\_b is fine too, and $a_1$ as well.\n\\begin{itemize}\\item {} [old] words\\item {}<5 volts\\end{itemize}'
    )
    expect(text).to.include('{My file\\_name}')
    expect(text).not.to.include('file_name')
    expect(text).to.include('A\\_b is fine too, and $a_1$ as well.')
    expect(text).to.include('\\item {}[old] words')
    expect(text).to.include('\\item {}<5 volts')
  })

  it('takes styles of drawings along, also the old ones', async function () {
    const text = await fileOf(
      '\\section{A}\\begin{figure}\\begin{tikzpicture}\\node[box] {a};\\end{tikzpicture}\\end{figure}',
      '\\usepackage{tikz}\\tikzstyle{box} = [draw, fill={red!20}]\n\\tikzset{pin/.style={text=#1}}\\newcommand{\\x}[1]{\\tikzset{fill=#1}}'
    )
    expect(text).to.include('\\tikzstyle{box} = [draw, fill={red!20}]')
    expect(text).to.include('\\tikzset{pin/.style={text=#1}}')
    expect(text).not.to.include('\\tikzset{fill')
  })

  it('loads the packages for lines in tables', async function () {
    const text = await fileOf(
      '\\section{A}\\begin{tabular}{l:l} a & b \\\\ \\hdashline c & d \\\\ \\hhline{--} e & f \\\\ \\specialrule{1pt}{1pt}{1pt}\\end{tabular}\n\\begin{longtable}{ll}\\caption{L}\\label{l}\\\\ A & B \\\\ 1 & 2 \\end{longtable}',
      '\\usepackage{arydshln,hhline,booktabs,longtable}'
    )
    for (const name of ['arydshln', 'hhline', 'booktabs']) {
      expect(text).to.include(`\\usepackage{${name}}`)
    }
    expect(text).to.match(/\\begin\{tabular\}\{ll\}\s+A & B/)
  })

  it('has no numbers in front of the authors', async function () {
    const report = await read(
      wrap(
        'x',
        '\\author{\\IEEEauthorblockN{1\\textsuperscript{st} Asha Verma}\\IEEEauthorblockA{City} \\and \\IEEEauthorblockN{2\\textsuperscript{nd} R. Rao}}'
      )
    )
    expect(report.details.author).to.equal('Asha Verma \\and R. Rao')
  })

  it('keeps Hindi words in their font', async function () {
    const text = await fileOf(
      '\\section{A \\texthindi{परिणाम}}\nThe river is \\texthindi{ब्यास} here.',
      '\\usepackage{polyglossia}\\setotherlanguage{hindi}\\newfontfamily\\devanagarifont{Noto Sans Devanagari}'
    )
    expect(text).to.include('\\begin{frame}{A \\texthindi{परिणाम}}')
    expect(text).to.include('\\item The river is \\texthindi{ब्यास} here.')
    expect(text).to.include('\\newfontfamily\\devanagarifont')
  })

  it('takes the fonts for Hindi from the report', async function () {
    const hindi = await read(
      wrap(
        '\\section{परिचय}\nहर साल सड़कें कई हफ्तों तक बंद रहती हैं।',
        '\\usepackage{fontspec}\n\\usepackage{polyglossia}\n\\setmainlanguage{hindi}\n\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}\n\\title{भूस्खलन}'
      )
    )
    const text = slidesFile(makeDeck(hindi), hindi, {
      ...options,
      compiler: 'xelatex',
    })
    expect(text).to.include(
      '\\newfontfamily\\devanagarifont[Script=Devanagari]{Noto Serif Devanagari}'
    )
    expect(text).to.include('\\begin{frame}{रूपरेखा}')
    expect(text).not.to.include('fontenc')
  })

  it('masks LVerbatim, keeps captions out of adjustbox, and drops lstinline in equations and theorems', async function () {
    const report = await read(
      wrap(
        [
          '\\section{Code}',
          '\\begin{LVerbatim}',
          '\\end{document}',
          '\\end{LVerbatim}',
          '\\begin{figure}',
          '\\tikzset{box/.style={draw}}',
          '\\centering',
          '\\caption{Diagram}',
          '\\begin{tikzpicture}\\matrix{a & b \\\\};\\end{tikzpicture}',
          '\\end{figure}',
          '\\begin{equation}',
          '\\lstinline|x| + y = z',
          '\\end{equation}',
          '\\begin{theorem}',
          'Value is \\lstinline|x|.',
          '\\end{theorem}',
          '\\section{Conclusion}',
          'We conclude that this method improves accuracy by 15 percent.',
        ].join('\n'),
        '\\usepackage{tikz}\\newtheorem{theorem}{Theorem}'
      )
    )
    const text = slidesFile(everything(makeDeck(report)), report, options)
    expect(text).to.include('Conclusion')
    expect(text).not.to.include('\\lstinline')
    expect(text).not.to.match(
      /\\begin\{adjustbox\}[^]*\\caption\{Diagram\}[^]*\\end\{adjustbox\}/
    )
    expect(text).to.include('\\tikzset{box/.style={draw}}')
    expect(text).to.include('\\caption{Diagram}')
  })
})
