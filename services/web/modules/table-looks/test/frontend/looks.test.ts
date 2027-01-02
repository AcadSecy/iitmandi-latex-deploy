import { expect } from 'chai'
import { COLOURS, latexColour, screenColour } from '../../frontend/js/colours'
import { findLooksTable, plainTables } from '../../frontend/js/find-table'
import { contentsOf } from '../../frontend/js/contents'
import { numberColumn, numberFormat } from '../../frontend/js/numbers'
import { missingLines, packageChanges } from '../../frontend/js/packages'
import { inDocument, look, RESULTS, stateOf } from './helpers'

const r = String.raw
const GROUPS = r`\begin{table}
  \centering
  \begin{ta¦bular}{|c|c|c|r|}
    \hline
    \multirow{2}{*}{Sample} & \multicolumn{2}{c|}{Strength} & Time \\ \cline{2-3}
     & Yield & Tensile & (s) \\ \hline
    \multirow{2}{*}{Steel} & 250.5 & 400 & 12345 \\ \cline{2-4}
     & 260.1 & 410 & -3 \\ \hline
    Copper & 70 & 220 & -- \\ \hline
  \end{tabular}
\end{table}`

describe('applyLook', function () {
  it('writes clean rules in place of a grid', function () {
    expect(look(inDocument(RESULTS), 'clean').text).to.equal(
      inDocument(
        r`\begin{table}[htbp]
  \centering
  \caption{Alloys}
  \label{tab:alloys}
  \begin{tabular}{lcc}
    \toprule
    Alloy & Density & Strength \\ \midrule
    Al 6061 & 2.70 & 276 \\
    Ti-6Al-4V & 4.43 & 880 \\
    Steel & 7.9 & 1250 \\ \bottomrule
  \end{tabular}
\end{table}`,
        '\\usepackage{booktabs}\n'
      )
    )
  })

  it('makes a grid that leaves out cells over several rows', function () {
    const { table } = look(inDocument(GROUPS), 'grid')
    expect(table).to.contain(r`\begin{tabular}{|c|c|c|r|}`)
    expect(table).to.contain(
      r`\multicolumn{2}{c|}{Strength} & Time \\ \cline{2-4}`
    )
    expect(table).to.contain(r`12345 \\ \cline{2-4}`)
    expect(table.match(/\\hline/g)).to.have.length(4)
  })

  it('keeps the lines of the head under its groups', function () {
    const { table } = look(inDocument(GROUPS), 'clean')
    expect(table).to.contain(
      r`\multicolumn{2}{c}{Strength} & Time \\ \cmidrule(lr){2-3}`
    )
    expect(table).to.contain(r`12345 \\`)
    expect(table.match(/\\midrule/g)).to.have.length(1)
  })

  it('keeps a few lines that divide the rows into groups', function () {
    const body = (rules: string[]) =>
      `\\begin{ta¦bular}{l}\nh \\\\ \\hline\n${rules.map((rule, i) => `${i} \\\\ ${rule}`.trim()).join('\n')}\n\\end{tabular}`
    const lines = (rules: string[]) =>
      look(inDocument(body(rules)), 'clean').table.match(/\\midrule/g)!.length
    expect(lines(['', '', '\\hline', '', '', ''])).to.equal(2)
    expect(lines(['\\hline', '\\hline', '\\hline', '\\hline'])).to.equal(1)
  })

  it('counts a line inside the head for the stripes', function () {
    const plain = GROUPS.replaceAll(/\\multirow\{2\}\{\*\}\{(\w+)\}/g, '$1')
    expect(look(inDocument(plain), 'stripes').table).to.contain(
      r`\rowcolors{4}{}{blue!60!cyan!9}`
    )
    expect(look(inDocument(plain), 'modern').table).to.contain(
      r`\rowcolors{3}{blue!60!cyan!9}{}`
    )
    expect(look(inDocument(RESULTS), 'stripes').table).to.contain(
      r`\rowcolors{2}{}{blue!60!cyan!9}`
    )
  })

  it('has no colours where they would cover a cell', function () {
    expect(look(inDocument(GROUPS), 'stripes').reason).to.equal('multirow')
    expect(look(inDocument(GROUPS), 'colour').reason).to.equal('multirow')
    expect(look(inDocument(GROUPS), 'numbers').reason).to.equal(null)
  })

  it('has no stripes with a cell that has lines of its own', function () {
    const table = RESULTS.replace('Density', '\\makecell{Density\\\\in g}')
    for (const id of ['stripes', 'modern'] as const) {
      expect(look(inDocument(table), id).reason).to.equal('lines')
    }
    expect(look(inDocument(table), 'colour').reason).to.equal(null)
  })

  it('lines up decimal points and puts braces around the heads', function () {
    const { table } = look(inDocument(GROUPS), 'numbers')
    expect(table.replace(/\s+/g, ' ')).to.contain(
      r`{ c S[table-format=3.1] S[table-format=3.0] S[table-format=-5.0, group-digits=none] }`
    )
    expect(table).to.contain(r` & {Yield} & {Tensile} & {(s)} \\`)
    expect(table).to.contain(r`Copper & 70 & 220 & {--} \\`)
  })

  it('takes white text away again with the dark head', function () {
    const dark = look(inDocument(RESULTS), 'modern')
    expect(dark.table).to.contain(
      r`\textcolor{white}{Alloy} & \textcolor{white}{Density}`
    )
    const again = look(
      dark.text.replace('\\begin{tabular}', '\\begin{ta¦bular}'),
      'clean',
      { air: 1 }
    )
    expect(again.table.replace(/\s+/g, ' ')).to.equal(
      look(inDocument(RESULTS), 'clean').table.replace(/\s+/g, ' ')
    )
  })

  it('moves the caption with its label', function () {
    const below = look(inDocument(RESULTS), 'clean', { caption: 'below' })
    expect(below.table).to.match(
      /\\centering\n {2}\\begin\{tabular\}[^]*\\end\{tabular\}\n {2}\\caption\{Alloys\}\n {2}\\label\{tab:alloys\}\n\\end\{table\}$/
    )
    const above = look(
      below.text.replace('\\begin{tabular}', '\\begin{ta¦bular}'),
      'clean',
      { caption: 'above' }
    )
    expect(above.table).to.equal(look(inDocument(RESULTS), 'clean').table)
  })

  it('puts a tabular in the text into braces, and takes them away', function () {
    const source = inDocument(
      'Text\n\n\\begin{ta¦bular}{cc}a & b \\\\ c & d\\end{tabular}'
    )
    const striped = look(source, 'stripes').text
    expect(striped).to.contain(
      '{\\renewcommand{\\arraystretch}{1.15}%\n\\rowcolors{2}{}{blue!60!cyan!9}%\n\\begin{tabular}{cc}\n  \\hline\n  a & b \\\\\n  \\hline\n  c & d \\\\\n  \\hline\n\\end{tabular}}'
    )
    const clean = look(
      striped.replace('\\begin{tabular}', '\\begin{ta¦bular}'),
      'clean',
      { air: 1 }
    ).text
    expect(clean).to.contain('Text\n\n\\begin{tabular}{cc}\n  \\toprule')
    expect(clean).to.contain('\\end{tabular}\n\\end{document}')
  })

  it('works inside a box and on tables as wide as the line', function () {
    const { text, reading } = look(
      inDocument(r`\begin{sidewaystable}
\resizebox{\textwidth}{!}{%
\begin{tabularx}{\linewidth}{l|X}
\hline
a¦ & b % last
\end{tabularx}}
\caption{K}
\end{sidewaystable}`),
      'clean',
      { headRows: 0, caption: 'above' }
    )
    expect(reading.canMoveCaption).to.equal(true)
    expect(text).to.contain(r`\begin{sidewaystable}
\caption{K}
\resizebox{\textwidth}{!}{%
\begin{tabularx}{\linewidth}{lX}
\toprule
a & b \\ % last
\bottomrule
\end{tabularx}}
\end{sidewaystable}`)
  })

  it('does not let \\\\ take the next cell for its argument', function () {
    expect(
      look(
        inDocument(
          '\\begin{ta¦bular}{l}\nh \\\\ \\hline\na \\\\ \\hline\n[b] \\\\ \\hline\n\\end{tabular}'
        ),
        'clean'
      ).table
    ).to.contain('a \\\\\n{}[b] \\\\')
  })

  it('says why it leaves other kinds of tables alone', function () {
    const found = findLooksTable(
      stateOf(inDocument('\\begin{longtable}{l}a¦\\end{longtable}'))
    )
    expect(found.kind).to.equal('problem')
  })
})

describe('plainTables', function () {
  it('keeps every place', function () {
    const doc = r`\begin{landscape}\scalebox{0.8}[1]{\begin{tabular*}{\textwidth}{@{\extracolsep{\fill}}l}a\end{tabular*}}\end{landscape}`
    const plain = plainTables(doc)
    expect(plain).to.have.length(doc.length)
    expect(plain.trim()).to.match(
      /^\\begin\{tabular\} +\{@\{\\extracolsep\{\\fill\}\}l\}a *\\end\{tabular\}$/
    )
  })
})

describe('numberFormat', function () {
  it('takes only numbers that print as they are', function () {
    expect(numberFormat(['1.5', '-22.25', '', '--'])).to.deep.equal({
      sign: true,
      before: 2,
      after: 2,
    })
    for (const other of [
      '1,5',
      '007',
      '1e5',
      '5.',
      '.5',
      '+5',
      '$5$',
      '5%',
      'x',
    ]) {
      expect(numberFormat(['1.5', other]), other).to.equal(null)
    }
    expect(numberFormat(['--', ''])).to.equal(null)
    expect(numberColumn({ sign: false, before: 1, after: 2 })).to.equal(
      'S[table-format=1.2]'
    )
  })
})

describe('the colours', function () {
  it('look the same on the screen and in LaTeX', function () {
    expect(latexColour('blue', 'head')).to.equal('blue!60!cyan!18')
    expect(screenColour('blue', 'head')).to.equal('rgb(209, 227, 255)')
    // white text on the dark ones has a contrast of at least 4.5
    for (const colour of COLOURS) {
      const [red, green, blue] = screenColour(colour, 'dark')
        .match(/\d+/g)!
        .map(part => {
          const value = Number(part) / 255
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4
        })
      const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue
      expect(1.05 / (light + 0.05), colour).to.be.greaterThan(4.5)
    }
  })
})

describe('packages for colours', function () {
  const load = (preamble: string) => {
    const doc = `${preamble}\n\\begin{document}\n\\end{document}\n`
    let text = doc
    for (const { from, to, insert } of [
      ...packageChanges(doc, [], true),
    ].reverse()) {
      text = text.slice(0, from) + insert + text.slice(to)
    }
    return text.split('\n\\begin{document}')[0]
  }

  it('loads xcolor first in a simple document', function () {
    expect(
      load('\\documentclass[a4paper]{article} % main\n\\usepackage{tikz}')
    ).to.equal(
      '\\documentclass[a4paper]{article} % main\n\\usepackage[table]{xcolor}\n\\usepackage{tikz}'
    )
  })

  it('gives the option before the class when xcolor may be there already', function () {
    for (const preamble of [
      '\\documentclass{article}\n\\usepackage[dvipsnames]{xcolor}',
      '\\documentclass{beamer}',
    ]) {
      expect(load(preamble)).to.equal(
        `\\PassOptionsToPackage{table}{xcolor}\n${preamble}`
      )
    }
    expect(
      load('% !TEX program = xelatex\n\\documentclass{IEEEtran}')
    ).to.match(
      /^% !TEX program = xelatex\n\\PassOptionsToPackage\{table\}\{xcolor\}\n\\documentclass\{IEEEtran\}\n\\usepackage\{xcolor\}$/
    )
  })

  it('adds nothing when the option is there', function () {
    for (const preamble of [
      '\\documentclass{article}\n\\usepackage[dvipsnames, table]{xcolor}',
      '\\documentclass[xcolor={dvipsnames,table}]{beamer}',
      '\\documentclass[xcolor=table]{beamer}',
      '\\PassOptionsToPackage{table}{xcolor}\n\\documentclass{beamer}',
    ]) {
      expect(load(preamble)).to.equal(preamble)
    }
  })

  it('says what the main file needs', function () {
    expect(missingLines(null, ['booktabs'], true)).to.deep.equal([
      '\\usepackage[table]{xcolor}',
      '\\usepackage{booktabs}',
    ])
    expect(
      missingLines(
        '\\documentclass{article}\n\\usepackage{booktabs,xcolor}\n\\begin{document}',
        ['booktabs'],
        true
      )
    ).to.deep.equal(['\\PassOptionsToPackage{table}{xcolor}'])
  })

  it('keeps package edits before \\begin{document} on a single-line document', function () {
    const doc =
      '\\documentclass{article}\\begin{document}\\begin{tabular}{lr}A & B \\\\ 1 & 2 \\\\\\end{tabular}\\end{document}'
    const changes = packageChanges(doc, ['booktabs'], false)
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes).to.have.length(1)
    expect(changes[0].to).to.be.at.most(bodyStart)
  })
})

describe('contentsOf', function () {
  it('notices a lost cell, comment or caption', function () {
    const table = RESULTS.replace('¦', '')
    for (const [from, to] of [
      ['276', '27'],
      [' & 880', ''],
      ['\\label{tab:alloys}', ''],
      ['Alloys', 'Alloy'],
    ]) {
      expect(contentsOf(table.replace(from, to)), from).not.to.equal(
        contentsOf(table)
      )
    }
  })

  it('does not overlap the body when everything is on one line', function () {
    const doc =
      '\\documentclass{article}\\begin{document}\\begin{tabular}{c}a\\\\\\end{tabular}\\end{document}\n'
    const changes = packageChanges(doc, ['booktabs'], false)
    const bodyStart = doc.indexOf('\\begin{document}')
    expect(changes.length).to.be.greaterThan(0)
    expect(changes.every(change => change.to <= bodyStart)).to.equal(true)
  })
})
