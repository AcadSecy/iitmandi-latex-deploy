import { expect } from 'chai'
import { rangeAtCursor, speakable } from '../../frontend/js/speakable'

const say = (source: string) =>
  speakable(source).sentences.map(({ text }) => text)

describe('read aloud: LaTeX as spoken text', function () {
  const CASES: [what: string, source: string, spoken: string[]][] = [
    ['plain text', 'Hello world.', ['Hello world.']],
    [
      'emphasis',
      '\\emph{Very} \\textbf{bold \\textit{text}}.',
      ['Very bold text.'],
    ],
    ['old font commands', '{\\bf Bold} and {\\large big}.', ['Bold and big.']],
    ['a citation', 'As shown~\\cite{a,b}.', ['As shown citation.']],
    [
      'other citations',
      '\\citet[p.~3]{a} and \\parencite[see][4]{b}.',
      ['citation and citation.'],
    ],
    ['a hidden citation', 'Text\\nocite{*}.', ['Text.']],
    [
      'references',
      'See Figure~\\ref{f}, \\eqref{e} and \\autoref{s}.',
      ['See Figure reference, reference and reference.'],
    ],
    ['a linked reference', 'See \\hyperref[a]{the proof}.', ['See the proof.']],
    [
      'links',
      '\\href{https://a.b/c_d}{Our site}, \\url{https://a.b}.',
      ['Our site, web address.'],
    ],
    [
      'links with a percent sign',
      'See \\href{https://a.b/c%20d}{our site} and \\url{https://a.b/c%20d#e}. More.',
      ['See our site and web address.', 'More.'],
    ],
    ['a label', 'Text \\label{a}.', ['Text.']],
    ['simple math', 'So $x^2$ grows.', ['So x squared grows.']],
    [
      'long math',
      'So \\(\\int_0^1 f\\) and \\[\\sum_i a_i\\] hold.',
      ['So formula and formula hold.'],
    ],
    [
      'display math',
      'Then\n\\begin{align*}\na&=\\int b\\\\c&=d\n\\end{align*}\nholds.',
      ['Then formula holds.'],
    ],
    ['dollars in pairs', 'Then $$x=1$$ holds.', ['Then x equals 1 holds.']],
    [
      'math joined to words',
      'The $n$th m$^2$ of the $x$-axis.',
      ['The nth m squared of the x-axis.'],
    ],
    ['an open formula', 'Costs $5 now.\n\nNext.', ['Costs 5 now.', 'Next.']],
    [
      'headings',
      '\\chapter{One}\\section*{Two}\\subsection[s]{Three}Text.',
      ['Chapter: One', 'Section: Two', 'Subsection: Three', 'Text.'],
    ],
    [
      'bullets',
      '\\begin{itemize}[noitemsep]\n\\item One\n\\item[Two] three\n\\end{itemize}',
      ['One', 'Two: three'],
    ],
    [
      'numbered lists',
      '\\begin{enumerate}\\item A\\begin{enumerate}\\item B\\end{enumerate}\\item C\\end{enumerate}',
      ['1: A', '1: B', '2: C'],
    ],
    [
      'comments',
      'One % secret\ntwo.% $ {\nThree\\% more.',
      ['One two.Three% more.'],
    ],
    ['a comment in a word', 'foo%\n  bar', ['foobar']],
    ['an empty line after a comment', 'One % x\n\nTwo', ['One', 'Two']],
    [
      'verbatim',
      'A.\n\\begin{verbatim}\n$ \\section{x} {\n\\end{verbatim}\nB.',
      ['A.', 'B.'],
    ],
    [
      'code',
      '\\begin{lstlisting}[language=C]\nint a;\n\\end{lstlisting}\\begin{minted}{c}\nx\n\\end{minted}B.',
      ['B.'],
    ],
    [
      'code in the line',
      'Type \\verb|a_b$| or \\lstinline{x} or \\mintinline{c}{y}.',
      ['Type code or code or code.'],
    ],
    [
      'tables and pictures',
      'A.\\begin{table}[ht]\\begin{tabular}{l}a\\begin{tabular}{l}b\\end{tabular}c\\end{tabular}\\caption{A table.}\\end{table}\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}B.',
      ['A.', 'Caption: A table.', 'B.'],
    ],
    [
      'a figure',
      '\\begin{figure}\\centering\\includegraphics[width=\\textwidth]{a.png}\\caption[short]{A \\emph{cat}.}\\end{figure}',
      ['Caption: A cat.'],
    ],
    [
      'theorems',
      '\\begin{theorem}[Gauss]Text.\\end{theorem}\\begin{proof}Clear.\\end{proof}',
      ['Theorem, Gauss', 'Text.', 'Proof', 'Clear.'],
    ],
    [
      'slides',
      '\\begin{frame}[fragile]{Title}\\begin{block}{Box}Text\\pause\\end{block}\\item<2-> Last\\end{frame}',
      ['Title', 'Box', 'Text', 'Last'],
    ],
    ['a footnote', 'Word\\footnote{A note}.', ['Word (footnote: A note).']],
    [
      'signs',
      '50\\% \\& 3\\,\\$ --- pages 3--5, Navier--Stokes\\ldots',
      ['50% & 3 $ — pages 3 to 5, Navier–Stokes…'],
    ],
    ['quotes', "``Yes,'' she said, `no'.", ['“Yes,” she said, ‘no’.']],
    [
      'accents',
      'Caf\\\'e, na\\"{\\i}ve, \\c{c}a, \\"Uber, \\ss.',
      ['Café, naïve, ça, Über, ß.'],
    ],
    ['the names', '\\LaTeX{} and \\TeX.', ['LaTeX and TeX.']],
    [
      'colours and boxes',
      '\\textcolor{red}{Red}, \\colorbox{blue}{blue}, \\resizebox{1cm}{!}{wide}, \\color{red}x.',
      ['Red, blue, wide, x.'],
    ],
    [
      'spaces and breaks',
      '\\vspace{1cm}One\\\\[2pt]two\\hspace*{1em}three\\vskip 10pt four\\newpage',
      ['One twothree four'],
    ],
    [
      'units',
      '\\SI{5}{\\kilo\\meter\\per\\second}, \\qty{3}{\\degreeCelsius}, \\num{1e5}, \\ang{30}.',
      [
        '5 kilometer per second, 3 degrees Celsius, 1 times 10 to the 5, 30 degrees.',
      ],
    ],
    [
      'own commands',
      '\\newcommand{\\iit}{IIT Mandi}\\newcommand{\\two}[2][x]{#1 #2}At \\iit{} and \\iit.',
      ['At IIT Mandi and IIT Mandi.'],
    ],
    [
      'unknown commands',
      '\\foo \\keyword{Beam} \\note[a]{b}{text}.',
      ['Beam text.'],
    ],
    ['switched off text', 'A \\iffalse no \\fi B', ['A B']],
    [
      'Hindi',
      'यह \\emph{हिन्दी} है। दूसरा वाक्य।',
      ['यह हिन्दी है।', 'दूसरा वाक्य।'],
    ],
    ['paragraphs', 'One\n\n\nTwo\\par Three', ['One', 'Two', 'Three']],
    ['half a command', 'Text \\emph{not closed', ['Text not closed']],
    ['names of object properties', '\\constructor{a} \\toString b', ['a b']],
    ['nothing', '\\maketitle\\tableofcontents', []],
  ]
  for (const [what, source, spoken] of CASES) {
    it(`reads ${what}`, function () {
      expect(say(source)).to.deep.equal(spoken)
    })
  }

  it('leaves out the preamble and what follows the document', function () {
    expect(
      say(
        '% \\begin{document}\n\\documentclass{article}\\title{No}\n\\begin{document}\nYes.\n\\end{document}\nNo.'
      )
    ).to.deep.equal(['Yes.'])
  })

  it('knows where each sentence stands', function () {
    const source = 'One \\emph{two}. Three~\\cite{x}. So $x^2$ is it.'
    expect(
      speakable(source).sentences.map(({ from, to }) => source.slice(from, to))
    ).to.deep.equal(['One \\emph{two}.', 'Three~\\cite{x}.', 'So $x^2$ is it.'])
  })

  it('reads only what is selected', function () {
    const source =
      '\\title{A Title}\\begin{document}One two three. Four $x^2$ five.\n\\begin{verbatim}\ncode\n\\end{verbatim}\\end{document}'
    const selected = (text: string) => {
      const from = source.indexOf(text)
      return speakable(source, { from, to: from + text.length }).sentences
    }
    expect(selected('two three. Four').map(({ text }) => text)).to.deep.equal([
      'two three.',
      'Four',
    ])
    expect(selected('x^2').map(({ text }) => text)).to.deep.equal(['x squared'])
    expect(selected('A Title').map(({ text }) => text)).to.deep.equal([
      'A Title',
    ])
    expect(selected('code')).to.deep.equal([])
  })

  describe('from the cursor to the end of the section', function () {
    const source =
      '\\documentclass{article}\n\\begin{document}\nIntro.\n\\section{A}\nOne. Two.\n\\subsection{B}\nThree.\n\\section{C}\nFour.\n\n\\end{document}'
    const from = (cursor: number) => {
      const range = rangeAtCursor(source, cursor)
      return range && speakable(source, range).sentences.map(s => s.text)
    }

    it('starts with the sentence at the cursor', function () {
      expect(from(source.indexOf('wo.'))).to.deep.equal([
        'Two.',
        'Subsection: B',
        'Three.',
      ])
    })
    it('takes the heading on the line of the cursor', function () {
      expect(from(source.indexOf('\\section{C}'))).to.deep.equal([
        'Section: C',
        'Four.',
      ])
    })
    it('ends a subsection at the next section', function () {
      expect(from(source.indexOf('Three'))).to.deep.equal(['Three.'])
    })
    it('begins with the text when the cursor is in the preamble', function () {
      expect(from(0)).to.deep.equal(['Intro.'])
    })
    it('reads the whole section when the cursor is at its end', function () {
      expect(from(source.length)).to.deep.equal(['Section: C', 'Four.'])
    })
    it('has nothing to read in an empty file', function () {
      expect(rangeAtCursor('', 0)).to.equal(null)
      expect(
        rangeAtCursor('\\begin{document}\n\n\\end{document}', 18)
      ).to.equal(null)
    })
    it('finds the first section when nothing stands before it', function () {
      const plain = '\\begin{document}\\section{A} One.\\section{B} Two.'
      const range = rangeAtCursor(plain, 0)!
      expect(
        speakable(plain, range).sentences.map(({ text }) => text)
      ).to.deep.equal(['Section: A', 'One.'])
    })
  })

  it('is quick with a long file and with broken LaTeX', function () {
    this.timeout(4000)
    const long = 'Some \\emph{text} with $x$ and \\cite{z}. More.\n\n'.repeat(
      9000
    )
    const start = performance.now()
    expect(speakable(long).sentences).to.have.length(18000)
    speakable('\\label{'.repeat(4000) + '{'.repeat(4000) + '$'.repeat(4001))
    expect(performance.now() - start).to.be.below(3000)
  })

  it('is quick with repeated unclosed math, conditionals and tables', function () {
    this.timeout(60_000)
    for (const unit of [
      '\\( ',
      '\\[ ',
      '\\iffalse ',
      '\\begin{equation} ',
      '\\begin{tabular}{ll} ',
    ]) {
      const start = performance.now()
      speakable(unit.repeat(40_000))
      expect(performance.now() - start, unit).to.be.below(5000)
    }
    expect(say('\\( a \\( b\n\n\\( x \\) y')).to.deep.equal(['a b', 'x y'])
    expect(
      say('\\begin{tabular}{ll}a\\begin{tabular}{ll}b\\end{tabular}c')
    ).to.deep.equal(['lla', 'c'])
  })
})
