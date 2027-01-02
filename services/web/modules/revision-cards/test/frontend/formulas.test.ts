import { expect } from 'chai'
import { readProject } from '../../frontend/js/cards'
import {
  collectFormulas,
  displayForm,
  formulaSheet,
  loadedPackages,
  SheetOptions,
} from '../../frontend/js/formulas'
import { maskVerbatim } from '../../frontend/js/notes-reader'
import { freeSheetName } from '../../frontend/js/add-sheet'

const OPTIONS: SheetOptions = {
  columns: 2,
  fontSize: 10,
  landscape: false,
  headings: true,
  title: 'Notes',
}

const notesOf = (body: string, preamble = '', more: [string, string][] = []) =>
  readProject(
    new Map([
      [
        'main.tex',
        `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}`,
      ],
      ...more,
    ]),
    'main.tex'
  )

const formulasOf = (body: string, preamble = '') =>
  collectFormulas(notesOf(body, preamble)).map(({ tex }) => tex)

const sheetOf = (
  notes: ReturnType<typeof notesOf>,
  options: Partial<SheetOptions> = {}
) => formulaSheet(notes, collectFormulas(notes), { ...OPTIONS, ...options })

describe('formula sheet', function () {
  it('finds every kind of displayed equation', function () {
    expect(
      formulasOf(
        [
          '\\[ a=1 \\] $$b=2$$ inline $c=3$ and \\(d=4\\)',
          '\\begin{equation}\\label{e} e=5. \\end{equation}',
          '\\begin{align}f&=6\\label{f}\\\\ g&=7\\notag\\end{align}',
          '\\begin{align*}h=8,\\end{align*}',
          '\\begin{gather}i\\\\j\\end{gather}',
          '\\begin{alignat}{2}k&=l\\end{alignat}',
          '\\begin{eqnarray}m&=&n\\end{eqnarray}',
        ].join('\n')
      )
    ).to.deep.equal([
      'a=1',
      'b=2',
      'e=5',
      '\\begin{aligned}\nf&=6\\\\ g&=7\n\\end{aligned}',
      'h=8',
      '\\begin{gathered}\ni\\\\j\n\\end{gathered}',
      '\\begin{alignedat}{2}\nk&=l\n\\end{alignedat}',
      '\\begin{array}{rcl}\nm&=&n\n\\end{array}',
    ])
  })

  it('takes a formula once and leaves drawings and comments out', function () {
    expect(
      formulasOf(
        '\\[E = mc^2\\] \\[ E=mc^{2}, \\] %\\[no\\]\n\\[\\begin{tikzcd}A\\end{tikzcd}\\] \\[\\] \\verb|\\[x\\]|'
      )
    ).to.deep.equal(['E = mc^2'])
  })

  it('takes off tags, lone dots and what aligned does not allow', function () {
    expect(formulasOf('\\[ x \\tag{1}\\,. \\]')).to.deep.equal(['x'])
    expect(formulasOf('\\[ \\left( x \\right. \\]')).to.deep.equal([
      '\\left( x \\right.',
    ])
    expect(formulasOf('\\[ a\\, \\]')).to.deep.equal(['a\\,'])
    expect(
      formulasOf(
        '\\begin{equation}\\begin{split}a&=b\\\\&=c\\end{split}\\end{equation}'
      )[0]
    ).to.include('\\begin{aligned}')
    expect(
      formulasOf('\\begin{align}a&=b\\\\ \\intertext{so}c&=d\\end{align}')[0]
    ).to.include('&\\text{so}\\\\')
    expect(
      formulasOf(
        '\\begin{align*}a&=b\\numberthis\\\\c&=d\\end{align*}',
        '\\newcommand\\numberthis{\\addtocounter{equation}{1}\\tag{\\theequation}}'
      )[0]
    ).not.to.include('numberthis')
  })

  it('is not led astray by a dollar sign that nothing closes', function () {
    expect(formulasOf('cost $5\n\nnew $x$ and $$y$$')).to.deep.equal(['y'])
  })

  it('writes a whole file with the macros and packages in use only', function () {
    const sheet = sheetOf(
      notesOf(
        '\\section{Spaces \\label{s}}\\[ x\\in\\R^n,\\ \\SI{1}{\\metre} \\]',
        [
          '\\usepackage{amsmath,amssymb}',
          '\\usepackage[per-mode=symbol]{siunitx}',
          '\\usepackage{cancel,graphicx,hyperref}',
          '\\newcommand{\\R}{\\mathbb{R}}',
          '\\newcommand{\\unused}{0}',
        ].join('\n')
      )
    )
    expect(sheet).to.match(/^%.*\n\\documentclass\[10pt,a4paper\]\{article\}\n/)
    expect(sheet).to.include('\\usepackage[per-mode=symbol]{siunitx}')
    expect(sheet).not.to.match(/cancel|graphicx|hyperref|unused|label/)
    expect(sheet.match(/amssymb/g)).to.have.length(1)
    expect(sheet).to.include('\\newcommand{\\R}{\\mathbb{R}}')
    expect(sheet).to.include('\\sheettopic{Spaces}\n\\sheetformula{x\\in\\R^n')
    expect(sheet).to.match(
      /\\begin\{multicols\}\{2\}[^]*\\end\{multicols\}\n\\end\{document\}\n$/
    )
  })

  it('follows the options', function () {
    const notes = notesOf('\\section{S}\\[ x \\]')
    const sheet = sheetOf(notes, {
      columns: 1,
      fontSize: 8,
      landscape: true,
      headings: false,
      title: '50% & more_',
    })
    expect(sheet).to.include('\\documentclass[10pt,a4paper,landscape]')
    expect(sheet).to.include('\\footnotesize')
    expect(sheet).to.include('50\\% \\& more\\_')
    expect(sheet).not.to.match(/multicol|topic/)
    expect(sheetOf(notes, { fontSize: 12 })).to.include('[12pt,a4paper]')
    // letters that pdfLaTeX has no font for
    expect(sheetOf(notes, { title: 'गणित' })).not.to.include('center')
  })

  it('makes definitions safe that clash with a package or renew a command', function () {
    const sheet = sheetOf(
      notesOf(
        '\\[ \\square + \\vec{a} \\]',
        '\\newcommand{\\square}{s}\\renewcommand{\\vec}[1]{\\mathbf{#1}}'
      )
    )
    expect(sheet).to.include('\\let\\square\\relax\n\\newcommand{\\square}{s}')
    expect(sheet).to.include('\\providecommand{\\vec}{}\n\\renewcommand{\\vec}')
  })

  it('changes a macro where another document means something else by it', function () {
    const other =
      '\\documentclass{article}\\DeclareMathOperator{\\op}{two}\\begin{document}\\[ \\op y \\]\\end{document}'
    const sheet = sheetOf(
      notesOf('\\[ \\op x \\]', '\\DeclareMathOperator{\\op}{one}', [
        ['other.tex', other],
      ])
    )
    const body = sheet.slice(sheet.indexOf('\\begin{document}'))
    expect(body).to.match(
      /op x\}\n\\let\\op\\relax\n\\newcommand\{\\op\}\{\\operatorname\{two\}\}\n(?:\n\\sheettopic.*\n)?\\sheetformula\{\\op y/
    )
  })

  it('leaves out the steps of slides', function () {
    expect(
      formulasOf(
        '\\[ a \\pause = \\only<2>{b} x_\\alert{12} \\cdot\\uncover<3->{y} \\onslide<1-> \\]'
      )
    ).to.deep.equal(['a = b x_{12} \\cdot y'])
  })

  it('leaves out a formula with a brace too many or too few', function () {
    expect(
      formulasOf('\\[ a_{b \\]\n\n\\[ c} \\]\n\n\\[ \\{ d \\]')
    ).to.deep.equal(['\\{ d'])
  })

  it('keeps the units of the project, and its fonts for other letters', function () {
    const preamble = [
      '\\usepackage{fontspec}\\usepackage{polyglossia}',
      '\\setmainlanguage{hindi}',
      '\\newfontfamily\\devanagarifont{Noto Serif Devanagari}[Script=Devanagari]',
      '\\usepackage{siunitx}',
      '\\DeclareSIUnit{\\year}{\\text{\\ensuremath{yr}}}\\DeclareSIUnit\\month{mo}',
    ].join('\n')
    const latin = sheetOf(
      notesOf('\\section{S}\\[ \\SI{1}{\\year} \\]', preamble)
    )
    expect(latin).to.include(
      '\n\\DeclareSIUnit{\\year}{\\text{\\ensuremath{yr}}}\n'
    )
    expect(latin).not.to.match(/month|fontspec|hindi/)
    const hindi = sheetOf(notesOf('\\section{गति}\\[ v \\]', preamble))
    expect(hindi).to.include(
      [
        '\\usepackage{fontspec}',
        '\\usepackage{polyglossia}',
        '\\setmainlanguage{hindi}',
        '\\newfontfamily\\devanagarifont{Noto Serif Devanagari}[Script=Devanagari]',
      ].join('\n')
    )
  })

  it('never takes the name of a file that is there', function () {
    const folder = (...names: string[]) =>
      ({
        _id: 'root',
        name: 'root',
        docs: names.map(name => ({ _id: name, name })),
        folders: [],
        fileRefs: [],
      }) as any
    expect(freeSheetName(folder('main.tex'))).to.equal('formula-sheet.tex')
    expect(
      freeSheetName(folder('Formula-Sheet.tex', 'formula-sheet-2.tex'))
    ).to.equal('formula-sheet-3.tex')
  })

  it('handles repeated line breaks, unclosed packages and unclosed verbatim quickly', function () {
    const start = performance.now()
    expect(displayForm('\\\\'.repeat(50_000) + 'x', [])).to.have.length(100_001)
    expect(loadedPackages('\\usepackage['.repeat(30_000))).to.deep.equal([])
    expect(maskVerbatim('\\begin{verbatim}\n'.repeat(30_000))).to.have.length(
      510_000
    )
    expect(performance.now() - start).to.be.below(1000)
  })
})
