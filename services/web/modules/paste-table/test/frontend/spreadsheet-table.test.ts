import { expect } from 'chai'
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import {
  columnAlignments,
  isNumber,
  parseSpreadsheetText,
  tableToLatex,
} from '../../frontend/js/utils/spreadsheet-table'

describe('paste table: reading spreadsheet cells', function () {
  it('reads tab-separated rows, allowing one line break at the end', function () {
    expect(
      parseSpreadsheetText('Name\tAge\nAlice\t30\nBob\t25\n')
    ).to.deep.equal([
      ['Name', 'Age'],
      ['Alice', '30'],
      ['Bob', '25'],
    ])
    expect(parseSpreadsheetText('Name\tAge\nAlice\t30')).to.deep.equal([
      ['Name', 'Age'],
      ['Alice', '30'],
    ])
  })

  it('reads Windows line breaks', function () {
    expect(parseSpreadsheetText('a\tb\r\n1\t2\r\n')).to.deep.equal([
      ['a', 'b'],
      ['1', '2'],
    ])
  })

  it('reads a single row of two or more cells', function () {
    expect(parseSpreadsheetText('a\tb\tc')).to.deep.equal([['a', 'b', 'c']])
  })

  it('removes the whitespace around cells and keeps empty cells', function () {
    expect(parseSpreadsheetText(' a \t\u00a0b\u00a0\t\nx\t\tz ')).to.deep.equal(
      [
        ['a', 'b', ''],
        ['x', '', 'z'],
      ]
    )
  })

  it('does not take lines without tabs for a table', function () {
    expect(parseSpreadsheetText('one line')).to.be.null
    expect(parseSpreadsheetText('first\nsecond\nthird\n')).to.be.null
    expect(parseSpreadsheetText('')).to.be.null
  })

  it('needs the same number of cells in every row', function () {
    expect(parseSpreadsheetText('a\tb\n1\t2\t3')).to.be.null
    expect(parseSpreadsheetText('a\tb\n1')).to.be.null
    // only one line break is allowed at the end
    expect(parseSpreadsheetText('a\tb\n1\t2\n\n')).to.be.null
  })

  it('does not take text indented with tabs for a table', function () {
    expect(parseSpreadsheetText('\t\\item one\n\t\\item two\n')).to.be.null
    expect(parseSpreadsheetText('\tindented')).to.be.null
  })

  it('does not take empty cells or LaTeX table rows for a table', function () {
    expect(parseSpreadsheetText('\t\n\t')).to.be.null
    expect(parseSpreadsheetText('a &\tb \\\\\n1 &\t2 \\\\\n')).to.be.null
  })

  it('reads quoted cells with line breaks, tabs and doubled quotes', function () {
    expect(
      parseSpreadsheetText(
        'Item\tNote\nA\t"first line\nsecond line"\nB\t"say ""hi"""\nC\t"tab\there"\n'
      )
    ).to.deep.equal([
      ['Item', 'Note'],
      ['A', 'first line second line'],
      ['B', 'say "hi"'],
      ['C', 'tab\there'],
    ])
  })

  it('keeps quotes that were not needed, or not closed, as text', function () {
    expect(parseSpreadsheetText('"quoted"\tx\n"open\ty')).to.deep.equal([
      ['"quoted"', 'x'],
      ['"open', 'y'],
    ])
  })
})

describe('paste table: escaping', function () {
  it('escapes every LaTeX special character', function () {
    expect(escapeLatex('\\ & % $ # _ { } ~ ^')).to.equal(
      '\\textbackslash{} \\& \\% \\$ \\# \\_ \\{ \\} \\textasciitilde{} \\textasciicircum{}'
    )
  })

  it('writes signs that pdfLaTeX has no character for', function () {
    expect(escapeLatex('p<0.05')).to.equal('p\\textless{}0.05')
    expect(escapeLatex('|x|>3')).to.equal(
      '\\textbar{}x\\textbar{}\\textgreater{}3'
    )
    expect(escapeLatex('−3.5')).to.equal('$-$3.5')
    expect(escapeLatex('x ≤ 5')).to.equal('x $\\leq$ 5')
    expect(escapeLatex('σ₁ (m s⁻¹)')).to.equal('$\\sigma$$_{1}$ (m s$^{-1}$)')
    // every font has these, and longer runs of Greek are words
    expect(escapeLatex('m² ± 1 µm')).to.equal('m² ± 1 µm')
    expect(escapeLatex('λόγος')).to.equal('λόγος')
  })

  it('leaves other text alone', function () {
    expect(escapeLatex('R and D: 50 (approx.) ok "q" é')).to.equal(
      'R and D: 50 (approx.) ok "q" é'
    )
  })

  it('escapes a backslash before the characters after it', function () {
    expect(escapeLatex('\\&')).to.equal('\\textbackslash{}\\&')
    expect(escapeLatex('C:\\temp_1')).to.equal('C:\\textbackslash{}temp\\_1')
  })
})

describe('paste table: alignment', function () {
  for (const number of [
    '0',
    '42',
    '-3.5',
    '+7',
    '\u22122',
    '.5',
    '1,234',
    '1,234.56',
    '1,23,456',
    '₹12,34,567.50',
    '1 234',
    '3,14',
    '$12',
    '€1,000.00',
    '1e-6',
    '6.02E23',
    '12%',
    '12.5 %',
  ]) {
    it(`reads ${JSON.stringify(number)} as a number`, function () {
      expect(isNumber(number)).to.equal(true)
    })
  }

  for (const text of [
    '',
    'abc',
    '12 apples',
    '1.2.3',
    '1,23,45',
    '123,45,678',
    '-',
    '%',
    '1-2',
    'x1',
  ]) {
    it(`does not read ${JSON.stringify(text)} as a number`, function () {
      expect(isNumber(text)).to.equal(false)
    })
  }

  it('right-aligns columns of numbers below the first row', function () {
    expect(
      columnAlignments([
        ['Name', 'Age', 'Score', 'Notes'],
        ['Alice', '30', '1,234.5', ''],
        ['Bob', '25', 'n/a', ''],
      ])
    ).to.deep.equal(['l', 'r', 'l', 'l'])
  })

  it('skips empty cells but needs one number', function () {
    expect(
      columnAlignments([
        ['a', 'b'],
        ['1', ''],
        ['', ''],
      ])
    ).to.deep.equal(['r', 'l'])
  })

  it('left-aligns a single row', function () {
    expect(columnAlignments([['1', '2']])).to.deep.equal(['l', 'l'])
  })
})

describe('paste table: LaTeX output', function () {
  it('writes a table float with a rule under the first row', function () {
    expect(
      tableToLatex([
        ['Name', 'Age', 'City'],
        ['Alice', '30', 'Mandi'],
        ['Bob', '25', 'Delhi'],
      ])
    ).to.equal(
      [
        '\\begin{table}[h]',
        '\t\\centering',
        '\t\\begin{tabular}{l r l}',
        '\t\tName & Age & City \\\\',
        '\t\t\\hline',
        '\t\tAlice & 30 & Mandi \\\\',
        '\t\tBob & 25 & Delhi \\\\',
        '\t\\end{tabular}',
        '\t\\caption{}',
        '\t\\label{tab:}',
        '\\end{table}',
      ].join('\n')
    )
  })

  it('uses the given indentation', function () {
    expect(
      tableToLatex(
        [
          ['a', 'b'],
          ['1', '2'],
        ],
        '    '
      ).split('\n')
    ).to.deep.equal([
      '\\begin{table}[h]',
      '    \\centering',
      '    \\begin{tabular}{r r}',
      '        a & b \\\\',
      '        \\hline',
      '        1 & 2 \\\\',
      '    \\end{tabular}',
      '    \\caption{}',
      '    \\label{tab:}',
      '\\end{table}',
    ])
  })

  it('escapes cells and leaves empty cells empty', function () {
    expect(
      tableToLatex([
        ['Item', 'Cost ($)', 'Share'],
        ['R&D', '', '50%'],
      ]).split('\n')[5]
    ).to.equal('\t\tR\\&D &  & 50\\% \\\\')
  })

  it('does not draw a rule under a single row', function () {
    expect(tableToLatex([['a', 'b']])).not.to.include('\\hline')
  })

  it('protects cells that start with [ or * from the \\\\ before them', function () {
    expect(
      tableToLatex([
        ['Ref', 'Mark'],
        ['[1]', '*'],
      ]).split('\n')[5]
    ).to.equal('\t\t{}[1] & {}* \\\\')
  })
})
