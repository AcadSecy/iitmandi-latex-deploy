import { expect } from 'chai'
import fs from 'fs'
import path from 'path'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import { LaTeXLanguage } from '../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import {
  displayTableCellContent,
  formatTableCellContentForWrite,
  generateTable,
  isWrappedInSingleBraceGroup,
  parseColumnSpecifications,
  validateParsedTable,
} from '../../../../../frontend/js/features/source-editor/components/table-generator/utils'
import { TableSelection } from '../../../../../frontend/js/features/source-editor/components/table-generator/contexts/selection-context'
import {
  BorderTheme,
  insertColumn,
  insertRow,
  mergeCells,
  removeColumnWidths,
  removeRowOrColumns,
  setAlignment,
  setBorders,
  setColumnWidth,
  unmergeCells,
} from '../../../../../frontend/js/features/source-editor/components/table-generator/toolbar/commands'
import { Positions } from '../../../../../frontend/js/features/source-editor/components/table-generator/tabular'

const labReportTex = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../../../../modules/iitmandi-templates/templates/lab-report/main.tex'
  ),
  'utf8'
)

function parseTabular(doc: string) {
  const state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
  const tree = syntaxTree(state)
  let found = null as SyntaxNode | null
  tree.iterate({
    enter(ref) {
      if (ref.type.is('TabularEnvironment')) {
        found = ref.node
        return false
      }
    },
  })
  const tabularNode = found as SyntaxNode | null
  if (!tabularNode) {
    throw new Error(`No TabularEnvironment found in:\n${doc}`)
  }
  const parsed = generateTable(tabularNode, state)
  const positions: Positions = {
    cells: parsed.cellPositions,
    columnDeclarations: parsed.specification,
    rowPositions: parsed.rowPositions,
    tabular: { from: tabularNode.from, to: tabularNode.to },
  }
  return { state, parsed, positions, tabularNode }
}

function createTableView(doc: string) {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
    parent: document.body,
  })
  const getParsed = () => {
    const tree = syntaxTree(view.state)
    let found = null as SyntaxNode | null
    tree.iterate({
      enter(ref) {
        if (ref.type.is('TabularEnvironment')) {
          found = ref.node
          return false
        }
      },
    })
    const tabularNode = found as SyntaxNode | null
    if (!tabularNode) {
      throw new Error(
        `No TabularEnvironment found in:\n${view.state.doc.toString()}`
      )
    }
    const parsed = generateTable(tabularNode, view.state)
    const positions: Positions = {
      cells: parsed.cellPositions,
      columnDeclarations: parsed.specification,
      rowPositions: parsed.rowPositions,
      tabular: { from: tabularNode.from, to: tabularNode.to },
    }
    return { parsed, positions }
  }
  return { view, getParsed }
}

type ParsedTable = ReturnType<ReturnType<typeof createTableView>['getParsed']>

function getSpecString(view: EditorView) {
  const { parsed } = parseTabular(view.state.doc.toString())
  return view.state.sliceDoc(parsed.specification.from, parsed.specification.to)
}

function expectFullyBordered(
  doc: string,
  expectedRows: number,
  expectedCols: number
) {
  const { parsed } = parseTabular(doc)
  expect(validateParsedTable(parsed), `valid table for:\n${doc}`).to.equal(true)
  expect(parsed.table.rows).to.have.length(expectedRows)
  expect(parsed.table.columns).to.have.length(expectedCols)
  expect(parsed.table.getBorderTheme(), `theme for:\n${doc}`).to.equal(
    BorderTheme.FULLY_BORDERED
  )
  for (let r = 0; r < expectedRows; r++) {
    expect(
      parsed.table.rows[r].borderTop,
      `row ${r} borderTop:\n${doc}`
    ).to.equal(1)
    if (r === expectedRows - 1) {
      expect(
        parsed.table.rows[r].borderBottom,
        `last row borderBottom:\n${doc}`
      ).to.equal(1)
    } else {
      expect(
        parsed.table.rows[r].borderBottom,
        `row ${r} borderBottom:\n${doc}`
      ).to.equal(0)
    }
  }
  expect(
    parsed.table.columns[0].borderLeft,
    `col 0 borderLeft:\n${doc}`
  ).to.equal(1)
  for (let c = 0; c < expectedCols; c++) {
    expect(
      parsed.table.columns[c].borderRight,
      `col ${c} borderRight:\n${doc}`
    ).to.equal(1)
  }
  return parsed
}

function expectBooktabs(
  doc: string,
  expectedRows: number,
  expectedCols: number
) {
  const { parsed } = parseTabular(doc)
  expect(validateParsedTable(parsed), `valid table for:\n${doc}`).to.equal(true)
  expect(parsed.table.rows).to.have.length(expectedRows)
  expect(parsed.table.columns).to.have.length(expectedCols)
  expect(parsed.table.getBorderTheme(), `theme for:\n${doc}`).to.equal(
    BorderTheme.BOOKTABS
  )
  expect(parsed.table.rows[0].borderTop).to.equal(1)
  expect(parsed.table.rows[1].borderTop).to.equal(1)
  expect(parsed.table.rows[expectedRows - 1].borderBottom).to.equal(1)
  for (let r = 2; r < expectedRows; r++) {
    expect(
      parsed.table.rows[r].borderTop,
      `row ${r} borderTop:\n${doc}`
    ).to.equal(0)
  }
  for (let r = 0; r < expectedRows - 1; r++) {
    expect(
      parsed.table.rows[r].borderBottom,
      `row ${r} borderBottom:\n${doc}`
    ).to.equal(0)
  }
  return parsed
}

function expectNoBorders(
  doc: string,
  expectedRows: number,
  expectedCols: number
) {
  const { parsed } = parseTabular(doc)
  expect(validateParsedTable(parsed), `valid table for:\n${doc}`).to.equal(true)
  expect(parsed.table.rows).to.have.length(expectedRows)
  expect(parsed.table.columns).to.have.length(expectedCols)
  expect(parsed.table.getBorderTheme(), `theme for:\n${doc}`).to.equal(
    BorderTheme.NO_BORDERS
  )
  return parsed
}

describe('parseColumnSpecifications (#26)', function () {
  it('parses the lab report template S columns table', function () {
    const start = labReportTex.indexOf('\\begin{tabular}{@{}S')
    const end =
      labReportTex.indexOf('\\end{tabular}', start) + '\\end{tabular}'.length
    const tableTex = labReportTex.slice(start, end)
    const { parsed } = parseTabular(tableTex)

    expect(validateParsedTable(parsed)).to.equal(true)
    expect(parsed.table.columns).to.have.length(3)
    expect(parsed.table.columns.map(c => c.content)).to.deep.equal([
      'S[table-format=5.0]',
      'S[table-format=1.2]',
      'S[table-format=1.3]',
    ])
    expect(parsed.table.columns.map(c => c.alignment)).to.deep.equal([
      'right',
      'right',
      'right',
    ])
    expect(parsed.table.getBorderTheme()).to.equal(BorderTheme.BOOKTABS)
  })

  it('parses S, S[...], p, m, b, X, L, C, R, >{...}, <{...}, @{...}, !{...}, and *{n}{...}', function () {
    expect(
      parseColumnSpecifications('S').map(c => [c.content, c.alignment])
    ).to.deep.equal([['S', 'right']])
    expect(
      parseColumnSpecifications('S[table-format=1.2, group-separator={,}]').map(
        c => [c.content, c.alignment]
      )
    ).to.deep.equal([['S[table-format=1.2, group-separator={,}]', 'right']])
    expect(
      parseColumnSpecifications('p{2cm}m{3cm}b{4cm}').map(c => [
        c.content,
        c.isParagraphColumn,
      ])
    ).to.deep.equal([
      ['p{2cm}', true],
      ['m{3cm}', true],
      ['b{4cm}', true],
    ])
    expect(
      parseColumnSpecifications('X>{\\centering\\arraybackslash}X').map(c => [
        c.content,
        c.alignment,
      ])
    ).to.deep.equal([
      ['X', 'paragraph'],
      ['X', 'center'],
    ])
    expect(
      parseColumnSpecifications('LCR').map(c => [c.content, c.alignment])
    ).to.deep.equal([
      ['L', 'left'],
      ['C', 'center'],
      ['R', 'right'],
    ])
    expect(
      parseColumnSpecifications('L{2cm}C{3cm}R{1in}').map(c => [
        c.content,
        c.alignment,
      ])
    ).to.deep.equal([
      ['L{2cm}', 'left'],
      ['C{3cm}', 'center'],
      ['R{1in}', 'right'],
    ])
    expect(
      parseColumnSpecifications('l<{\\text{ s}}@{,}!{\\vrule}r').map(c => ({
        content: c.content,
        cellSpacingRight: c.cellSpacingRight,
      }))
    ).to.deep.equal([
      { content: 'l', cellSpacingRight: '@{,}!{\\vrule}' },
      { content: 'r', cellSpacingRight: '' },
    ])
    expect(
      parseColumnSpecifications('*{3}{c}').map(c => c.content)
    ).to.deep.equal(['c', 'c', 'c'])
    expect(
      parseColumnSpecifications('*{2}{*{2}{S[table-format=1.2]}}').map(
        c => c.content
      )
    ).to.deep.equal([
      'S[table-format=1.2]',
      'S[table-format=1.2]',
      'S[table-format=1.2]',
      'S[table-format=1.2]',
    ])
    expect(
      parseColumnSpecifications('*{2}{|c}|').map(c => [
        c.borderLeft,
        c.content,
        c.borderRight,
      ])
    ).to.deep.equal([
      [1, 'c', 1],
      [0, 'c', 1],
    ])
    expect(parseColumnSpecifications('*{0}{c}')).to.deep.equal([])
  })

  it('throws on unknown or malformed column specifications', function () {
    for (const bad of [
      'Q',
      'cQc',
      's',
      'S[unclosed',
      'S[group-separator={,]',
      '<{orphan}',
      'l<{unclosed',
      '@{unclosed',
      '*{abc}{c}',
      '*{2}',
      '*{9999}{c}',
    ]) {
      expect(
        () => parseColumnSpecifications(bad),
        `expected ${bad} to throw`
      ).to.throw()
    }
  })

  it('keeps S[...] unchanged across add column, remove column, alignment, border, and width commands', function () {
    const start = labReportTex.indexOf('\\begin{tabular}{@{}S')
    const end =
      labReportTex.indexOf('\\end{tabular}', start) + '\\end{tabular}'.length
    const tableTex = labReportTex.slice(start, end)
    const { view, getParsed } = createTableView(tableTex)
    try {
      // Change alignment of middle S column
      let cur = getParsed()
      setAlignment(
        view,
        new TableSelection({ row: 0, cell: 1 }, { row: 3, cell: 1 }),
        'center',
        cur.positions,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]S[table-format=1.2]S[table-format=1.3]@{}'
      )

      // Add a column after column 0
      cur = getParsed()
      insertColumn(
        view,
        new TableSelection({ row: 0, cell: 0 }, { row: 3, cell: 0 }),
        cur.positions,
        true,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]lS[table-format=1.2]S[table-format=1.3]@{}'
      )

      // Remove the added column
      cur = getParsed()
      removeRowOrColumns(
        view,
        new TableSelection({ row: 0, cell: 1 }, { row: 3, cell: 1 }),
        cur.positions,
        cur.parsed.cellSeparators,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]S[table-format=1.2]S[table-format=1.3]@{}'
      )

      // Toggle borders to all borders and back to booktabs
      cur = getParsed()
      setBorders(
        view,
        BorderTheme.FULLY_BORDERED,
        cur.positions,
        cur.parsed.rowSeparators,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '|@{}S[table-format=5.0]|S[table-format=1.2]|S[table-format=1.3]@{}|'
      )

      cur = getParsed()
      setBorders(
        view,
        BorderTheme.BOOKTABS,
        cur.positions,
        cur.parsed.rowSeparators,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]S[table-format=1.2]S[table-format=1.3]@{}'
      )

      // setColumnWidth / removeColumnWidths leave S columns untouched
      cur = getParsed()
      setColumnWidth(
        view,
        new TableSelection({ row: 0, cell: 0 }, { row: 3, cell: 0 }),
        { unit: 'cm', width: 3 },
        cur.positions,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]S[table-format=1.2]S[table-format=1.3]@{}'
      )
      cur = getParsed()
      removeColumnWidths(
        view,
        new TableSelection({ row: 0, cell: 0 }, { row: 3, cell: 0 }),
        cur.positions,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '@{}S[table-format=5.0]S[table-format=1.2]S[table-format=1.3]@{}'
      )
    } finally {
      view.destroy()
    }
  })

  it('preserves <{...}, @{...}, and !{...} modifiers when editing column specs', function () {
    const doc =
      '\\begin{tabular}{>{\\bfseries}l<{\\text{ s}}@{,}!{\\vrule}r}\n1 & 2 \\\\\n\\end{tabular}'
    const { view, getParsed } = createTableView(doc)
    try {
      const cur = getParsed()
      setAlignment(
        view,
        new TableSelection({ row: 0, cell: 1 }),
        'center',
        cur.positions,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal(
        '>{\\bfseries}l<{\\text{ s}}@{,}!{\\vrule}c'
      )
    } finally {
      view.destroy()
    }
  })

  it('displays and preserves braced header cells in S columns', function () {
    const [sCol, cCol] = parseColumnSpecifications('S[table-format=1.2]c')
    expect(isWrappedInSingleBraceGroup('{Frequency (\\si{\\hertz})}')).to.equal(
      true
    )
    expect(isWrappedInSingleBraceGroup('{{Gain}}')).to.equal(true)
    expect(isWrappedInSingleBraceGroup('{\\{Gain\\}}')).to.equal(true)
    expect(isWrappedInSingleBraceGroup('{a}{b}')).to.equal(false)
    expect(isWrappedInSingleBraceGroup('\\{Gain\\}')).to.equal(false)
    expect(isWrappedInSingleBraceGroup('100')).to.equal(false)

    expect(
      displayTableCellContent('{Frequency (\\si{\\hertz})}', sCol)
    ).to.equal('Frequency (\\si{\\hertz})')
    expect(displayTableCellContent('{Gain}', sCol)).to.equal('Gain')
    expect(displayTableCellContent('1.99', sCol)).to.equal('1.99')
    expect(displayTableCellContent('{a}{b}', sCol)).to.equal('{a}{b}')
    expect(displayTableCellContent('{Gain}', cCol)).to.equal('{Gain}')

    expect(
      formatTableCellContentForWrite('Gain (dB)', '{Gain}', sCol)
    ).to.equal('{Gain (dB)}')
    expect(
      formatTableCellContentForWrite('{Gain (dB)}', '{Gain}', sCol)
    ).to.equal('{Gain (dB)}')
    expect(formatTableCellContentForWrite('', '{Gain}', sCol)).to.equal('')
    expect(formatTableCellContentForWrite('1.50', '1.99', sCol)).to.equal(
      '1.50'
    )
    expect(
      formatTableCellContentForWrite('Gain (dB)', '{Gain}', cCol)
    ).to.equal('Gain (dB)')
  })

  it('protects cells starting with [ or * right after a row break', function () {
    const [, cCol] = parseColumnSpecifications('S[table-format=1.2]c')
    expect(formatTableCellContentForWrite('[1]', '', cCol, true)).to.equal(
      '{}[1]'
    )
    expect(formatTableCellContentForWrite('*note', '', cCol, true)).to.equal(
      '{}*note'
    )
    expect(formatTableCellContentForWrite('{}[1]', '', cCol, true)).to.equal(
      '{}[1]'
    )
    expect(formatTableCellContentForWrite('[1]', '', cCol, false)).to.equal(
      '[1]'
    )
    expect(displayTableCellContent('{}[1]', cCol, true)).to.equal('[1]')
    expect(displayTableCellContent('{}*note', cCol, true)).to.equal('*note')
    expect(displayTableCellContent('{}[1]', cCol, false)).to.equal('{}[1]')
  })
})

describe('table generator borders and operations (#30)', function () {
  const fullyBorderedDoc = [
    '\\begin{tabular}{|c|c|c|}',
    '\\hline',
    'a & b & c \\\\ \\hline',
    'd & e & f \\\\ \\hline',
    'g & h & i \\\\ \\hline',
    '\\end{tabular}',
  ].join('\n')

  const noBordersDoc = [
    '\\begin{tabular}{ccc}',
    'a & b & c \\\\',
    'd & e & f \\\\',
    'g & h & i \\\\',
    '\\end{tabular}',
  ].join('\n')

  const noBordersNoTrailingDoc = [
    '\\begin{tabular}{ccc}',
    'a & b & c \\\\',
    'd & e & f \\\\',
    'g & h & i',
    '\\end{tabular}',
  ].join('\n')

  const booktabsDoc = [
    '\\begin{tabular}{ccc}',
    '\\toprule',
    'a & b & c \\\\',
    '\\midrule',
    'd & e & f \\\\',
    'g & h & i \\\\',
    '\\bottomrule',
    '\\end{tabular}',
  ].join('\n')

  const themes = [
    { name: 'all borders', doc: fullyBorderedDoc, check: expectFullyBordered },
    { name: 'no borders', doc: noBordersDoc, check: expectNoBorders },
    {
      name: 'no borders without trailing \\\\',
      doc: noBordersNoTrailingDoc,
      check: expectNoBorders,
    },
    { name: 'booktabs', doc: booktabsDoc, check: expectBooktabs },
  ]

  for (const theme of themes) {
    describe(theme.name, function () {
      for (const [label, row, below] of [
        ['above first row', 0, false],
        ['below first row', 0, true],
        ['above middle row', 1, false],
        ['below middle row', 1, true],
        ['above last row', 2, false],
        ['below last row', 2, true],
      ] as const) {
        it(`inserts a row ${label}`, function () {
          const { view, getParsed } = createTableView(theme.doc)
          try {
            const { parsed, positions } = getParsed()
            insertRow(
              view,
              new TableSelection({ row, cell: 0 }),
              positions,
              below,
              parsed.rowSeparators,
              parsed.table
            )
            theme.check(view.state.doc.toString(), 4, 3)
          } finally {
            view.destroy()
          }
        })
      }

      it('inserts multiple rows above first row and below last row', function () {
        const { view, getParsed } = createTableView(theme.doc)
        try {
          let cur = getParsed()
          insertRow(
            view,
            new TableSelection({ row: 0, cell: 0 }, { row: 1, cell: 0 }),
            cur.positions,
            false,
            cur.parsed.rowSeparators,
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 5, 3)

          cur = getParsed()
          insertRow(
            view,
            new TableSelection({ row: 3, cell: 0 }, { row: 4, cell: 0 }),
            cur.positions,
            true,
            cur.parsed.rowSeparators,
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 7, 3)
        } finally {
          view.destroy()
        }
      })

      it('inserts columns left of first, middle, and right of last', function () {
        const { view, getParsed } = createTableView(theme.doc)
        try {
          let cur = getParsed()
          insertColumn(
            view,
            new TableSelection({ row: 0, cell: 0 }),
            cur.positions,
            false,
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 3, 4)

          cur = getParsed()
          insertColumn(
            view,
            new TableSelection({ row: 0, cell: 2 }),
            cur.positions,
            false,
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 3, 5)

          cur = getParsed()
          insertColumn(
            view,
            new TableSelection({ row: 0, cell: 4 }),
            cur.positions,
            true,
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 3, 6)
        } finally {
          view.destroy()
        }
      })

      it('merges and unmerges cells preserving borders', function () {
        const { view, getParsed } = createTableView(theme.doc)
        try {
          let cur = getParsed()
          mergeCells(
            view,
            new TableSelection({ row: 1, cell: 1 }, { row: 1, cell: 2 }),
            cur.parsed.table
          )
          const merged = theme.check(view.state.doc.toString(), 3, 3)
          const mergedCell = merged.table.getCell(1, 1)
          expect(mergedCell.multiColumn?.columnSpan).to.equal(2)
          if (theme.name === 'all borders') {
            expect(
              mergedCell.multiColumn?.columns.specification[0].borderLeft
            ).to.equal(1)
            expect(
              mergedCell.multiColumn?.columns.specification[0].borderRight
            ).to.equal(1)
          }

          cur = getParsed()
          unmergeCells(
            view,
            new TableSelection({ row: 1, cell: 1 }, { row: 1, cell: 2 }),
            cur.parsed.table
          )
          theme.check(view.state.doc.toString(), 3, 3)
        } finally {
          view.destroy()
        }
      })
    })
  }

  it('keeps side lines when merging cells in a vertically bordered table with custom hlines', function () {
    const doc = [
      '\\begin{tabular}{|c|c|c|}',
      'a & b & c \\\\',
      'd & e & f \\\\',
      '\\end{tabular}',
    ].join('\n')
    const { view, getParsed } = createTableView(doc)
    try {
      const cur = getParsed()
      mergeCells(
        view,
        new TableSelection({ row: 0, cell: 1 }, { row: 0, cell: 2 }),
        cur.parsed.table
      )
      expect(view.state.doc.toString()).to.include('\\multicolumn{2}{|c|}{b c}')
    } finally {
      view.destroy()
    }
  })

  it('does not insert double vertical bars when adding a column left of column 0', function () {
    const { view, getParsed } = createTableView(fullyBorderedDoc)
    try {
      const cur = getParsed()
      insertColumn(
        view,
        new TableSelection({ row: 0, cell: 0 }),
        cur.positions,
        false,
        cur.parsed.table
      )
      expect(getSpecString(view)).to.equal('|l|c|c|c|')
    } finally {
      view.destroy()
    }
  })

  it('adds a row below a last row that ends in a merged cell and has no \\\\', function () {
    const { view, getParsed } = createTableView(
      '\\begin{tabular}{cc}\na & b \\\\\n\\multicolumn{2}{c}{total}\\end{tabular}'
    )
    try {
      const cur = getParsed()
      insertRow(
        view,
        new TableSelection({ row: 1, cell: 0 }, { row: 1, cell: 1 }),
        cur.positions,
        true,
        cur.parsed.rowSeparators,
        cur.parsed.table
      )
      const { parsed } = getParsed()
      expect(validateParsedTable(parsed)).to.equal(true)
      expect(
        parsed.table.rows.map(row => row.cells.map(cell => cell.content.trim()))
      ).to.deep.equal([['a', 'b'], ['total'], ['', '']])
    } finally {
      view.destroy()
    }
  })

  it('loads the package of the borders or the column width in the same step', function () {
    const table = '\\begin{tabular}{cc}\na & b \\\\\nc & d \\\\\n\\end{tabular}'
    const before = '\\documentclass{article}\n'
    const body = `\\begin{document}\n${table}\n\\end{document}\n`
    for (const [name, change] of [
      [
        'booktabs',
        (view: EditorView, cur: ParsedTable) =>
          setBorders(
            view,
            BorderTheme.BOOKTABS,
            cur.positions,
            cur.parsed.rowSeparators,
            cur.parsed.table
          ),
      ],
      [
        'array',
        (view: EditorView, cur: ParsedTable) =>
          setColumnWidth(
            view,
            new TableSelection({ row: 0, cell: 0 }, { row: 1, cell: 0 }),
            { unit: '%', width: 32.5 },
            cur.positions,
            cur.parsed.table
          ),
      ],
    ] as const) {
      const { view, getParsed } = createTableView(before + body)
      try {
        let steps = 0
        const dispatch = view.dispatch.bind(view)
        view.dispatch = (...args: any[]) => {
          steps++
          dispatch(...args)
        }
        change(view, getParsed())
        const doc = view.state.doc.toString()
        expect(doc).to.contain(`${before}\\usepackage{${name}}\n`)
        expect(steps).to.equal(1)
        expect(validateParsedTable(getParsed().parsed)).to.equal(true)
      } finally {
        view.destroy()
      }
    }
  })
})
