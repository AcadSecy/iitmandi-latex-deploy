import { expect } from 'chai'
import { readTarget } from '../../../text-converter/frontend/js/convert'
import { parseNotebook } from '../../frontend/js/notebook'
import { PictureState, preparePicture } from '../../frontend/js/pictures'
import {
  firstChoice,
  notebookTitle,
  safeName,
  shorten,
  withoutSetup,
  WriteOptions,
  writeNotebook,
} from '../../frontend/js/write-notebook'
import { putInReport } from '../../frontend/js/report-place'
import {
  code,
  FRAME,
  LEVELS,
  markdown,
  notebook,
  PNG,
  printed,
  REPORT,
  shown,
} from './samples'

const MAIN =
  '\\documentclass{report}\n\\begin{document}\nText.\n\\end{document}\n'

async function run(
  text: string,
  options: Partial<WriteOptions> = {},
  choose = {},
  target = readTarget(MAIN)
) {
  const read = parseNotebook(text, 'rain.ipynb')
  const pictures = new Map<string, PictureState>()
  for (const picture of read.pictures) {
    pictures.set(picture.id, await preparePicture(picture))
  }
  return writeNotebook(
    read,
    Object.fromEntries(
      read.cells.map(cell => [cell.id, { ...firstChoice(cell), ...choose }])
    ),
    pictures,
    {
      result: 'sections',
      top: 'section',
      title: notebookTitle(read),
      author: 'A. Rao',
      folder: 'rain-pictures',
      dropSetup: true,
      keepWarnings: false,
      lines: 30,
      captions: {},
      ...options,
    },
    target
  )
}
/** The result without the comment and the styles in front of it */
const bodyOf = (latex: string) =>
  latex.replace(/^%[^]*?xleftmargin=12pt[^]*?\n(?=\n)/, '').trim()

describe('notebook: LaTeX', function () {
  it('writes a report of its own', async function () {
    const { latex, pictures, left } = await run(REPORT, { result: 'file' })
    expect(latex).to.match(
      /\\documentclass\[11pt, a4paper\]\{article\}[^]*\\title\{Rain in Mandi\}\n\\author\{A. Rao\}/
    )
    // the title is not a heading once more, and the next level moves up
    expect(latex).not.to.include('\\section{Rain')
    expect(latex).to.include('\\section{Data}')
    expect(latex).to.include('Data of 50\\% \\& more, $x_1$.')
    expect(latex).to.include(
      '\\begin{lstlisting}[style=notebook-code]\nimport pandas as pd  # tables\n\\end{lstlisting}'
    )
    expect(latex).to.include(
      '\\includegraphics[width=0.2\\linewidth]{rain-pictures/picture-1.png}'
    )
    expect(pictures.map(({ name }) => name)).to.deep.equal(['picture-1.png'])
    expect(left).to.include({ setup: 1, warnings: 1, errors: 0 })
  })

  it('writes parts for a report, with the packages that they need', async function () {
    const { latex, needs } = await run(REPORT)
    expect(latex).not.to.include('\\documentclass')
    expect(latex).to.include('\\section{Rain in Mandi}')
    expect(latex).to.include('\\subsection{Data}')
    expect(needs.packages!.map(({ name }) => name)).to.deep.equal([
      'graphicx',
      'xcolor',
      'listings',
      'booktabs',
    ])
    expect(latex).to.include(
      '% \\usepackage{graphicx, xcolor, listings, booktabs}'
    )
  })

  it('writes tables with numbers to the right', async function () {
    const { latex } = await run(
      notebook([code('', [shown({ 'text/html': FRAME })])])
    )
    expect(latex).to.include(
      [
        '  \\begin{tabular}{lrrl}',
        '    \\toprule',
        '     & rain\\_mm & trend & type \\\\',
        '    \\midrule',
        '    0 & 1100.5 & $-$0.25 & wet \\& windy \\\\',
        '    1 & NaN & $1.5 \\times 10^{-5}$ & 100\\% dry \\\\',
        '    \\bottomrule',
      ].join('\n')
    )
  })

  it('keeps levels of columns, and splits a wide table', async function () {
    const levels = await run(
      notebook([code('', [shown({ 'text/html': LEVELS })])])
    )
    expect(levels.latex).to.include(
      ' & \\multicolumn{2}{c}{marks} & age \\\\\n    \\cmidrule(lr){2-3}'
    )
    const cells = (tag: string, text: string) =>
      Array.from({ length: 20 }, (_, i) => `<${tag}>${text}${i}</${tag}>`).join(
        ''
      )
    const wide = await run(
      notebook([
        code('', [
          shown({
            'text/html': `<table><thead><tr><th></th>${cells('th', 'column')}</tr></thead><tbody><tr><th>row</th>${cells('td', '1234.5')}</tr></tbody></table>`,
          }),
        ]),
      ])
    )
    const parts = wide.latex.match(/\\begin\{tabular\}/g)!.length
    expect(parts).to.be.greaterThan(2)
    // each part names the row
    expect(wide.latex.match(/^ +row & /gm)).to.have.length(parts)
    for (let i = 0; i < 20; i++) expect(wide.latex).to.include(`column${i} `)
  })

  it('shortens long tables and results, and says so', async function () {
    const rows = Array.from(
      { length: 100 },
      (_, i) => `<tr><td>r${i}</td><td>${i}</td></tr>`
    ).join('')
    const { latex, left } = await run(
      notebook([
        code('', [shown({ 'text/html': `<table>${rows}</table>` })]),
        code('', [
          printed(Array.from({ length: 200 }, (_, i) => `n${i}`).join('\n')),
        ]),
      ])
    )
    expect(left).to.include({ rows: 1, shortened: 1 })
    expect(latex).to.include('$\\vdots$ & $\\vdots$')
    expect(latex).to.include('r99 & 99')
    expect(latex).not.to.include('r50')
    expect(latex).to.include('... 170 more lines ...')
    expect(latex).to.include('n199')
    expect(shorten('a\nb\nc', 1)).to.deep.equal({
      text: 'a\nb\nc',
      isCut: false,
    })
  })

  it('gives pictures and tables a caption', async function () {
    const { latex } = await run(REPORT, {
      captions: { 'picture-1': 'Rain & $x_1$ in 5%', 'cell-4-0': 'Data' },
    })
    expect(latex).to.include('\\begin{figure}[htbp]')
    expect(latex).to.include('  \\caption{Rain \\& $x_1$ in 5\\%}')
    expect(latex).to.include('  \\label{fig:rain-1}')
    expect(latex).to.include('\\caption{Data}\\smallskip')
  })

  it('leaves out code or results', async function () {
    const onlyResults = await run(REPORT, {}, { code: false })
    expect(onlyResults.latex).not.to.include('lstlisting')
    expect(onlyResults.latex).to.include('\\begin{tabular}')
    const onlyCode = await run(REPORT, {}, { output: false })
    expect(onlyCode.pictures).to.deep.equal([])
    expect(onlyCode.latex).to.include('plt.plot')
  })

  it('keeps LaTeX of results, when it is sound', async function () {
    const table = '\\begin{tabular}{l}\n\\toprule\na \\\\\n\\end{tabular}'
    const output = async (latex: string) =>
      bodyOf(
        (
          await run(
            notebook([
              code('', [shown({ 'text/latex': latex, 'text/plain': 'plain' })]),
            ])
          )
        ).latex
      )
    expect(await output('$\\displaystyle \\frac{x}{2}$')).to.include(
      '\\[\n  \\frac{x}{2}\n\\]'
    )
    expect(await output(table)).to.include(
      `\\begin{center}\n${table}\n\\end{center}`
    )
    for (const bad of [
      '\\begin{tabular}{l} \\href{data:text/plain,notes}{Notes} \\end{tabular}',
      '\\begin{tabular}{l} \\input{sample.tex} \\end{tabular}',
      '\\begin{tabular}{l} { \\end{tabular}',
      '\\begin{tabular}{l} a % b \\end{tabular}',
      '\\write18{ls}',
    ]) {
      expect(await output(bad), bad).to.match(/\nplain\n\\end\{lstlisting\}$/)
    }
  })

  it('writes code that no listing can break', async function () {
    const { latex } = await run(
      notebook([
        code('α = "é ² (@ x"  # ≤ \\end{lstlisting} 😀 你\n\tb'),
        code('x', [
          { output_type: 'error', ename: 'E', evalue: 'a\nb', traceback: [] },
        ]),
      ])
    )
    expect(latex).to.include(
      '(@$\\alpha$@) = "é ² ( @ x"  # (@$\\leq$@) \\end {lstlisting}  ?\n    b'
    )
    expect(latex).to.include("{é}{{\\'{e}}}1")
    expect(latex).to.include('[style=notebook-error]\nE: a\nb\n')
  })

  it('loads hyperref for a web link kept in a LaTeX table', async function () {
    const table =
      '\\begin{tabular}{l} \\href{https://example.invalid/notes}{Notes} \\end{tabular}'
    const { latex, needs } = await run(
      notebook([code('', [shown({ 'text/latex': table })])]),
      { result: 'file' }
    )
    expect(latex).to.include(table)
    expect(latex).to.include('\\usepackage[hidelinks]{hyperref}')
    expect(needs.packages).to.deep.include({ name: 'hyperref' })
  })

  it('reads HTML in text cells', async function () {
    const { latex } = await run(
      notebook([
        markdown(
          `<h2 align="center">A & b</h2>\n\n<center><img src="data:image/png;base64,${PNG}" alt="The plan of it" width="9"/></center>\n\n<table><tr><th>x</th></tr><tr><td>1</td></tr></table>\n\n\`<img src="a">\``
        ),
      ])
    )
    const body = bodyOf(latex)
    expect(body).to.include('\\section{A \\& b}')
    expect(body).to.include('\\caption{The plan of it}')
    expect(body).to.include('\\begin{tabular}{r}')
    expect(body).to.include('\\texttt{')
  })

  it('puts a picture of a list and its item on lines of their own', async function () {
    const { latex } = await run(
      notebook([
        markdown(`- one\n\n  ![](data:image/png;base64,${PNG})\n- two`),
      ])
    )
    expect(latex).to.match(
      /\\item one\n\n {4}\\begin\{center\}\n {6}\\includegraphics.*\n {4}\\end\{center\}\n {2}\\item two/
    )
  })

  it('prepares a file with Hindi for XeLaTeX', async function () {
    const text = notebook([markdown('# वर्षा'), code('print("राम")')])
    const { latex, hasHindi } = await run(text, { result: 'file' })
    expect(hasHindi).to.equal(true)
    expect(latex).to.match(/^% !TEX program = xelatex\n/)
    expect(latex).to.include('\\title{\\texthindi{वर्षा}}')
    expect(latex).to.include('(@\\textnormal{\\texthindi{राम}}@)')
    // a report without a Hindi font gets no letters that would stop it
    expect((await run(text)).latex).to.include('print("???")')
  })

  it('leaves setup lines out', function () {
    expect(
      withoutSetup('!pip install x\n%load_ext y\na = 5 % 2')
    ).to.deep.equal({ code: 'a = 5 % 2', dropped: 2 })
    expect(withoutSetup('%%time\nrun()')).to.deep.equal({
      code: 'run()',
      dropped: 1,
    })
    expect(withoutSetup('%%bash\nls')).to.deep.equal({
      code: '%%bash\nls',
      dropped: 0,
    })
  })

  it('makes names that every system can read', function () {
    expect(safeName('Rain & Snow (final) é')).to.equal('Rain-Snow-final-e')
    expect(safeName('वर्षा')).to.equal('notebook')
  })
})

describe('notebook: its place in the report', function () {
  const apply = (doc: string) => {
    const changes = putInReport(doc, '\\input{rain}', {
      packages: [{ name: 'listings' }],
    })
    return changes
      ?.sort((a, b) => b.from - a.from)
      .reduce(
        (text, { from, to, insert }) =>
          text.slice(0, from) + insert + text.slice(to),
        doc
      )
  }
  it('comes before the references, and loads the packages', function () {
    expect(
      apply(
        '\\documentclass{article}\n\\begin{document}\nA.\n% \\appendix\n\\bibliography{x}\n\\end{document}\n'
      )
    ).to.equal(
      '\\documentclass{article}\n\\usepackage{listings}\n\\begin{document}\nA.\n% \\appendix\n\\input{rain}\n\n\\bibliography{x}\n\\end{document}\n'
    )
  })
  it('is refused when it is there, or there is no body', function () {
    expect(apply('Only text')).to.equal(undefined)
    expect(
      apply(
        '\\documentclass{article}\\begin{document}\\input{rain}\\end{document}'
      )
    ).to.equal(undefined)
  })
})

describe('notebook: what nobody expects', function () {
  it('shortens a result of very many lines at once', function () {
    const started = Date.now()
    const { text, isCut } = shorten('epoch\n'.repeat(100_000), 30)
    expect(isCut).to.equal(true)
    expect(text.split('\n')).to.have.length(31)
    expect(Date.now() - started).to.be.below(1000)
  })

  it('asks for a Hindi font when only a table has Hindi', async function () {
    const html = '<table><tr><th>a</th></tr><tr><td>मंडी</td></tr></table>'
    const { latex, hasHindi } = await run(
      notebook([code('df', [shown({ 'text/html': html })])]),
      { result: 'file' }
    )
    expect(hasHindi).to.equal(true)
    expect(latex).to.include('\\texthindi{मंडी}')
  })

  it('does not stop at a text that looks like its own marks', async function () {
    const { latex } = await run(
      notebook([code('print("hi")'), markdown('See NBPART0X here')])
    )
    expect(latex).to.include('See NBPART0X here')
    expect(latex).to.include('print("hi")')
  })

  it('keeps literal marks produced by decoding Markdown text', async function () {
    const { latex } = await run(
      notebook([
        code('print("hi")'),
        markdown('See NBP&#65;RT0X and NBP&#65;RT0Q0X here'),
      ])
    )
    expect(latex).to.include('See NBPART0X and NBPART0Q0X here')
  })

  it('keeps formatted text that resembles a table marker', async function () {
    const { latex } = await run(
      notebook([
        markdown('NBT**ABLE0Q0X**\n\n<table><tr><td>1</td></tr></table>'),
      ])
    )
    expect(latex).to.include('NBT\\textbf{ABLE0Q0X}')
    expect(latex.match(/\\begin\{tabular\}/g)).to.have.length(1)
  })

  it('gives repeated uses of one attachment separate figure labels', async function () {
    const { latex, pictures } = await run(
      notebook([
        {
          ...markdown(
            '![First chart](attachment:a.png)\n\n![Second chart](attachment:a.png)'
          ),
          attachments: { 'a.png': { 'image/png': PNG } },
        },
      ])
    )
    expect(pictures).to.have.length(1)
    const labels = latex.match(/\\label\{fig:[^}]+\}/g) ?? []
    expect(labels).to.have.length(2)
    expect(new Set(labels).size).to.equal(2)
  })

  it('does not insert \\input inside a verbatim block that mentions \\bibliography', function () {
    const doc = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\begin{verbatim}',
      '\\bibliography{foo}',
      '\\end{verbatim}',
      '\\end{document}',
      '',
    ].join('\n')
    const changes = putInReport(doc, '\\input{nb.tex}', {})
    expect(changes).to.not.equal(null)
    const after = [...changes!]
      .sort((a, b) => b.from - a.from)
      .reduce(
        (text, { from, to, insert }) =>
          text.slice(0, from) + insert + text.slice(to),
        doc
      )
    expect(after).to.include(
      '\\begin{verbatim}\n\\bibliography{foo}\n\\end{verbatim}'
    )
    expect(after).to.include('\\input{nb.tex}\n\n\\end{document}')
  })

  it('does not leak prototype properties from fenced code languages', async function () {
    const { latex } = await run(
      notebook([markdown('```constructor\nprint(1)\n```')]),
      { result: 'file' }
    )
    expect(latex).not.to.include('function Object')
    expect(latex).to.include('language={}')
  })

  it('quotes raw LaTeX tables that contain file-reading or Lua commands', async function () {
    for (const raw of [
      '\\begin{tabular}{l}\\openin1=sample.tex\\end{tabular}',
      '\\begin{tabular}{l}\\directlua{print(1)}\\end{tabular}',
      '\\begin{tabular}{l}\\lstinputlisting{sample.tex}\\end{tabular}',
      '\\begin{tabular}{l}\\verbatiminput{sample.tex}\\end{tabular}',
    ]) {
      const { latex } = await run(
        notebook([code('', [shown({ 'text/latex': raw })])]),
        { result: 'file' }
      )
      expect(latex).to.include('\\begin{lstlisting}[style=notebook-results]')
    }
  })

  it('quotes notebook tables with commands or environments from the project', async function () {
    for (const cell of ['\\projectMacro{x}', '\\begin{custom}x\\end{custom}']) {
      const raw = `\\begin{tabular}{l}${cell}\\end{tabular}`
      const { latex } = await run(
        notebook([code('', [shown({ 'text/latex': raw })])]),
        { result: 'file' }
      )
      expect(latex).to.include('\\begin{lstlisting}[style=notebook-results]')
    }
  })

  it('keeps Greek symbols and spacing in notebook tables', async function () {
    const raw = '\\begin{tabular}{l}$\\alpha\\,\\Omega$\\end{tabular}'
    const { latex } = await run(
      notebook([code('', [shown({ 'text/latex': raw })])]),
      { result: 'file' }
    )
    expect(latex).to.include(`\\begin{center}\n${raw}\n\\end{center}`)
  })

  it('prints a table as text if a link has no URL argument', async function () {
    const raw = '\\begin{tabular}{l}\\href Notes\\end{tabular}'
    const { latex } = await run(
      notebook([code('', [shown({ 'text/latex': raw })])]),
      { result: 'file' }
    )
    expect(latex).to.include('\\begin{lstlisting}[style=notebook-results]')
  })

  it('does not invoke report macros from imported notebook math', async function () {
    const target = readTarget(
      MAIN.replace(
        '\\begin{document}',
        '\\newcommand{\\samplevalue}{x}\n\\begin{document}'
      )
    )
    expect(target.macros.has('samplevalue')).to.equal(true)
    const { latex } = await run(
      notebook([
        markdown('$\\samplevalue + 1$'),
        code('', [shown({ 'text/latex': '$\\samplevalue + 2$' })]),
      ]),
      {},
      {},
      target
    )
    expect(latex).to.include('\\operatorname{samplevalue}')
    expect(latex).not.to.include('\\samplevalue')
  })
})
