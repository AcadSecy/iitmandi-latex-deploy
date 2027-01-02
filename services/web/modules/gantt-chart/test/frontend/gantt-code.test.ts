import { expect } from 'chai'
import {
  chartHeight,
  cleanLabel,
  columnDate,
  GanttChart,
  ganttCode,
  headerRows,
  linkShape,
  GANTT_NEEDS,
  MAX_COLUMNS,
  nameColumn,
  roomFor,
  Row,
  SCALES,
  STYLES,
} from '../../frontend/js/gantt-code'
import {
  chartAt,
  parseGantt,
  unescapeLabel,
} from '../../frontend/js/gantt-parse'
import { setColumns, setScale } from '../../frontend/js/gantt-edit'
import { starter, STARTERS } from '../../frontend/js/gantt-starters'
import { chartReplacement } from '../../frontend/js/chart-replacement'
import { chartSetting } from '../../frontend/js/chart-setting'
import { escapeLabel } from '../../../insert-plot/frontend/js/plot-code'

const now = new Date(2026, 7, 1)
const lab = starter('lab', now)
const btech = starter('btech', now)
const phd = starter('phd', now)

const row = (values: Partial<Row>): Row => ({
  id: 1,
  kind: 'task',
  name: 'A',
  start: 1,
  end: 2,
  progress: 0,
  after: null,
  ...values,
})
const body = (chart: GanttChart) => {
  const code = ganttCode(chart)!
  return code
    .slice(code.indexOf(']{1}'))
    .split('\n')
    .map(line => line.trim())
}

describe('ganttCode', function () {
  it('writes a chart of weeks in a figure', function () {
    const chart = {
      ...lab,
      rows: [row({}), row({ id: 2, after: 1, start: 3, end: 4 })],
    }
    expect(body(chart)).to.deep.equal([
      ']{1}{12}',
      '\\gantttitle{Week}{12} \\\\',
      '\\gantttitlelist{1,...,12}{1} \\\\',
      '\\ganttbar[name=t1]{A}{1}{2} \\\\',
      '\\ganttbar[name=t2]{A}{3}{4}',
      '\\draw[/pgfgantt/link] (t1.south east) -- (t2.north west);',
      '\\end{ganttchart}',
      '\\caption{Work plan}',
      '\\label{fig:work-plan}',
      '\\end{figure}',
    ])
  })

  it('writes years and months with their real names', function () {
    const lines = body(btech)
    expect(lines[1]).to.equal(
      '\\gantttitle{2026}{5} \\gantttitle{2027}{5} \\\\'
    )
    expect(lines[2]).to.equal(
      '\\gantttitlelist{Aug,Sep,Oct,Nov,Dec,Jan,Feb,Mar,Apr,May}{1} \\\\'
    )
    expect(ganttCode(btech)).to.include('title list options={var=\\x}')
  })

  it('writes no option for kinds of rows that are not there', function () {
    const code = ganttCode({ ...lab, rows: [row({})] })!
    expect(code).to.not.match(/milestone|group|link|incomplete|ganttaccent/)
  })

  it('writes progress only when it is shown', function () {
    const rows = [row({ progress: 40 }), row({ id: 2, kind: 'milestone' })]
    expect(ganttCode({ ...lab, rows })).to.not.include('progress')
    const code = ganttCode({ ...lab, rows, showProgress: true })!
    expect(code).to.include('\\ganttbar[progress=40]{A}{1}{2}')
    expect(code).to.include('\\ganttmilestone{A}{2}')
  })

  it('leaves out the figure', function () {
    const code = ganttCode({ ...lab, float: null })!
    expect(code).to.match(/^\\begin\{center\}\n/)
    expect(code).to.match(/\\end\{ganttchart\}\n\\end\{center\}$/)
    expect(code).to.not.match(/caption|label\{/)
  })

  it('writes no label without a caption, and cleans the label', function () {
    expect(ganttCode({ ...lab, caption: ' ' })).to.not.include('\\label')
    expect(cleanLabel(' fig:my plan_1}%')).to.equal('fig:my-plan-1')
  })

  it('escapes names and keeps math', function () {
    const code = ganttCode({
      ...lab,
      rows: [row({ name: '50% of H$_2$O & #1 {x}\\y $' })],
    })
    expect(code).to.include(
      '{50\\% of H\\$\\_2\\$O \\& \\#1 \\{x\\}\\textbackslash{}y \\$}'
    )
    expect(ganttCode({ ...lab, rows: [row({ name: 'H$_2$O' })] })).to.include(
      '{H$_2$O}'
    )
  })

  it('gives nothing without rows', function () {
    expect(ganttCode({ ...lab, rows: [] })).to.equal(null)
  })

  it('never makes the names and the columns wider than the line', function () {
    for (const scale of SCALES) {
      for (const columns of [2, 7, MAX_COLUMNS[scale]]) {
        for (const name of ['A', 'Long '.repeat(18), 'W'.repeat(90)]) {
          const code = ganttCode({
            ...lab,
            scale,
            columns,
            rows: [row({ name }), row({ id: 2, kind: 'group', name })],
          })!
          const unit = Number(/x unit=([\d.]+)\\linewidth/.exec(code)![1])
          const widths = [...code.matchAll(/text width=([\d.]+)\\linewidth/g)]
          const widest = Math.max(...widths.map(match => Number(match[1])))
          expect(unit * columns + widest).to.be.within(0.9, 0.98)
        }
      }
    }
  })

  it('gives long names more room and higher rows', function () {
    const short = nameColumn([row({ name: 'Report' })])
    const long = nameColumn([
      row({ name: 'A rather long name for a task that goes on for a while' }),
    ])
    expect(short.lines).to.equal(1)
    expect(long.lines).to.be.greaterThan(1)
    expect(long.part).to.be.greaterThan(short.part)
  })

  it('fits the starters on a slide when they are small', function () {
    for (const { id } of STARTERS) {
      const chart = { ...starter(id, now), compact: true }
      expect(chartHeight(chart)).to.be.lessThan(roomFor(chart))
    }
  })
})

describe('titles of a Gantt chart', function () {
  it('counts years across the turn of the year', function () {
    expect(columnDate(btech, 5)).to.deep.equal({ year: 2026, part: 12 })
    expect(columnDate(btech, 6)).to.deep.equal({ year: 2027, part: 1 })
    expect(columnDate(phd, 3)).to.deep.equal({ year: 2027, part: 1 })
  })

  it('groups many weeks', function () {
    const { bottom } = headerRows({ ...lab, columns: 26 })
    expect(bottom.map(({ text }) => text)).to.deep.equal([
      '1--4',
      '5--8',
      '9--12',
      '13--16',
      '17--20',
      '21--24',
      '25--26',
    ])
    expect(headerRows({ ...lab, columns: 49 }).bottom.pop()).to.deep.equal({
      text: '49',
      span: 1,
    })
  })

  it('covers every column exactly', function () {
    for (const scale of SCALES) {
      for (let columns = 2; columns <= MAX_COLUMNS[scale]; columns++) {
        const { top, bottom } = headerRows({ ...lab, scale, columns })
        for (const cells of [top, bottom]) {
          expect(cells.reduce((sum, { span }) => sum + span, 0)).to.equal(
            columns
          )
        }
      }
    }
  })
})

describe('linkShape', function () {
  it('goes straight down, across or around', function () {
    const first = row({ end: 4 })
    expect(linkShape(first, row({ start: 5, end: 6 }))).to.equal('straight')
    expect(linkShape(first, row({ start: 7, end: 8 }))).to.equal('corner')
    expect(linkShape(first, row({ start: 3, end: 8 }))).to.equal('around')
    expect(
      linkShape(first, row({ kind: 'milestone', start: 4, end: 4 }))
    ).to.equal('straight')
  })

  it('is drawn upwards when the second row is above', function () {
    const rows = [row({ id: 2, start: 3, end: 4, after: 1 }), row({})]
    expect(ganttCode({ ...lab, rows })).to.include(
      '(t2.north east) -- (t1.south west)'
    )
  })
})

describe('parseGantt', function () {
  const same = (chart: GanttChart) => {
    const code = ganttCode(chart)!
    const read = parseGantt(code, now)
    expect(read, code).to.not.equal(null)
    expect(read!.lookChanged).to.equal(false)
    expect(ganttCode(read!.chart)).to.equal(code)
    return read!.chart
  }

  it('reads back every starter just as it was', function () {
    for (const { id } of STARTERS) {
      const chart = starter(id, now)
      expect(same(chart)).to.deep.equal(chart)
    }
  })

  it('reads back every scale, length, start and style', function () {
    for (const scale of SCALES) {
      for (let columns = 2; columns <= MAX_COLUMNS[scale]; columns++) {
        const startPart =
          scale === 'quarters' ? (columns % 4) + 1 : (columns % 12) + 1
        const chart = {
          ...setColumns(setScale(lab, scale), columns),
          startPart,
          startYear: 2031,
          style: STYLES[columns % STYLES.length].id,
          compact: columns % 2 === 0,
          showProgress: columns % 3 === 0,
        }
        const read = same(chart)
        expect(read.style).to.equal(chart.style)
        expect(read.compact).to.equal(chart.compact)
        if (scale === 'months' || scale === 'quarters') {
          expect([read.startYear, read.startPart]).to.deep.equal([
            2031,
            startPart,
          ])
        }
      }
    }
  })

  it('reads back names with special characters and math', function () {
    const names = [
      '100% & #1_a ^ ~ {b} $5 \\ <c> |d|',
      'H$_2$O and $\\alpha^{2}$',
      'Prüfung, Übung [x] =',
      '\\textbackslash{} \\%',
      '',
    ]
    const chart = {
      ...lab,
      caption: names[0],
      rows: names.map((name, i) => row({ id: i + 1, name })),
    }
    const read = same(chart)
    expect(read.rows.map(({ name }) => name)).to.deep.equal(names)
    expect(read.caption).to.equal(names[0])
    for (const name of names) {
      expect(unescapeLabel(escapeLabel(name))).to.equal(name)
    }
  })

  it('keeps the place of the float and other indentation', function () {
    const code = ganttCode({ ...lab, float: 'figure*[!t]' })!
      .split('\n')
      .map(line => `\t${line.trim()} `)
      .join('\r\n\r\n')
    expect(parseGantt(code, now)!.chart.float).to.equal('figure*[!t]')
  })

  it('says when sizes or colours were changed by hand', function () {
    const code = ganttCode(lab)!
    const colour = code.replace(/\{HTML\}\{\w+\}/, '{HTML}{123456}')
    expect(parseGantt(colour)!.lookChanged).to.equal(true)
    const unit = code.replace(/x unit=[\d.]+/, 'x unit=0.03')
    expect(parseGantt(unit)!.lookChanged).to.equal(true)
  })

  it('refuses charts with anything it could not write again', function () {
    const code = ganttCode(btech)!
    const changes: [string | RegExp, string][] = [
      ['\\centering', '\\centering\n\\small'],
      ['\\centering', '\\centering % mine'],
      ['{Literature survey}{1}{2}', '{Literature survey}{2}{1}'],
      ['{Literature survey}{1}{2}', '{Literature survey}{1}{99}'],
      ['{Literature survey}', '{\\emph{Literature} survey}'],
      ['{Literature survey}', '{Literature $x$ survey \\$}\\ganttbar{x}'],
      ['\\ganttbar{Literature', '\\ganttbar[bar/.style=red]{Literature'],
      ['{May}', '{June}'],
      [',May', ',June'],
      ['  \\end{ganttchart}', '\\ganttvrule{Now}{3}\n\\end{ganttchart}'],
      ['\\end{figure}', '\\footnotesize Note\n\\end{figure}'],
      [' -- (t4.north west)', ' -- (t9.north west)'],
    ]
    let refused = 0
    for (const [from, to] of changes) {
      const changed = code.replace(from, to)
      if (changed === code) continue
      refused++
      expect(parseGantt(changed), to).to.equal(null)
    }
    expect(refused).to.be.greaterThan(8)
    expect(parseGantt('')).to.equal(null)
    expect(parseGantt('\\begin{ganttchart}{1}{3}\n\\end{ganttchart}')).to.equal(
      null
    )
  })
})

describe('chartAt', function () {
  const code = ganttCode(lab)!
  const doc = `Before\n\n${code}\n\nAfter`

  it('finds the chart around the cursor, up to its end', function () {
    const from = doc.indexOf('\\begin{figure}')
    const to = from + code.length
    for (const cursor of [from, from + 200, to]) {
      expect(chartAt(doc, cursor)).to.deep.equal({ from, to, code })
    }
    expect(chartAt(doc, from - 1)).to.equal(null)
    expect(chartAt(doc, to + 1)).to.equal(null)
  })

  it('finds a chart without a figure, and no other figures or comments', function () {
    const bare = 'x \\begin{ganttchart}{1}{3}\\end{ganttchart} y'
    expect(chartAt(bare, 8)!.code).to.equal(bare.slice(2, -2))
    const figure = '\\begin{figure}\\end{figure}'
    expect(chartAt(figure, 3)).to.equal(null)
    expect(chartAt(code.replace(/^/gm, '% '), 30)).to.equal(null)
  })
})

describe('chartSetting', function () {
  const doc = (documentClass: string) =>
    `\\documentclass${documentClass}\n\\begin{document}\n\\end{document}`

  it('follows the document class', function () {
    expect(chartSetting(doc('{article}'))).to.deep.equal({
      float: 'figure[htbp]',
      label: 'fig:work-plan',
      compact: false,
    })
    expect(chartSetting(doc('[aspectratio=169]{beamer}')).compact).to.equal(
      true
    )
    expect(chartSetting(doc('[11pt,twocolumn]{article}')).float).to.equal(
      'figure*[t]'
    )
    expect(chartSetting(doc('[conference]{IEEEtran}')).float).to.equal(
      'figure*[t]'
    )
    expect(chartSetting('').float).to.equal('figure[htbp]')
  })

  it('takes a label that is still free', function () {
    expect(
      chartSetting('\\label{fig:work-plan} \\label{fig:work-plan-2}').label
    ).to.equal('fig:work-plan-3')
  })
})

describe('chartReplacement', function () {
  it('writes the new chart in place of the old one, with its package', function () {
    const doc =
      '\\documentclass{article}\n\\begin{document}\nA\n  OLD\n  CHART\nB\n\\end{document}\n'
    const from = doc.indexOf('OLD')
    const { changes, cursor } = chartReplacement(
      doc,
      { from, to: doc.indexOf('\nB') },
      'NEW\n  CODE',
      GANTT_NEEDS
    )
    const result = [...changes]
      .sort((a, b) => b.from - a.from)
      .reduce(
        (text, { from, to, insert }) =>
          text.slice(0, from) + insert + text.slice(to),
        doc
      )
    expect(result).to.equal(
      '\\documentclass{article}\n\\usepackage{pgfgantt}\n\\begin{document}\nA\n  NEW\n    CODE\nB\n\\end{document}\n'
    )
    expect(result.slice(0, cursor)).to.match(/ {4}CODE$/)
  })
})

describe('gantt round-trip edge cases', function () {
  it('reads back charts starting in late 1999 or late 2100', function () {
    for (const startYear of [1999, 2100]) {
      const chart: GanttChart = {
        scale: 'quarters',
        columns: 16,
        startYear,
        startPart: 4,
        rows: [
          {
            id: 1,
            kind: 'task',
            name: 'Task',
            start: 1,
            end: 3,
            progress: 0,
            after: null,
          },
        ],
        style: 'blue',
        showProgress: false,
        compact: false,
        float: 'figure[htbp]',
        caption: '',
        label: '',
      }
      const code = ganttCode(chart)!
      const parsed = parseGantt(code)
      expect(parsed, String(startYear)).to.not.equal(null)
      expect(parsed!.chart.startYear).to.equal(startYear)
    }
  })

  it('does not count trailing whitespace as an extra line', function () {
    const chart: GanttChart = {
      scale: 'months',
      columns: 12,
      startYear: 2026,
      startPart: 1,
      rows: [
        {
          id: 1,
          kind: 'group',
          name: 'Word '.repeat(50),
          start: 1,
          end: 4,
          progress: 0,
          after: null,
        },
      ],
      style: 'blue',
      showProgress: false,
      compact: false,
      float: 'figure[htbp]',
      caption: '',
      label: '',
    }
    const parsed = parseGantt(ganttCode(chart)!)!
    expect(parsed.lookChanged).to.equal(false)
  })

  it('ignores gantt charts inside verbatim blocks', function () {
    const doc =
      '\\begin{verbatim}\n\\begin{ganttchart}{1}{4}\n\\ganttbar{A}{1}{2}\n\\end{ganttchart}\n\\end{verbatim}'
    expect(chartAt(doc, doc.indexOf('ganttbar'))).to.equal(null)
  })
})
