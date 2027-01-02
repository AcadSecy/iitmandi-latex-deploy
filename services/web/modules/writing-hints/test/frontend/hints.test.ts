import { expect } from 'chai'
import { documentFiles, findHints, Hint, Kind } from '../../frontend/js/hints'
import { changed } from '../../frontend/js/apply-hint'
import { isEnglish, pieces, readProse } from '../../frontend/js/prose'

const wrap = (body: string, preamble = '') =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`

const hintsOf = (body: string, kind?: Kind, preamble = '') =>
  findHints([{ path: 'main.tex', text: wrap(body, preamble) }]).then(hints =>
    hints.filter(hint => !kind || hint.kind === kind)
  )
const pairs = (hints: Hint[]) => hints.map(hint => [hint.text, changed(hint)])

describe('writing hints: what is found', function () {
  it('finds repeated words, also over a line break', async function () {
    const hints = await hintsOf(
      'It reads the the value.\nWe went to\nto the lab. The The cat.',
      'doubled'
    )
    expect(pairs(hints)).to.deep.equal([
      ['the the', 'the'],
      ['to\nto', 'to'],
      ['The The', 'The'],
    ])
    expect(hints.map(({ line }) => line)).to.deep.equal([4, 5, 6])
  })

  it('leaves repetitions alone that are meant', async function () {
    const quiet = [
      'He said that that was true, and we had had no time.',
      'A log log plot in Baden Baden.',
      'the \\emph{the} word, the $x$ the, the. The',
      'the\\footnote{A note.} the',
      'the % the\n% the the\nend',
      '\\verb|the the| and \\texttt{the the} and \\begin{verbatim}\nthe the\n\\end{verbatim}',
      '\\begin{tabular}{ll} no & yes yes \\\\ the the \\end{tabular}',
      'the\n\nthe',
      'This is \\item is',
    ]
    for (const text of quiet) {
      expect(pairs(await hintsOf(text, 'doubled')), text).to.deep.equal([])
    }
  })

  it('counts the words of a sentence, a formula as one', async function () {
    const words = (n: number) =>
      Array.from({ length: n }, (_, i) => (i % 2 ? 'the' : 'cat')).join(' ')
    const [hint, ...others] = await hintsOf(
      `Short one. The ${words(38)} is $a + b + c$ here. A ${words(35)} e.g. Dr. Rao.`,
      'long'
    )
    expect(others).to.deep.equal([])
    expect(hint.words).to.equal(42)
    expect(hint.text).to.match(/^The cat/)
    expect(hint.edits).to.deep.equal([])
    expect(
      await hintsOf(`${words(60)}\n\n${words(30)}.`, 'long')
    ).to.have.length(0)
  })

  it('shortens phrases and keeps the capital', async function () {
    const hints = await hintsOf(
      'In order to win, we ran. It is important to note that the sensor is able to sleep. A large number of the cells died, a large number of cells lived. We stopped due to the\nfact that it rained.',
      'filler'
    )
    expect(pairs(hints)).to.deep.equal([
      ['In order to', 'To'],
      ['It is important to note that t', 'T'],
      ['is able to', 'can'],
      ['A large number of', 'Many of'],
      ['a large number of', 'many'],
      ['due to the\nfact that', 'because'],
    ])
    expect(
      await hintsOf('It is important to note that $x$ is small.', 'filler')
    ).to.have.length(0)
  })

  it('finds the spelling that is used less', async function () {
    const hints = await hintsOf(
      'The colour and the behaviour. Its Color is red. We analyzed it. The Department of Defense.',
      'spelling'
    )
    expect(pairs(hints)).to.deep.equal([['analyzed', 'analysed']])
    expect(
      pairs(
        await hintsOf(
          'The color of the center. We labeled it. Our neighbour came. We organised it.',
          'spelling'
        )
      )
    ).to.deep.equal([
      ['neighbour', 'neighbor'],
      ['organised', 'organized'],
    ])
  })

  it('accepts colour with organize, as some British texts have it', async function () {
    expect(
      await hintsOf('The colour was optimized and organized.', 'spelling')
    ).to.have.length(0)
    expect(
      pairs(
        await hintsOf(
          'We optimise, organise and normalize. The analyses are in the centre.',
          'spelling'
        )
      )
    ).to.deep.equal([['normalize', 'normalise']])
  })

  it('looks for both spellings in all files of the document', async function () {
    const files = [
      { path: 'main.tex', text: wrap('\\input{a} The colour, the colour.') },
      { path: 'a.tex', text: 'The color is red.' },
    ]
    const hints = await findHints(files)
    expect(hints.map(({ path, line }) => [path, line])).to.deep.equal([
      ['a.tex', 1],
    ])
  })

  it('compares terms with and without a hyphen', async function () {
    expect(
      pairs(
        await hintsOf(
          'A low-pass filter is a filter. This low pass filter works. Pre-processing helps. The preprocessing and preprocessing.',
          'hyphen'
        )
      )
    ).to.deep.equal([
      ['low pass', 'low-pass'],
      ['Pre-processing', 'Preprocessing'],
    ])
  })

  it('knows that a hyphen depends on the place', async function () {
    for (const text of [
      'A real-time system works in real time.',
      'This is a first-order model. To first order the model is linear.',
      'We re-form the sheet. We reform the law.',
      'A state-of-the-art method is the state of the art.',
      'The one-column mode is called onecolumn.',
    ]) {
      expect(pairs(await hintsOf(text, 'hyphen')), text).to.deep.equal([])
    }
  })

  it('compares Fig. and Figure in the middle of sentences only', async function () {
    expect(
      pairs(
        await hintsOf(
          'We see in Figure~\\ref{a} and Figure 2 what Fig.~\\ref{b} shows. Figs.~\\ref{c} start it.',
          'figure'
        )
      )
    ).to.deep.equal([['Fig.', 'Figure']])
    expect(
      await hintsOf(
        'Figure~\\ref{a} shows it, as in Fig.~\\ref{b}. It grows (see Figure 3).',
        'figure'
      )
    ).to.have.length(0)
  })

  it('turns straight quotes into LaTeX quotes, in pairs', async function () {
    expect(
      pairs(await hintsOf('The "best" one ("second best").', 'quotes'))
    ).to.deep.equal([
      ['"best"', "``best''"],
      ['"second best"', "``second best''"],
    ])
    for (const text of [
      'A 12" disk and a 5" disk.',
      'One " alone.',
      "The ``best'' one.",
      'Sch\\"on and sch\\"oner.',
      '\\lstinline|print("a")| and \\verb+"b"+',
    ]) {
      expect(await hintsOf(text, 'quotes'), text).to.have.length(0)
    }
    expect(
      await hintsOf('Die "best" one.', 'quotes', '\\usepackage[ngerman]{babel}')
    ).to.have.length(0)
  })

  it('finds missing spaces before units, citations and numbers', async function () {
    expect(
      pairs(
        await hintsOf(
          'It weighs 5kg at 2.4GHz, as Rao said\\cite{rao}. See Figure\\ref{a} and Eq.\\eqref{b}.',
          'spacing'
        )
      )
    ).to.deep.equal([
      ['5kg', '5~kg'],
      ['2.4GHz', '2.4~GHz'],
      ['said\\cite{rao}', 'said~\\cite{rao}'],
      ['Figure\\ref{a}', 'Figure~\\ref{a}'],
      ['Eq.\\eqref{b}', 'Eq.~\\eqref{b}'],
    ])
  })

  it('leaves names, citations above the line and commands alone', async function () {
    for (const text of [
      'In the 1980s a 3D model with 4G and the MP3 and the M5kg part.',
      'It works~\\cite{a}, (\\cite{b}), and\n\\cite{c}. See~\\ref{d}, S\\ref{e}, 3\\ref{f}.',
      'The width \\hspace{5mm} and \\SI{5}{kg} and $5kg$.',
      'the note\\footcite{a} and \\see\\cite{b}',
    ]) {
      expect(pairs(await hintsOf(text, 'spacing')), text).to.deep.equal([])
    }
    expect(
      await hintsOf(
        'It is so\\cite{a}.',
        'spacing',
        '\\usepackage[super]{natbib}'
      )
    ).to.have.length(0)
  })

  it('keeps the space after the three dots', async function () {
    expect(
      pairs(await hintsOf('One, two, ... and so on... Well ....', 'dots'))
    ).to.deep.equal([
      ['...', '\\dots{}'],
      ['...', '\\dots{}'],
    ])
    expect(pairs(await hintsOf('Yes (...).', 'dots'))).to.deep.equal([
      ['...', '\\dots'],
    ])
    expect(
      await hintsOf('$a, ..., b$ and \\dots{} here', 'dots')
    ).to.have.length(0)
  })

  it('leaves kinds out that are switched off', async function () {
    const texts = [
      { path: 'main.tex', text: wrap('The the cat... In order to.') },
    ]
    const hints = await findHints(texts, new Set<Kind>(['filler', 'dots']))
    expect(hints.map(({ kind }) => kind)).to.deep.equal(['doubled'])
  })
})

describe('writing hints: what is read', function () {
  it('blanks a comment after a line break command', function () {
    const { streams } = readProse('Text.\\\\% comment words\nMore text.')
    expect(
      pieces(streams[0])
        .map(piece => piece.text)
        .join(' ')
    ).not.to.include('comment')
  })

  it('blanks a comment immediately after inline code or an address', function () {
    for (const literal of ['\\verb|50%|', '\\url{/guide%20notes}']) {
      const { streams } = readProse(`${literal}% comment words\nMore text.`)
      const text = streams
        .flatMap(pieces)
        .map(piece => piece.text)
        .join(' ')
      expect(text).to.include('More text.')
      expect(text).not.to.include('comment')
    }
  })

  for (const literal of [
    '\\verb{% example{',
    '\\lstinline[language=TeX]|% example|',
  ]) {
    it(`keeps text after ${literal}`, function () {
      const { streams } = readProse(`${literal} More text.`)
      const text = streams
        .flatMap(pieces)
        .map(piece => piece.text)
        .join(' ')
      expect(text, literal).to.include('More text.')
      expect(text, literal).not.to.include('example')
    })
  }

  it('skips Hindi and other languages', async function () {
    expect(
      await hintsOf(
        'यह यह "ठीक" है... और हम 5kg लाए। हम बहुत बहुत खुश हैं।\n\nNous nous sommes vus "hier" dans la grande ville avec nos amis et nous nous sommes bien amusés tous ensemble.'
      )
    ).to.have.length(0)
    expect(
      isEnglish('The cat sat on the mat and it was happy to be there')
    ).to.equal(true)
  })

  it('has every position at its place', function () {
    const source = wrap(
      'A \\emph{b} % c\n  % d\n$x$ \\cite{e} f\\footnote{g h} i'
    )
    const { streams } = readProse(source)
    expect(streams).to.have.length(2)
    for (const stream of streams) expect(stream).to.have.length(source.length)
    expect(streams[0][source.indexOf('f\\foot')]).to.equal('f')
    expect(streams[1][source.indexOf('g h')]).to.equal('g')
    expect(streams[0][source.indexOf('g h')]).to.not.equal('g')
  })

  it('reads the title in the preamble and a comment line in a sentence', async function () {
    expect(
      pairs(await hintsOf('We saw the\n% a comment\nthe end.', undefined))
    ).to.deep.equal([])
    expect(
      pairs(
        await hintsOf('Text.', 'doubled', '\\title{The the \\LaTeX{} book}')
      )
    ).to.deep.equal([['The the', 'The']])
  })

  it('never fails on broken LaTeX', async function () {
    for (const text of [
      '\\begin{equation} a',
      '$ a b',
      '\\emph{ the',
      '\\verb',
      '\\footnote{ the the',
      '\\begin',
      '\\[',
      '{{{}}',
      '\\cite',
      '"',
      '\\',
    ]) {
      await hintsOf(text)
      await findHints([{ path: 'a.tex', text }])
    }
  })

  it('leaves lengths for TeX as they are', async function () {
    for (const text of [
      'One.\\\\[5mm] Two \\\\*[2cm] three.',
      '\\vskip 5mm Text \\hskip 3cm text \\kern2mm text',
      '\\begin{wraptable}{r}{5cm}Text\\end{wraptable} \\begin{subtable}{5cm}x\\end{subtable}',
      '\\begin{textblock*}{5cm}(1cm,2cm) Text \\end{textblock*}',
      '\\begin{NiceTabular}{p{5cm}l} a & b \\end{NiceTabular}',
      '\\tikz \\draw (0,0) -- (1cm,0) node {5kg ...}; here',
      '\\foreach \\i in {1, 2, ..., 5} {\\includegraphics{a\\i}}',
    ]) {
      expect(pairs(await hintsOf(text)), text).to.deep.equal([])
    }
    expect(pairs(await hintsOf('\\textbf{5kg} and\n5mm wide.'))).to.deep.equal([
      ['5kg', '5~kg'],
      ['5mm', '5~mm'],
    ])
  })

  it('leaves code in environments of other packages alone', async function () {
    const code = 'print("the the", ...) # color 5kg'
    for (const [env, preamble] of [
      ['Highlighting', ''],
      ['python', '\\lstnewenvironment{python}[1][]{\\lstset{#1}}{}'],
      ['matlabcode', '\\newminted{matlab}{}'],
      ['mine', '\\newminted[mine]{c}{}'],
      ['Shell', '\\DefineVerbatimEnvironment{Shell}{Verbatim}{}'],
    ]) {
      expect(
        pairs(
          await hintsOf(
            `The colour.\n\\begin{${env}}\n${code}\n\\end{${env}}`,
            undefined,
            preamble
          )
        ),
        env
      ).to.deep.equal([])
    }
    for (const text of [
      '{\\ttfamily print("x")} and {\\tt the the} end',
      '\\verb|%| and \\verb|"a"| end',
    ]) {
      expect(pairs(await hintsOf(text)), text).to.deep.equal([])
    }
  })

  it('leaves addresses, files, names and settings alone', async function () {
    expect(
      pairs(
        await hintsOf(
          'The colour. See https://www.color.org/organize, color.py, data/color/a-color.csv, a@center.com and color\\_map. \\url{http://a.b/c%20color} \\autocites{a}{gray-color}{color} \\setbeamercolor{title}{fg=white, bg=gray, a=b}',
          'spelling'
        )
      )
    ).to.deep.equal([])
    expect(
      pairs(await hintsOf('The colour. Gray code is a gray code.', 'spelling'))
    ).to.deep.equal([])
  })

  it('does not read the settings in front of the document', async function () {
    const files = new Map([
      [
        'main.tex',
        '\\documentclass{article}\\input{setup}\\begin{document}\\input{a}\\end{document}',
      ],
      [
        'setup.tex',
        '\\newtcolorbox{x}{colback=gray!5, a "quoted" title}\\lstnewenvironment{py}{}{}',
      ],
      ['a.tex', 'The colour. \\begin{py}a "b" c\\end{py}'],
    ])
    expect(
      pairs(await findHints(documentFiles(files, 'main.tex')))
    ).to.deep.equal([])
  })

  it('shortens no phrase where it would be wrong', async function () {
    for (const text of [
      'It is important to note that pH matters. It must be noted that mRNA is.',
      "We asked ten, the majority of whom left. The majority of India's towns. Such a large number of cells. By a majority of 60 votes.",
    ]) {
      expect(pairs(await hintsOf(text, 'filler')), text).to.deep.equal([])
    }
    // one after the other, as both want the same letter
    expect(
      pairs(await hintsOf('It should be noted that in order to win we ran.'))
    ).to.deep.equal([['It should be noted that i', 'I']])
    expect(
      pairs(await hintsOf('The AC ac unit has In in it, in In wires.'))
    ).to.deep.equal([['In in', 'In']])
  })

  it('goes through a long text in good time', async function () {
    const paragraph =
      'We analyse the "signal" of the low-pass filter in Fig.~\\ref{a}, which weighs 5kg, in order to find the the noise $x^2$ of it... and more.\n\n'
    const text = wrap(paragraph.repeat(3000))
    const start = performance.now()
    const hints = await findHints([{ path: 'main.tex', text }])
    expect(hints.length).to.be.greaterThan(10000)
    expect(performance.now() - start).to.be.lessThan(4000)
  })

  it('leaves quoted text, slash paths and institution names alone in spelling', async function () {
    expect(
      pairs(
        await hintsOf(
          'The colour is blue. Center for Disease Control reported it. Defense Ministry agreed. See figures/color for details. The paper is ``the color of light\'\' and "the behavior of cells".',
          'spelling'
        )
      )
    ).to.deep.equal([])
    expect(
      pairs(
        await hintsOf(
          'The colour is red.',
          'spelling',
          '\\title{Center for Disease Control}'
        )
      )
    ).to.deep.equal([])
  })

  it('handles crafted 1 MB inputs without hanging', async function () {
    const size = 1024 * 1024
    const crafted = [
      `\\documentclass{article}\n\\usepackage[${'super'.repeat(size / 10)}\n\\begin{document}x\\end{document}`,
      `\\documentclass{article}\n\\usepackage[${'german'.repeat(size / 10)}\n\\begin{document}x\\end{document}`,
      '\\usepackage[a]{csquotes}'.repeat(20_000),
      wrap('\\begin{verbatim} a '.repeat(size / 19)),
      wrap('\\( a '.repeat(size / 5)),
      wrap('\\[ a '.repeat(size / 5)),
      wrap('\\footnote{a '.repeat(size / 12)),
      wrap('\\caption{a '.repeat(size / 11)),
      wrap('\\url{a '.repeat(size / 7)),
      wrap('\\tikz a '.repeat(size / 8)),
    ]
    for (const text of crafted) {
      const start = performance.now()
      await findHints([{ path: 'main.tex', text }])
      expect(performance.now() - start).to.be.lessThan(1000)
    }
  })
})

describe('writing hints: the files of a document', function () {
  const files = new Map([
    ['main.tex', wrap('\\input{b} % \\input{c}\n\\include{parts/a}')],
    ['b.tex', 'b'],
    ['c.tex', 'c'],
    ['parts/a.tex', '\\input{parts/d.tex}'],
    ['parts/d.tex', 'd'],
    ['refs.bib', '@book{}'],
  ])
  it('follows the main file', function () {
    expect(
      documentFiles(files, 'main.tex').map(({ path }) => path)
    ).to.deep.equal(['main.tex', 'b.tex', 'parts/a.tex', 'parts/d.tex'])
  })
  it('takes every LaTeX file when there is no main one', function () {
    expect(documentFiles(files, null)).to.have.length(5)
  })
})
