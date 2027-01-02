import { expect } from 'chai'
import {
  convert,
  ConvertOptions,
  isTooLong,
  Kind,
  readTarget,
  recognise,
  usualTop,
} from '../../frontend/js/convert'
import {
  CHAT_ANSWER,
  HARD_MATH,
  LOST_BACKSLASHES,
  PDF_TEXT,
  UNTIDY_MARKDOWN,
  WEB_PAGE,
  WORD_TEXT,
} from './samples'

const OPTIONS: ConvertOptions = {
  top: 'section',
  isNumbered: true,
  code: 'verbatim',
  keepPageLines: false,
}
const ARTICLE = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'

function run(
  text: string,
  kind: Kind = 'markdown',
  options: Partial<ConvertOptions> = {},
  doc = ARTICLE
) {
  const pasted =
    kind === 'rich' ? { text: '', html: text } : { text, html: null }
  const result = convert(pasted, kind, readTarget(doc), {
    ...OPTIONS,
    ...options,
  })
  const note = (name: string) =>
    result.notes.find(({ kind }) => kind === name)?.items
  return { ...result, note }
}
const latex = (...args: Parameters<typeof run>) => run(...args).latex
/** A new line in a paragraph is a space */
const oneLine = (text: string) => text.replace(/(\S)\n(?=\S)/g, '$1 ')

/** What LaTeX would stop at, as far as a text shows it */
function expectSound(text: string) {
  const isCode = /\\begin\{(verbatim|lstlisting)\}[^]*?\\end\{\1\}/g
  const code = text
    .replace(isCode, '')
    .replace(/% picture: .*$/gm, '')
    .replace(/\\[\\%&#_${}]/g, '  ')
  let depth = 0
  for (const char of code) {
    if (char === '{') depth++
    if (char === '}') depth--
    expect(depth).to.be.at.least(0)
  }
  expect(depth).to.equal(0)
  expect((code.match(/\$/g) ?? []).length % 2).to.equal(0)
  const open: string[] = []
  for (const [, command, name] of code.matchAll(/\\(begin|end)\{([^{}]*)\}/g)) {
    if (command === 'begin') open.push(name)
    else expect(open.pop()).to.equal(name)
  }
  expect(open).to.deep.equal([])
  expect(code).not.to.match(/(?<!\\)%/)
}

describe('Recognising a text', function () {
  const kind = (text: string, html: string | null = null) =>
    recognise({ text, html })

  it('tells notes, a PDF and plain text apart', function () {
    expect(kind(CHAT_ANSWER)).to.equal('markdown')
    expect(kind(LOST_BACKSLASHES)).to.equal('markdown')
    expect(kind(HARD_MATH)).to.equal('markdown')
    expect(kind(UNTIDY_MARKDOWN)).to.equal('markdown')
    expect(kind(PDF_TEXT)).to.equal('pdf')
    expect(kind('Just a sentence.')).to.equal('plain')
    expect(kind('It costs 5 * 3 = 15.\n\nThen we go.')).to.equal('plain')
  })

  it('takes the format of a page, but not when the text is Markdown', function () {
    expect(kind('Title text', WEB_PAGE)).to.equal('rich')
    expect(kind('# Title\n\n**text** and **more**', WEB_PAGE)).to.equal(
      'markdown'
    )
  })
})

describe('Markdown to LaTeX', function () {
  it('reads headings to the levels of the class', function () {
    expect(latex('## A\n\n#### B\n\ntext')).to.equal(
      '\\section{A}\n\n\\subsection{B}\n\ntext'
    )
    expect(
      latex('# A\n\n## B', 'markdown', { top: 'chapter', isNumbered: false })
    ).to.equal('\\chapter*{A}\n\n\\section*{B}')
    expect(latex('Title\n=====\n\nSub\n---')).to.equal(
      '\\section{Title}\n\n\\subsection{Sub}'
    )
    expect(
      latex('# A', 'markdown', {}, ARTICLE.replace('article', 'beamer'))
    ).to.equal('\\structure{\\textbf{A}}')
  })

  it('leaves out numbers that LaTeX writes itself', function () {
    const { latex, note } = run('## 1. One\n\n### 1.1 Two\n\n## 2. Three')
    expect(latex).to.equal(
      '\\section{One}\n\n\\subsection{Two}\n\n\\section{Three}'
    )
    expect(note('numbers')).to.deep.equal([])
    expect(run('## 3D printing\n\n## 2024 in numbers').latex).to.contain(
      '3D printing'
    )
  })

  it('reads bold, italic, code and links', function () {
    expect(
      oneLine(latex('**a** *b* ***c*** __d__ _e_ snake_case_x `x_1 "q"`'))
    ).to.equal(
      '\\textbf{a} \\emph{b} \\emph{\\textbf{c}} \\textbf{d} \\emph{e} snake\\_case\\_x\n'.replace(
        '\n',
        ' '
      ) + '\\texttt{x\\_1 "q"}'
    )
    expect(latex('[x](https://a.org/b%20c#d) https://a.org/b_c.')).to.equal(
      '\\href{https://a.org/b\\%20c\\#d}{x} \\url{https://a.org/b_c}.'
    )
    expect(run('[x](javascript:alert(1)) [y](notes.md)').latex).to.equal('x y')
    expect(latex('**Bold:**text, 2*3*4 and a * b')).to.equal(
      '\\textbf{Bold:}text, 2*3*4 and a * b'
    )
  })

  it('reads lists in lists, with their first number', function () {
    expect(latex('3. a\n   - b\n   - c\n\n4. d\n\n   more')).to.equal(
      [
        '\\begin{enumerate}',
        '  \\setcounter{enumi}{2}',
        '  \\item a',
        '    \\begin{itemize}',
        '      \\item b',
        '      \\item c',
        '    \\end{itemize}',
        '  \\item d',
        '',
        '    more',
        '\\end{enumerate}',
      ].join('\n')
    )
  })

  it('never goes deeper than LaTeX can', function () {
    const deep = Array.from(
      { length: 9 },
      (_, i) => `${'  '.repeat(i)}- level ${i}`
    ).join('\n')
    const { latex, note } = run(deep)
    expect(latex.match(/\\begin\{itemize\}/g)).to.have.length(4)
    expect(latex).to.contain('level 8')
    expect(note('deep')).to.deep.equal([])
    const slides = run(
      deep,
      'markdown',
      {},
      ARTICLE.replace('article', 'beamer')
    ).latex
    expect(slides.match(/\\begin\{itemize\}/g)).to.have.length(3)
  })

  it('protects a bracket that would be read as an option', function () {
    expect(latex('- [brackets] x')).to.contain('\\item {[}brackets] x')
    expect(latex('a|b\n-|-\n[x]|1')).to.contain('{[}x] & 1 \\\\')
    expect(latex('- [x] done')).to.contain('\\item[$\\boxtimes$] done')
  })

  it('keeps code as it is', function () {
    expect(latex('```python\nx = {"a_b": 1}  # 5%\n\n\tif x:\n```')).to.equal(
      '\\begin{verbatim}\nx = {"a_b": 1}  # 5%\n\n    if x:\n\\end{verbatim}'
    )
    expect(
      latex('```python\nx = 1\n```', 'markdown', { code: 'listings' })
    ).to.equal(
      '\\begin{lstlisting}[language=Python, basicstyle=\\ttfamily\\small, breaklines=true]\nx = 1\n\\end{lstlisting}'
    )
    // code that would end itself, and slides, go line by line
    expect(latex('```\na \\end{verbatim}\n```')).not.to.contain(
      '\\begin{verbatim}'
    )
    expect(
      latex(
        '```\n  a & b\n```',
        'markdown',
        {},
        ARTICLE.replace('article', 'beamer')
      )
    ).to.equal(
      '\\begin{flushleft}\n  \\hspace*{1em}\\texttt{a \\& b}\n\\end{flushleft}'
    )
  })

  it('reads tables, with | in formulas and code', function () {
    expect(latex('| a | b |\n|:-:|--:|\n| $|x|$ | `p|q` |\n| one |')).to.equal(
      [
        '\\begin{center}',
        '  \\begin{tabular}{cr}',
        '    \\toprule',
        '    a & b \\\\',
        '    \\midrule',
        '    $|x|$ & \\texttt{p\\textbar{}q} \\\\',
        '    one &  \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{center}',
      ].join('\n')
    )
    const wide = run(
      `| a | b |\n|---|---|\n| x | ${'long words '.repeat(12)} |`
    )
    expect(wide.latex).to.contain('\\begin{tabularx}{\\linewidth}{l*{1}{')
    expect(wide.packages).to.include('tabularx')
    const long = run(`| a | b |\n|---|---|\n${'| 1 | 2 |\n'.repeat(60)}`)
    expect(long.latex).to.contain('\\begin{longtable}{ll}')
    expect(long.latex).to.contain('\\endhead')
  })

  it('reads footnotes and quotes, and says what is missing', function () {
    expect(latex('Text [^1].\n\n[^1]: The *note*.')).to.equal(
      'Text\\footnote{The \\emph{note}.}.'
    )
    expect(latex('> a\n> b')).to.equal('\\begin{quote}\n  a b\n\\end{quote}')
    expect(run('Text[^2]').note('footnote')).to.deep.equal([])
  })

  it('turns pictures into comments', function () {
    const { latex, note } = run('See\n\n![A 5% plot](img/p.png)\n\nend')
    expect(latex).to.equal('See\n\n% picture: A 5% plot img/p.png\n\nend')
    expect(note('image')).to.deep.equal(['A 5% plot'])
  })

  it('does not take money for a formula', function () {
    expect(latex('It costs $5 to $10, or $20.')).to.equal(
      'It costs \\$5 to \\$10, or \\$20.'
    )
    expect(latex('From $5 to the shop and $x^2$')).to.equal(
      'From \\$5 to the shop and $x^2$'
    )
  })

  it('reads formulas that lost their backslashes', function () {
    const { latex } = run(LOST_BACKSLASHES)
    expect(latex).to.contain(
      '\\[\n  \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}\n\\]'
    )
    expect(latex).to.contain(
      'where $x \\in \\mathbb{R}$ and the variance is $\\sigma^2$.'
    )
    expect(latex).to.contain('Here (see below) nothing is a formula [or here].')
  })

  it('leaves out marks of a chat', function () {
    expect(latex('Fact【12†source】 here')).to.equal('Fact here')
  })

  it('gives sound LaTeX with short lines for long untidy texts', function () {
    for (const text of [
      CHAT_ANSWER,
      LOST_BACKSLASHES,
      HARD_MATH,
      UNTIDY_MARKDOWN,
    ]) {
      for (const cls of ['article', 'report', 'beamer', 'IEEEtran']) {
        const { latex } = run(
          text,
          'markdown',
          {},
          ARTICLE.replace('article', cls)
        )
        expectSound(latex)
        const tooLong = latex
          .split('\n')
          .filter(
            line =>
              line.length > 100 &&
              !line.includes('\\href') &&
              !line.includes('\\texttt')
          )
        expect(tooLong).to.deep.equal([])
      }
    }
  })

  it('never fails on broken input', function () {
    const pieces = [
      '**',
      '*',
      '_',
      '`',
      '```\n',
      '$',
      '$$',
      '\\(',
      '\\]',
      '[',
      '](',
      ')',
      '|',
      '\n|-|-|\n',
      '> ',
      '- ',
      '1. ',
      '\n',
      '\n\n',
      '    ',
      '# ',
      '{',
      '}',
      '\\',
      '&',
      '%',
      '^',
      '<b>',
      '</b>',
      '[^1]',
      'text',
      'x_1',
      '\\frac',
      '~~',
      '<br>',
      '\\begin{align}',
      '\\end{align}',
      'हिंदी',
    ]
    let seed = 11
    for (let i = 0; i < 400; i++) {
      let text = ''
      for (let j = 0; j < 30; j++) {
        seed = (seed * 48271) % 2147483647
        text += pieces[seed % pieces.length]
      }
      expectSound(run(text).latex)
    }
  })

  it('is quick with a long text', function () {
    this.timeout(20000)
    const text = CHAT_ANSWER.repeat(70)
    expect(text.length).to.be.greaterThan(150_000)
    const start = performance.now()
    run(text)
    run('a *b [c (d $e `f '.repeat(4000))
    expect(performance.now() - start).to.be.lessThan(8000)
  })
})

describe('Signs of a text', function () {
  const plain = (text: string) => oneLine(latex(text, 'plain'))

  it('escapes what LaTeX reads in its own way', function () {
    expect(plain('50% & #1 a_b {x} ~y ^z $5 C:\\d <a>')).to.equal(
      '50\\% \\& \\#1 a\\_b \\{x\\} \\textasciitilde{}y \\textasciicircum{}z \\$5 C:\\textbackslash{}d \\textless{}a\\textgreater{}'
    )
  })

  it('writes quotes, dashes and dots the LaTeX way', function () {
    expect(
      plain('"Hi," she said \u2013 it\u2019s \u201cgood\u201d\u2014yes\u2026')
    ).to.equal("``Hi,'' she said -- it's ``good''---yes\\ldots{}")
    expect(plain("a 'b c' d's")).to.equal("a `b c' d's")
    expect(plain('run --help')).to.equal('run -{}-help')
  })

  it('writes signs of science', function () {
    const { latex, packages } = run('ΔE ≥ 5 µm², H₂O, 10⁻³, 𝑥 ∈ ℝ ✓', 'plain')
    expect(oneLine(latex)).to.equal(
      '$\\Delta$E $\\geq$ 5 $\\mu$m\\textsuperscript{2}, H\\textsubscript{2}O, 10\\textsuperscript{-3}, $x$ $\\in$ $\\mathbb{R}$ $\\checkmark$'
    )
    expect(packages).to.include('amssymb')
  })

  it('keeps Hindi, and names what it leaves out', function () {
    const hindi = run('यह हिंदी है 😀 ą ṭ', 'plain')
    expect(hindi.latex).to.equal('यह हिंदी है a \\d{t}')
    expect(hindi.note('emoji')).to.deep.equal(['😀'])
    expect(hindi.note('letters')).to.deep.equal(['ą'])
    expect(hindi.note('hindi')).to.deep.equal([])
    const ready = ARTICLE.replace(
      '\\begin',
      '\\usepackage{polyglossia}\\setotherlanguage{hindi}\\newfontfamily\\devanagarifont{Mangal}\n\\begin'
    )
    const set = run('a यह हिंदी है b', 'plain', {}, ready)
    expect(set.latex).to.equal('a \\texthindi{यह हिंदी है} b')
    expect(set.notes).to.deep.equal([])
  })
})

describe('Text from a PDF', function () {
  const { latex, note, notes } = run(PDF_TEXT, 'pdf')
  const text = latex.replace(/([^}\n])\n(?=[^\n\\ ])/g, '$1 ')

  it('joins lines and words again', function () {
    expect(text).to.contain(
      'The efficiency of solar cells has increased rapidly'
    )
    expect(text).to.contain(
      'we present a self-consistent model that is based on well-known equations'
    )
    expect(text).to.contain(
      'in the middle of a sentence that goes on here. The values of the current were measured at 25 \\textdegree{}C, with an error of 5 \\%.'
    )
    expect(note('joined')).to.include.members([
      'increased',
      'self-consistent',
      'experimental',
    ])
  })

  it('points out page numbers and repeated lines', function () {
    expect(note('page-lines')).to.deep.equal([
      'Journal of Applied Testing, Vol. 12, 2026',
      '117',
      '118',
      '119',
    ])
    expect(text).not.to.contain('Journal of Applied')
    expect(run(PDF_TEXT, 'pdf', { keepPageLines: true }).latex).to.contain(
      'Journal of Applied'
    )
  })

  it('finds headings and lists, and mends old accents', function () {
    expect(text).to.contain('\\section{Introduction}')
    expect(text).to.contain('\\subsection{Sample preparation}')
    expect(text).to.contain(
      '\\item ethanol\n  \\item water\n\\end{itemize}\n\nand dried.'
    )
    expect(text).to.contain('\\section{References}')
    expect(text).to.contain('Müller and García')
    expect(notes.some(({ kind }) => kind === 'pdf-math')).to.equal(true)
    expectSound(text)
  })

  it('keeps numbers that belong to the text', function () {
    const table = 'Values\n12\n15\n9\nend of it'
    expect(run(table, 'pdf').note('page-lines')).to.equal(undefined)
  })
})

describe('Formatted text', function () {
  it('reads a web page with its formulas', function () {
    const { latex: wrapped, note } = run(WEB_PAGE, 'rich')
    const latex = wrapped.replace('bold},\nx', 'bold}, x')
    expect(latex).to.contain('\\section{The Title}')
    expect(latex).to.contain(
      '\\textbf{bold} and \\emph{italic} and \\textbf{style bold}, x\\textsuperscript{2}'
    )
    expect(latex).to.contain(
      '\\item One\n    \\begin{itemize}\n      \\item Inner'
    )
    expect(latex).to.contain('\\setcounter{enumi}{2}')
    expect(latex).to.contain('a\\_b & 5\\% \\\\')
    expect(latex).to.contain(
      '\\begin{verbatim}\ndef f(x):\n    return x < 3\n\\end{verbatim}'
    )
    expect(latex).to.contain('and $E = mc^2$ here.')
    expect(latex).to.contain('\\frac{a}{b^2} = \\sqrt{x}')
    expect(latex).not.to.match(/alert|hidden|color/)
    expect(note('image')).to.deep.equal(['Plot'])
    expect(note('merged')).to.deep.equal([])
    expectSound(latex)
  })

  it('reads lists and footnotes of Word', function () {
    const { latex } = run(WORD_TEXT, 'rich')
    expect(latex).to.contain("\\section{Report on ``Testing''}")
    expect(latex).to.contain(
      '\\textbf{g}~-- the value\\footnote{In m/s\\textsuperscript{2}.}.'
    )
    expect(latex).to.contain(
      '\\begin{enumerate}\n  \\item First step\n    \\begin{itemize}\n      \\item inner point\n    \\end{itemize}\n  \\item Second step\n\\end{enumerate}'
    )
    expect(latex).to.contain('t & T\\textsuperscript{2} \\\\\n    \\midrule')
    expectSound(latex)
  })
})

describe('Nothing gets lost without a word', function () {
  it('keeps addresses and footnotes that the text does not use', function () {
    const result = run(
      'See [the site][1].\n\n[1]: https://a.org/x\n[2]: https://b.org/y\n[//]: # (remark)\n\n[^n]: Never *used* note'
    )
    expect(result.latex).to.equal(
      'See \\href{https://a.org/x}{the site}.\n\n[2] \\url{https://b.org/y}\n\n[n] Never \\emph{used} note'
    )
    expect(latex('Word[^n].\n\n[^n]: Note')).to.equal('Word\\footnote{Note}.')
  })

  it('says that settings were left out', function () {
    const result = run('---\ntitle: Report\nauthor: Asha\n---\nText')
    expect(result.latex).to.equal('Text')
    expect(result.note('settings')).to.deep.equal([
      'title: Report',
      'author: Asha',
    ])
  })

  it('keeps the caption of a table and the head of one inside', function () {
    const text = latex(
      '<table><caption>About it</caption><tr><th>A</th><th>B</th></tr><tr><td>1</td><td><table><tr><th>in</th><th>head</th></tr><tr><td>x</td><td>y</td></tr></table></td></tr></table>',
      'rich'
    )
    expect(text).to.match(/^About it\n\n\\begin\{center\}/)
    expect(text).to.contain('in head')
  })

  it('keeps words that stand between the items of a list', function () {
    expect(latex('<ul>loose<li>a</li></ul>', 'rich')).to.equal(
      '\\begin{itemize}\n  \\item loose\n  \\item a\n\\end{itemize}'
    )
  })

  it('reads behind large pictures of a page', function () {
    const html = `<p>start</p><img src="data:image/png;base64,${'A'.repeat(3_500_000)}"><p>end</p>`
    expect(latex(html, 'rich')).to.match(/start[^]*end$/)
    expect(isTooLong({ text: '', html })).to.equal(false)
  })

  it('tells of marks and numbers that are gone', function () {
    expect(run('kr\u0325ta').note('letters')).to.deep.equal(['r\u0325'])
    expect(
      run('1 Introduction\nWords here.\n\n2 Methods\nMore words.', 'pdf').note(
        'numbers'
      )
    ).to.deep.equal([])
  })
})

describe('The document of the result', function () {
  it('reads class, columns and commands', function () {
    const target = readTarget(
      '\\documentclass[twocolumn]{report}\n\\usepackage[T1]{fontenc}\n\\newcommand{\\foo}{x}\n% \\newcommand{\\bar}{y}\n\\begin{document}\n\\chapter{A}\n\\end{document}'
    )
    expect(target.hasChapters).to.equal(true)
    expect(target.twoColumns).to.equal(true)
    expect(target.hasAllLatin).to.equal(true)
    expect([...target.macros]).to.deep.equal(['foo'])
    expect(usualTop(target, '\\chapter{A}')).to.equal('section')
    expect(usualTop(target, '')).to.equal('chapter')
  })

  it('knows a chapter file', function () {
    expect(readTarget('\\chapter{A}\n').hasChapters).to.equal(true)
    expect(readTarget('text').hasChapters).to.equal(false)
  })
})

describe('Hostile and broken inputs', function () {
  it('keeps a link before an unmatched backtick run in a long paragraph', function () {
    const markdown = `${'Some notes. '.repeat(50)}\` [contact](mailto:student) \`\``
    expect(latex(markdown)).to.include('\\href{mailto:student}{contact}')
  })

  it('keeps a known hyphenated word even when the first part is long', function () {
    const first = 'counter'.repeat(20)
    const compound = `${first}-sample`
    const result = latex(`${compound}. Compare ${first}-\nsample again.`, 'pdf')
    expect(result.split(compound)).to.have.length(3)
  })

  it('keeps cells with negative colspan or rowspan', function () {
    expect(
      latex(
        '<table><tr><td>a</td><td colspan="-5">b</td><td>c</td></tr></table>',
        'rich'
      )
    ).to.include('a & b & c')
    expect(
      latex(
        '<table><tr><td rowspan="-5">a</td></tr><tr><td>b</td></tr></table>',
        'rich'
      )
    ).to.include('a \\\\')
  })

  it('uses whole columns for a fractional HTML span', function () {
    const html = '<table><tr><td colspan="2.5">a</td><td>b</td></tr></table>'
    expect(latex(html, 'rich')).to.include('a &  & b')
  })

  it('ignores prototype names in code fences, math commands and HTML tags', function () {
    for (const lang of ['constructor', '__proto__', 'toString']) {
      const out = latex(`\`\`\`${lang}\nx\n\`\`\``, 'markdown', {
        code: 'listings',
      })
      expect(out).not.to.include('function ')
    }
    const math = latex('$\\constructor{x} \\toString{y} \\valueOf$', 'markdown')
    expect(math).not.to.include('function ')
    expect(math).not.to.include('[object ')
    const tag = latex('<constructor>hello</constructor>', 'markdown')
    expect(tag).to.include('\\textless{}constructor\\textgreater{}hello')
  })

  it('handles repeated unclosed delimiters and PDF hyphens quickly', function () {
    const started = performance.now()
    latex('['.repeat(20_000))
    latex('!['.repeat(10_000))
    latex('\\('.repeat(10_000))
    latex('<b>'.repeat(10_000))
    latex('\\begin{equation}\n'.repeat(5_000))
    latex(('word-\nnextline '.repeat(5) + '\n').repeat(500), 'pdf')
    expect(performance.now() - started).to.be.lessThan(1500)
  })
})
