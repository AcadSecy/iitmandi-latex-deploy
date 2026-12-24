import { expect } from 'chai'
import {
  blockInsertion,
  hasPreamble,
  packageChanges,
  TextChange,
} from '../../frontend/js/block-insertion'
import {
  escapeLabel,
  escapeText,
  expressionProblem,
  functionPlotCode,
  isSafePath,
  parseNumber,
  parseSamples,
  plotPreambleChanges,
  readDataTable,
  tablePlotCode,
} from '../../frontend/js/plot-code'

function apply(doc: string, changes: TextChange[]) {
  let text = doc
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, change.from) + change.insert + text.slice(change.to)
  }
  return text
}

// Inserts a plot the way the controller does
function insertPlot(doc: string, cursor: number, code: string) {
  const { changes, cursor: after } = blockInsertion(
    doc,
    cursor,
    code,
    plotPreambleChanges(doc)
  )
  return { text: apply(doc, changes), cursor: after }
}

const count = (text: string, needle: string) => text.split(needle).length - 1

const labels = { xlabel: '', ylabel: '', caption: '' }

const MAIN =
  '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nHello\n\n\\end{document}\n'

describe('insert plot: escaping', function () {
  it('escapes every LaTeX special character in text', function () {
    expect(escapeText('50% & #1_a {b} ~ ^ \\ $')).to.equal(
      '50\\% \\& \\#1\\_a \\{b\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{} \\$'
    )
  })

  it('keeps math between a pair of dollar signs', function () {
    expect(escapeLabel('Time $t$ (s)')).to.equal('Time $t$ (s)')
    expect(escapeLabel('$x^2_{i}$ in 100%')).to.equal('$x^2_{i}$ in 100\\%')
    expect(escapeLabel('$\\sin(\\theta)$')).to.equal('$\\sin(\\theta)$')
  })

  it('writes signs that the default font has no character for', function () {
    expect(escapeLabel('p < 0.05, |z| > 2')).to.equal(
      'p \\textless{} 0.05, \\textbar{}z\\textbar{} \\textgreater{} 2'
    )
  })

  it('escapes dollar signs that are not a pair or would break the document', function () {
    expect(escapeLabel('Cost ($)')).to.equal('Cost (\\$)')
    expect(escapeLabel('$x}$')).to.equal('\\$x\\}\\$')
    expect(escapeLabel('$a % b$')).to.equal('\\$a \\% b\\$')
    expect(escapeLabel('$x\\$')).to.equal('\\$x\\textbackslash{}\\$')
    expect(escapeLabel('$$')).to.equal('\\$\\$')
  })
})

describe('insert plot: functions', function () {
  it('accepts PGF math expressions', function () {
    for (const expression of [
      'x^2',
      'sin(x) + cos(2*x)',
      'exp(-x^2/2)/sqrt(2*pi)',
      'max(x, 0)',
      '1e-3*x',
      'x < 0 ? -x : x',
      '!(x > 0)',
    ]) {
      expect(expressionProblem(expression), expression).to.be.null
    }
  })

  it('names what is wrong with an expression', function () {
    expect(expressionProblem(' ')).to.deep.equal({ kind: 'empty' })
    expect(expressionProblem('x^2}')).to.deep.equal({
      kind: 'character',
      character: '}',
    })
    expect(expressionProblem('x % 2')).to.deep.equal({
      kind: 'character',
      character: '%',
    })
    expect(expressionProblem('sin(x')).to.deep.equal({ kind: 'brackets' })
    expect(expressionProblem('x)(')).to.deep.equal({ kind: 'brackets' })
    expect(expressionProblem('y^2')).to.deep.equal({ kind: 'name', name: 'y' })
    expect(expressionProblem('sinx')).to.deep.equal({
      kind: 'name',
      name: 'sinx',
    })
  })

  it('finds expressions that PGF cannot read', function () {
    const kinds: Record<string, string> = {
      '2x': 'multiply',
      '2(x+1)': 'multiply',
      'x x': 'multiply',
      '(x)(x)': 'multiply',
      'x^': 'incomplete',
      'x+': 'incomplete',
      '*x': 'incomplete',
      'sin()': 'incomplete',
      'sin x': 'incomplete',
      'pow(x)': 'incomplete',
      'x, 2': 'incomplete',
      'x > 0 ? 1': 'incomplete',
      'x..2': 'incomplete',
      // LaTeX never finishes with a single argument
      'max(x)': 'incomplete',
      // PGF has no code for it in a plot
      'frac(x)': 'name',
    }
    for (const [expression, kind] of Object.entries(kinds)) {
      expect(expressionProblem(expression)?.kind, expression).to.equal(kind)
    }
    expect(expressionProblem('2x')).to.deep.equal({
      kind: 'multiply',
      text: '2x',
    })
  })

  it('reads numbers for the domain and the samples', function () {
    expect(parseNumber(' -2 ')).to.equal(-2)
    expect(parseNumber('2.5')).to.equal(2.5)
    expect(parseNumber('.5')).to.equal(0.5)
    expect(parseNumber('2e3')).to.be.null
    expect(parseNumber('two')).to.be.null
    expect(parseNumber('')).to.be.null
    expect(parseSamples('100')).to.equal(100)
    expect(parseSamples('1')).to.be.null
    expect(parseSamples('501')).to.be.null
    expect(parseSamples('10.5')).to.be.null
  })

  it('writes a complete figure with an axis', function () {
    expect(
      functionPlotCode({
        expression: 'x^2',
        from: -2,
        to: 2,
        samples: 100,
        xlabel: '$x$',
        ylabel: 'Area (m^2)',
        caption: 'A parabola, 100% smooth',
      })
    ).to.equal(
      [
        '\\begin{figure}[htbp]',
        '    \\centering',
        '    \\begin{tikzpicture}',
        '        \\begin{axis}[',
        '            xlabel={$x$},',
        '            ylabel={Area (m\\textasciicircum{}2)},',
        '        ]',
        '            \\addplot[blue, thick, domain=-2:2, samples=100] {x^2};',
        '        \\end{axis}',
        '    \\end{tikzpicture}',
        '    \\caption{A parabola, 100\\% smooth}',
        '\\end{figure}',
      ].join('\n')
    )
  })

  it('leaves out empty labels and the caption', function () {
    const code = functionPlotCode({
      ...labels,
      expression: '  x  +  1 ',
      from: 0,
      to: 1.5,
      samples: 20,
    })
    expect(code).to.include('        \\begin{axis}\n')
    expect(code).to.include('{x + 1};')
    expect(code).to.include('domain=0:1.5')
    expect(code).not.to.include('caption')
  })

  it('uses radians for trigonometric functions', function () {
    const code = functionPlotCode({
      ...labels,
      expression: 'sin(x)',
      from: -3,
      to: 3,
      samples: 100,
    })
    expect(code).to.include('trig format plots=rad,')
    expect(
      functionPlotCode({
        ...labels,
        expression: 'x',
        from: 0,
        to: 1,
        samples: 2,
      })
    ).not.to.include('trig format')
  })

  it('leaves degrees to functions written for PGF', function () {
    const isRadians = (expression: string) =>
      functionPlotCode({
        ...labels,
        expression,
        from: 0,
        to: 1,
        samples: 2,
      }).includes('trig format plots=rad,')
    expect(isRadians('sin(deg(x))')).to.be.false
    expect(isRadians('x*cos(2*(deg(pi*x)))')).to.be.false
    expect(isRadians('rad(atan(x))')).to.be.false
    // the angle in degrees of a slope
    expect(isRadians('deg(atan(x))')).to.be.true
    expect(isRadians('sin(rad(x))')).to.be.true
  })
})

describe('insert plot: data files', function () {
  it('reads the header row of a .csv file', function () {
    expect(readDataTable('t,v\n0,1\n1,2\n', 'data.csv')).to.deep.equal({
      separator: 'comma',
      skip: 0,
      columns: [
        { index: 0, name: 't', key: 't' },
        { index: 1, name: 'v', key: 'v' },
      ],
    })
  })

  it('skips comments and blank lines and finds the separator', function () {
    const table = readDataTable(
      '% measured on Monday\n\n# raw\ntime;volt\r\n1;2\r\n',
      'data.csv'
    )!
    expect(table.separator).to.equal('semicolon')
    expect(table.columns.map(column => column.key)).to.deep.equal([
      'time',
      'volt',
    ])
    expect(readDataTable('a\tb\n1\t2', 'data.tsv')!.separator).to.equal('tab')
    expect(readDataTable('% only a comment\n', 'data.csv')).to.be.null
  })

  it('uses column numbers when names are unsafe or missing', function () {
    const table = readDataTable('\uFEFFt,"v",time (s),x_1,2nd\n', 'data.csv')!
    expect(table.columns).to.deep.equal([
      // a byte order mark would be part of the name
      { index: 0, name: 't', key: null },
      { index: 1, name: 'v', key: null },
      { index: 2, name: 'time (s)', key: null },
      { index: 3, name: 'x_1', key: 'x_1' },
      { index: 4, name: '2nd', key: null },
    ])
    // a first row of numbers is data, not a header
    expect(readDataTable('1,2.5,-3e2\n', 'data.csv')!.columns).to.deep.equal([
      { index: 0, name: null, key: null },
      { index: 1, name: null, key: null },
      { index: 2, name: null, key: null },
    ])
  })

  it('skips a header or a row of units that pgfplots cannot read', function () {
    const code = (text: string) => {
      const table = readDataTable(text, 'data.csv')!
      return tablePlotCode({
        ...labels,
        path: 'data.csv',
        separator: table.separator,
        skip: table.skip,
        x: table.columns[0],
        y: table.columns[1],
      })
    }
    const units = code('% lab 3\nt,v\ns,V\n0,1\n1,2\n')
    expect(units).to.include(
      '[x index=0, y index=1, col sep=comma, skip first n=3, header=false]'
    )
    expect(units).to.include('xlabel={t},')
    expect(code('Run #,v\n1,2\n')).to.include('skip first n=1, header=false]')
    expect(code('Yield (%),Time (s)\n50,1\n')).to.include(
      'skip first n=1, header=false]'
    )
    expect(code('Yield (%),Time (s)\n50,1\n')).to.include(
      'xlabel={Yield (\\%)},'
    )
    // a column of text beside the numbers is not a row of units
    expect(code('t,v\nstart,1\n1,2\n')).not.to.include('skip')
  })

  it('refuses file names LaTeX cannot read', function () {
    expect(isSafePath('data.csv')).to.be.true
    expect(isSafePath('results/run_2-a.csv')).to.be.true
    expect(isSafePath('my data.csv')).to.be.false
    expect(isSafePath('50%.csv')).to.be.false
    expect(isSafePath('../data.csv')).to.be.false
  })

  it('writes an \\addplot table with the chosen columns', function () {
    const table = readDataTable('t,v\n0,1\n', 'data.csv')!
    const code = tablePlotCode({
      ...labels,
      path: 'data.csv',
      separator: table.separator,
      skip: table.skip,
      x: table.columns[0],
      y: table.columns[1],
    })
    expect(code).to.include(
      '            \\addplot table[x=t, y=v, col sep=comma]{data.csv};'
    )
    // the column names are the default axis labels
    expect(code).to.include('xlabel={t},')
    expect(code).to.include('ylabel={v},')
  })

  it('refers to columns by number and escapes names used as labels', function () {
    const table = readDataTable('time (s);50% $v$\n', 'data.csv')!
    const code = tablePlotCode({
      ...labels,
      ylabel: 'Voltage $V$',
      path: 'lab/data.csv',
      separator: table.separator,
      skip: table.skip,
      x: table.columns[0],
      y: table.columns[1],
    })
    expect(code).to.include(
      '\\addplot table[x index=0, y index=1, col sep=semicolon, skip first n=1, header=false]{lab/data.csv};'
    )
    expect(code).to.include('xlabel={time (s)},')
    expect(code).to.include('ylabel={Voltage $V$},')
  })
})

describe('insert plot: preamble and insertion', function () {
  it('loads pgfplots with a compat level once', function () {
    const first = insertPlot(MAIN, MAIN.indexOf('\n\n') + 1, 'PLOT')
    expect(first.text).to.equal(
      '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n\\begin{document}\nHello\nPLOT\n\n\\end{document}\n'
    )
    expect(first.text.slice(0, first.cursor).endsWith('PLOT')).to.be.true

    const second = insertPlot(first.text, first.cursor, 'PLOT')
    expect(count(second.text, '\\usepackage{pgfplots}')).to.equal(1)
    expect(count(second.text, '\\pgfplotsset')).to.equal(1)
    expect(count(second.text, 'PLOT')).to.equal(2)
  })

  it('ignores a pgfplots package in a comment, and keeps one already loaded', function () {
    const commented = MAIN.replace(
      '\\usepackage{amsmath}',
      '\\usepackage{amsmath} % \\usepackage{pgfplots}'
    )
    expect(
      count(insertPlot(commented, commented.length, 'P').text, 'pgfplotsset')
    ).to.equal(1)
    for (const line of [
      '\\usepackage{pgfplots}',
      '\\usepackage{tikz,pgfplots}',
      '\\usepackage{pgfplotstable}',
    ]) {
      const loaded = MAIN.replace('\\usepackage{amsmath}', line)
      expect(plotPreambleChanges(loaded), line).to.deep.equal([])
    }
  })

  it('inserts at the cursor without preamble changes in a file without a preamble', function () {
    const chapter = '\\section{Results}\nText here.\n'
    expect(hasPreamble(chapter)).to.be.false
    expect(hasPreamble(MAIN)).to.be.true
    const at = chapter.indexOf('Text') + 4
    expect(insertPlot(chapter, at, 'PLOT').text).to.equal(
      '\\section{Results}\nText\nPLOT\n here.\n'
    )
  })

  it('moves a cursor in the preamble into the document body', function () {
    const { text, cursor } = insertPlot(MAIN, 0, 'PLOT')
    expect(text).to.include('\\begin{document}\nPLOT\nHello')
    expect(text.slice(cursor - 4, cursor)).to.equal('PLOT')
  })

  it('moves a cursor after \\end{document} to just before it', function () {
    const { text } = insertPlot(MAIN + 'notes', MAIN.length + 5, 'PLOT')
    expect(text).to.include('PLOT\n\\end{document}')
  })

  it('adds extra lines only after a new package line', function () {
    expect(packageChanges(MAIN, 'tikz-cd')).to.deep.equal([
      {
        from: MAIN.indexOf('\\begin'),
        to: MAIN.indexOf('\\begin'),
        insert: '\\usepackage{tikz-cd}\n',
      },
    ])
  })
})
