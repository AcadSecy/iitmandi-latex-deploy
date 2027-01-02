import { expect } from 'chai'
import type { Cell, Range, Sheet } from '../../frontend/js/sheet'
import {
  columnName,
  filledRange,
  finishedSheet,
  rangeName,
  readRange,
  withWholeMerges,
} from '../../frontend/js/sheet'
import {
  cellLatex,
  looksLikeHead,
  makeTable,
  Options,
  tableCode,
  tableNeeds,
} from '../../frontend/js/table'

const PAGE = { columnWidth: 345, fontSize: 10 }
const OPTIONS: Options = {
  hasHead: true,
  lines: 'booktabs',
  isLong: false,
  size: 'normal',
  dates: 'day',
  caption: 'My table',
  label: 'tab:a',
}

const cell = (value: string | number | Cell | null): Cell | undefined =>
  value === null
    ? undefined
    : typeof value === 'object'
      ? value
      : {
          text: String(value),
          kind: typeof value === 'number' ? 'number' : 'text',
        }

const sheetOf = (
  rows: (string | number | Cell | null)[][],
  merges: Range[] = []
): Sheet => ({
  name: 'S',
  rows: rows.map(row => row.map(cell)),
  rowCount: rows.length,
  columnCount: Math.max(...rows.map(row => row.length)),
  merges,
  hidden: 0,
  isCut: false,
  emptyFormulas: 0,
})

function code(
  sheet: Sheet,
  options: Partial<Options> = {},
  range = filledRange(sheet)
) {
  const all = { ...OPTIONS, ...options }
  return tableCode(makeTable(sheet, range, all, PAGE), all, 'goes on')
}
const merge = (top: number, left: number, bottom: number, right: number) => ({
  top,
  left,
  bottom,
  right,
})

describe('table from a spreadsheet', function () {
  it('writes a small table that is easy to read', function () {
    const sheet = sheetOf([
      [{ text: 'Name', kind: 'text', bold: true }, 'Marks'],
      ['Asha', 91.5],
      ['R & D_1', -7],
    ])
    expect(code(sheet)).to.equal(`\\begin{table}[htbp]
    \\centering
    \\caption{My table}
    \\label{tab:a}
    \\smallskip
    \\begin{tabular}{lr}
        \\toprule
        \\textbf{Name} & Marks \\\\
        \\midrule
        Asha          & 91.5  \\\\
        R \\& D\\_1     & $-$7  \\\\
        \\bottomrule
    \\end{tabular}
\\end{table}`)
  })

  it('escapes every special sign, and keeps Hindi', function () {
    expect(
      cellLatex({ text: '5% of $3 #1 a_b {c} ~^\\ <', kind: 'text' })
    ).to.equal(
      '5\\% of \\$3 \\#1 a\\_b \\{c\\} \\textasciitilde{}\\textasciicircum{}\\textbackslash{} \\textless{}'
    )
    expect(cellLatex({ text: 'आशा\nशर्मा', kind: 'text' })).to.equal(
      'आशा शर्मा'
    )
    expect(cellLatex({ text: '₹ 1,200.50', kind: 'number' })).to.equal(
      '\\rupee\\,1,200.50'
    )
    expect(cellLatex({ text: '-1.50E-05', kind: 'number' })).to.equal(
      '$-1.50 \\times 10^{-5}$'
    )
    expect(cellLatex({ text: '2.00E+12', kind: 'number' })).to.equal(
      '$2.00 \\times 10^{12}$'
    )
    expect(cellLatex({ text: 'non-stop', kind: 'text' })).to.equal('non-stop')
    expect(
      cellLatex({
        text: 'm2 b',
        kind: 'text',
        parts: [
          { text: 'm' },
          { text: '2', shift: 'up' },
          { text: ' b', bold: true },
        ],
      })
    ).to.equal('m\\textsuperscript{2}\\textbf{ b}')
  })

  it('writes merged cells as multicolumn and multirow', function () {
    const sheet = sheetOf(
      [
        ['Name', 'Marks', null],
        [null, 'A', 'B'],
        ['Asha', 1, 2],
        ['Both', null, 3],
        [null, null, 4],
      ],
      [merge(0, 0, 1, 0), merge(0, 1, 0, 2), merge(3, 0, 4, 1)]
    )
    const few = code(sheet)
    expect(few).to.contain(
      '\\multirow{2}{*}{Name} & \\multicolumn{2}{c}{Marks} \\\\'
    )
    expect(few).to.contain('\\cmidrule(lr){2-3}')
    expect(few).to.match(/& A +& B +\\\\\n +\\midrule/)
    expect(few).to.contain(
      '\\multicolumn{2}{c}{\\multirow{2}{*}{Both}} & 3 \\\\'
    )
    expect(few).to.contain('\\multicolumn{2}{c}{} & 4 \\\\')
    const all = code(sheet, { lines: 'all' })
    expect(all).to.contain('\\begin{tabular}{|l|r|r|}')
    expect(all).to.contain('\\multicolumn{2}{c|}{Marks}')
    expect(all).to.contain('\\cline{2-3}')
    expect(all).to.contain('\\multicolumn{2}{|c|}{}')
    expect(all).to.contain('\\cline{3-3}')
    const names = tableNeeds(few).packages!.map(({ name }) => name)
    expect(names).to.deep.equal(['booktabs', 'multirow'])
    expect(tableNeeds(all).packages!.map(({ name }) => name)).to.deep.equal([
      'multirow',
    ])
  })

  it('leaves out merged cells that overlap, which would stop the page', function () {
    const rows = Array.from({ length: 1000 }, () =>
      Array.from({ length: 20 }, () => cell('a'))
    )
    const merges = [
      merge(0, 0, 0, 1),
      ...Array.from({ length: 50000 }, () => merge(0, 1, 999, 19)),
      merge(1, 0, 1, 1),
    ]
    const start = performance.now()
    const sheet = finishedSheet('S', rows, merges, new Set(), new Set(), {
      isCut: false,
      emptyFormulas: 0,
    })
    expect(performance.now() - start).to.be.below(1500)
    expect(sheet.merges).to.deep.equal([merge(0, 0, 0, 1), merge(1, 0, 1, 1)])
    expect(sheet.rows[5][5]?.text).to.equal('a')
  })

  it('takes a part of a merged cell', function () {
    const sheet = sheetOf(
      [
        ['Long head', null, null],
        ['a', 'b', 'c'],
      ],
      [merge(0, 0, 0, 2)]
    )
    expect(code(sheet, { hasHead: false }, merge(0, 1, 1, 2))).to.contain(
      '\\multicolumn{2}{c}{Long head}'
    )
    expect(withWholeMerges(merge(0, 1, 1, 1), sheet.merges)).to.deep.equal(
      merge(0, 0, 1, 2)
    )
  })

  it('protects a [ at the start of a row', function () {
    expect(
      code(
        sheetOf([
          ['a', 'b'],
          ['[1]', 'x'],
          ['*', 'y'],
        ])
      )
    ).to.match(/\{\}\[1\] +& x \\\\\n +\{\}\* +& y/)
  })

  it('lets long text go on in the next line', function () {
    const long = 'word '.repeat(60).trim()
    const sheet = sheetOf([
      ['No.', 'Note'],
      [1, long],
    ])
    const table = makeTable(sheet, filledRange(sheet), OPTIONS, PAGE)
    expect(table.tooWide).to.equal(null)
    expect(table.columns[0].width).to.equal(null)
    expect(table.columns[1].width).to.be.within(9, 12)
    const latex = code(sheet)
    expect(latex).to.contain('>{\\raggedright\\arraybackslash}p{')
    for (const line of latex.split('\n')) expect(line.length).to.be.at.most(100)
    expect(tableNeeds(latex).packages!.map(({ name }) => name)).to.include(
      'array'
    )
  })

  it('keeps a long title over several columns on the page', function () {
    const title = 'Attendance of the students in the month of August '.repeat(3)
    const rows = [
      [title, null, null],
      ['Roll', 'Name', 'Days'],
      ['B1', 'Asha', 12],
    ]
    const latex = code(sheetOf(rows, [merge(0, 0, 0, 2)]))
    const [, width] =
      /\\multicolumn\{3\}\{>\{\\centering\\arraybackslash\}p\{([\d.]+)cm\}\}/.exec(
        latex
      )!
    expect(Number(width)).to.be.within(5, 8)
    // one that has room stays on one line
    rows[0][0] = 'Attendance in August'
    expect(code(sheetOf(rows, [merge(0, 0, 0, 2)]))).to.contain(
      '\\multicolumn{3}{c}{Attendance in August}'
    )
    // and one that can not be divided is told
    rows[0][0] = 'x'.repeat(200)
    const sheet = sheetOf(rows, [merge(0, 0, 0, 2)])
    expect(
      makeTable(sheet, filledRange(sheet), OPTIONS, PAGE).tooWide
    ).to.be.above(1.5)
  })

  it('gives a long text over few rows the room that it needs', function () {
    const long = 'several words that are printed one after another '
    const rows = (text: string) => [
      ['a', 'b'],
      [text, 'x'],
      [null, 'y'],
      ['c', 'z'],
    ]
    const merges = [merge(1, 0, 2, 0)]
    expect(code(sheetOf(rows(long.repeat(2)), merges))).to.contain(
      '\\multirow{2}{=}{'
    )
    expect(code(sheetOf(rows(long.repeat(6)), merges))).to.not.contain(
      '\\multirow'
    )
  })

  it('tells when numbers are wider than the page', function () {
    const wide = sheetOf([Array.from({ length: 14 }, (_, i) => 123456.5 + i)])
    const table = makeTable(wide, filledRange(wide), OPTIONS, PAGE)
    expect(table.tooWide).to.be.above(1.2)
  })

  it('writes a long table with its head on each page', function () {
    const sheet = sheetOf([
      ['x', 'y'],
      [1, 2],
      [3, 4],
    ])
    const latex = code(sheet, { isLong: true, size: 'small' })
    expect(latex).to.match(/^\\begingroup\n\\small\n\\begin\{longtable\}\{rr\}/)
    expect(latex.match(/x +& y \\\\/g)).to.have.length(2)
    for (const part of ['endfirsthead', 'endhead', 'endfoot', 'endlastfoot']) {
      expect(latex.split(`\\${part}`)).to.have.length(2)
    }
    expect(latex).to.contain('\\caption{My table} \\label{tab:a} \\\\')
    expect(latex).to.contain('\\multicolumn{2}{r}{\\textit{goes on}} \\\\')
    const plain = code(sheet, { isLong: true, caption: '', lines: 'none' })
    expect(plain).to.not.contain('\\endfirsthead')
    expect(plain).to.contain('\\endhead')
  })

  it('writes dates in the chosen order', function () {
    const day: Cell = { text: '31-12-2026', kind: 'date', systemDate: 46387 }
    expect(code(sheetOf([['d'], [day]]), { dates: 'year' })).to.contain(
      '2026-12-31'
    )
  })

  it('sees a head by its words or its bold', function () {
    const whole = (sheet: Sheet) => looksLikeHead(sheet, filledRange(sheet))
    expect(
      whole(
        sheetOf([
          ['a', 2025],
          [1, 2],
        ])
      )
    ).to.equal(true)
    expect(
      whole(
        sheetOf([
          [5, 6],
          [1, 2],
        ])
      )
    ).to.equal(false)
    expect(
      whole(sheetOf([[{ text: '5', kind: 'number', bold: true }], [1]]))
    ).to.equal(true)
    expect(whole(sheetOf([['a']]))).to.equal(false)
  })

  it('names and reads ranges', function () {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).to.deep.equal([
      'A',
      'Z',
      'AA',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ])
    expect(readRange('c9:$B$2')).to.deep.equal(merge(1, 1, 8, 2))
    expect(readRange('B2')).to.deep.equal(merge(1, 1, 1, 1))
    expect(rangeName(merge(1, 1, 8, 2))).to.equal('B2:C9')
    for (const wrong of ['', 'B', '2', 'B0', 'A1:B2:C3', 'A1:']) {
      expect(readRange(wrong), wrong).to.equal(null)
    }
  })

  it('starts at the first filled cell', function () {
    const sheet = sheetOf([
      [null, null, null],
      [null, 'a', null],
      [null, null, 2],
    ])
    expect(filledRange(sheet)).to.deep.equal(merge(1, 1, 2, 2))
  })
})
