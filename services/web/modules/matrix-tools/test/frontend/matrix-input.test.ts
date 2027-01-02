import { expect } from 'chai'
import {
  findSource,
  findSourceAgain,
  readLatexMatrices,
  readTable,
} from '../../frontend/js/matrix-input'

const cells = (text: string) => readTable(text)?.cells ?? null

describe('matrix tools: reading matrices', function () {
  const square = [
    ['1', '2'],
    ['3', '4'],
  ]

  it('reads cells copied from a spreadsheet or a .csv file', function () {
    expect(cells('1\t2\n3\t4\n')).to.deep.equal(square)
    expect(cells('1\t2\r\n3\t4\r\n')).to.deep.equal(square)
    expect(cells('1,2\n3,4')).to.deep.equal(square)
    expect(cells('1;2\n3;4')).to.deep.equal(square)
    expect(cells('1 2\n3   4')).to.deep.equal(square)
    expect(cells('"1","2"\n"3","4"')).to.deep.equal(square)
    // empty cells stay empty, short rows are filled up
    expect(cells('1\t\t3\n4')).to.deep.equal([
      ['1', '', '3'],
      ['4', '', ''],
    ])
    expect(cells('1\n2\n3')).to.deep.equal([['1'], ['2'], ['3']])
    // numbers with separators between the thousands
    expect(cells('1,234\t12,34,567\n1,5\t-1,234.5')).to.deep.equal([
      ['1234', '1234567'],
      ['1,5', '-1234.5'],
    ])
    expect(cells('"1,234",2')).to.deep.equal([['1234', '2']])
  })

  it('reads what Python and MATLAB print', function () {
    expect(cells('[[1, 2], [3, 4]]')).to.deep.equal(square)
    expect(cells('[[1 2]\n [3 4]]')).to.deep.equal(square)
    expect(cells('[1 2; 3 4]')).to.deep.equal(square)
    expect(cells('[1, 2; 3, 4];')).to.deep.equal(square)
  })

  it('reads the rows of a LaTeX matrix with or without its environment', function () {
    expect(cells('1 & 2 \\\\ 3 & 4 \\\\')).to.deep.equal(square)
    expect(cells('\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}')).to.deep.equal(
      square
    )
  })

  it('reads Python and MATLAB input, not only what they print', function () {
    expect(cells('np.array([[1, 2], [3, 4]])')).to.deep.equal(square)
    expect(cells('A = [1 2; 3 4];')).to.deep.equal(square)
    expect(cells('array([[1, 2],\n       [3, 4]], dtype=int8)')).to.deep.equal(
      square
    )
  })

  it('does not take a function apart at its comma', function () {
    expect(cells('f(x, y)')).to.equal(null)
    expect(cells('f(x, y), 2')).to.deep.equal([['f(x, y)', '2']])
  })

  it('leaves a single entry alone', function () {
    for (const text of ['', ' ', '5', 'a_{1,2}', 'x + 1', '\\frac{1}{2}']) {
      expect(readTable(text), text).to.be.null
    }
  })

  it('cuts a table that is too large and says so', function () {
    const table = readTable(
      Array.from({ length: 10 }, () => new Array(9).fill('1').join('\t')).join(
        '\n'
      )
    )!
    expect(table.cut).to.be.true
    expect(table.cells.length).to.equal(8)
    expect(table.cells[0].length).to.equal(8)
  })

  it('reads the matrices in a formula', function () {
    const text =
      'A = \\begin{pmatrix}\n  1 & \\frac{1}{2} \\\\[3pt] % first & row\n  a_{11} & \\& \\\\\n\\end{pmatrix}, B = \\begin{vmatrix} 5 \\end{vmatrix}'
    const [a, b] = readLatexMatrices(text)
    expect(a.cells).to.deep.equal([
      ['1', '\\frac{1}{2}'],
      ['a_{11}', '\\&'],
    ])
    expect(a.brackets).to.equal('parentheses')
    // the comment would get lost
    expect(a.exact).to.be.false
    expect(text.slice(a.from, a.to)).to.match(/^\\begin[^]*\\end\{pmatrix\}$/)
    expect(b.cells).to.deep.equal([['5']])
    expect(b.brackets).to.equal('bars')
  })

  it('reads an array with an upright line and its brackets', function () {
    const text =
      '\\[ \\left[ \\begin{array}{cc|c} 1 & 2 & 3 \\\\ 4 & 5 & 6 \\end{array} \\right] \\]'
    const [matrix] = readLatexMatrices(text)
    expect(matrix.cells).to.deep.equal([
      ['1', '2', '3'],
      ['4', '5', '6'],
    ])
    expect(matrix.brackets).to.equal('square')
    expect(matrix.bar).to.equal(2)
    expect(matrix.exact).to.be.true
    expect(text.slice(matrix.from, matrix.to)).to.match(
      /^\\left\[[^]*\\right\]$/
    )
  })

  it('marks what it can not write again as it was', function () {
    const exact = (text: string) => readLatexMatrices(text)[0].exact
    expect(exact('\\begin{array}{c|c|c}1&2&3\\end{array}')).to.be.false
    expect(exact('\\begin{array}{lr}1&2\\end{array}')).to.be.false
    expect(exact('\\begin{matrix}1\\\\\\hline 2\\end{matrix}')).to.be.false
    expect(exact('\\begin{smallmatrix}1&2\\end{smallmatrix}')).to.be.false
    expect(exact('\\begin{bmatrix*}[r]1&2\\end{bmatrix*}')).to.be.false
    expect(exact('\\begin{Bmatrix}1&2\\end{Bmatrix}')).to.be.true
    // these would get lost
    expect(exact('\\begin{pmatrix}1&2 % note\n\\\\3&4\\end{pmatrix}')).to.be
      .false
    expect(exact('\\begin{pmatrix}1\\\\[10pt]2\\end{pmatrix}')).to.be.false
    expect(exact('\\begin{pmatrix}1\\\\[3pt]2\\end{pmatrix}')).to.be.true
    expect(exact('\\begin{bmatrix}[c|c]1&2\\end{bmatrix}')).to.be.false
    expect(exact('\\begin{array}{|cc}1&2\\end{array}')).to.be.false
    expect(exact('\\left[\\begin{array}{c}1\\end{array}\\right)')).to.be.false
  })

  it('leaves alone what has cells over several columns', function () {
    for (const body of [
      '\\multicolumn{2}{c}{x} & 1 \\\\ 1 & 2 & 3',
      '1 & 2 \\\\ \\hdotsfor{2}',
      '1 & 2 \\cr 3 & 4',
    ]) {
      expect(
        readLatexMatrices(`\\begin{array}{ccc}${body}\\end{array}`)
      ).to.deep.equal([])
    }
  })

  it('finds the matrix again when others typed before it', function () {
    const doc = 'Text $\\begin{pmatrix} 1 \\end{pmatrix}$ end'
    const at = doc.indexOf('1')
    const source = findSource(doc, at, at)!
    expect(findSourceAgain(doc, at, at, source.text)).to.equal(source.from)
    expect(
      findSourceAgain(`More. ${doc}`, at + 6, at + 6, source.text)
    ).to.equal(source.from + 6)
    expect(
      findSourceAgain(doc.replace('1', '12'), at, at, source.text)
    ).to.equal(null)
  })

  it('leaves out a matrix of matrices and a broken one', function () {
    expect(
      readLatexMatrices(
        '\\begin{pmatrix} \\begin{matrix}1\\end{matrix} & 2 \\end{pmatrix}'
      )
    ).to.deep.equal([])
    expect(readLatexMatrices('\\begin{pmatrix} 1 & 2')).to.deep.equal([])
    expect(readLatexMatrices('no matrix here')).to.deep.equal([])
  })

  it('keeps comments safe when reading a matrix', function () {
    const withComment =
      '\\begin{pmatrix}\n  1 & 2 \\\\ % note\n  3 & 4\n\\end{pmatrix}'
    const [commented] = readLatexMatrices(withComment)
    expect(commented.cells).to.deep.equal([
      ['1', '2'],
      ['3', '4'],
    ])
    expect(commented.exact).to.be.false

    const afterBreak =
      '\\begin{pmatrix}\n  1 & 2 \\\\% \\begin{pmatrix} 9 & 9 \\end{pmatrix}\n  3 & 4\n\\end{pmatrix}'
    const [broken] = readLatexMatrices(afterBreak)
    expect(broken.cells).to.deep.equal([
      ['1', '2'],
      ['3', '4'],
    ])
    expect(broken.exact).to.be.false
    expect(afterBreak.slice(broken.from, broken.to)).to.equal(afterBreak)
  })

  it('ignores matrices inside verbatim blocks', function () {
    const doc =
      '\\begin{verbatim}\n\\begin{pmatrix}\n1 & 2\n\\end{pmatrix}\n\\end{verbatim}'
    const at = doc.indexOf('1 & 2')
    expect(findSource(doc, at, at)).to.equal(null)
    expect(findSource(doc, at, at + 5)).to.equal(null)
  })
})
