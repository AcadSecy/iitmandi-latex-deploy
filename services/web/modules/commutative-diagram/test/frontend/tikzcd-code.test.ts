import { expect } from 'chai'
import {
  blockInsertion,
  TextChange,
} from '../../../insert-plot/frontend/js/block-insertion'
import {
  Arrow,
  arrowDirection,
  diagramPreambleChanges,
  escapeMath,
  isInvalidMath,
  tikzcdCode,
} from '../../frontend/js/tikzcd-code'

function apply(doc: string, changes: TextChange[]) {
  let text = doc
  for (const change of [...changes].sort((a, b) => b.from - a.from)) {
    text = text.slice(0, change.from) + change.insert + text.slice(change.to)
  }
  return text
}

function insertDiagram(doc: string, cursor: number, code: string) {
  const { changes, cursor: after } = blockInsertion(
    doc,
    cursor,
    code,
    diagramPreambleChanges(doc)
  )
  return { text: apply(doc, changes), cursor: after }
}

const count = (text: string, needle: string) => text.split(needle).length - 1

const arrow = (
  from: [number, number],
  to: [number, number],
  label = '',
  extra: Partial<Arrow> = {}
): Arrow => ({
  from: { row: from[0], column: from[1] },
  to: { row: to[0], column: to[1] },
  label,
  position: 'above',
  style: 'plain',
  ...extra,
})

const MAIN =
  '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nText\n\\end{document}\n'

describe('commutative diagram: math', function () {
  it('finds math that would break the diagram', function () {
    for (const text of ['A', '\\mathbb{Z}', 'G/H', '\\{x\\}', 'f^{-1}', '']) {
      expect(isInvalidMath(text), text).to.be.false
    }
    for (const text of ['\\mathbb{Z', 'a}', 'a \\\\ b', 'a\\']) {
      expect(isInvalidMath(text), text).to.be.true
    }
    expect(isInvalidMath('\\left( A \\leftarrow B \\right)')).to.be.false
    for (const text of ['\\left(A', 'A\\right)', '{\\left(A}\\right)']) {
      expect(isInvalidMath(text), text).to.be.true
    }
  })

  it('escapes characters that would end a cell or the line', function () {
    expect(escapeMath(' A & B ')).to.equal('A \\symbol{38} B')
    expect(escapeMath('50% #1 \\& $')).to.equal('50\\% \\#1 \\symbol{38} \\$')
    // the cells are math already
    expect(escapeMath('$\\alpha$')).to.equal('\\alpha')
  })

  it('writes directions for any pair of cells', function () {
    const cell = (row: number, column: number) => ({ row, column })
    expect(arrowDirection(cell(0, 0), cell(0, 1))).to.equal('r')
    expect(arrowDirection(cell(0, 0), cell(1, 0))).to.equal('d')
    expect(arrowDirection(cell(1, 2), cell(0, 0))).to.equal('llu')
    expect(arrowDirection(cell(0, 0), cell(2, 1))).to.equal('rdd')
  })
})

// & as \& works in a slide and in an accessible PDF too
const BEGIN = '\\begin{tikzcd}[ampersand replacement=\\&]'

describe('commutative diagram: tikzcd code', function () {
  it('keeps TikZ from reading an object as options', function () {
    const cells = [
      ['[X,Y]', 'A[1]'],
      ['|G|', '[Y,Z]'],
    ]
    expect(tikzcdCode({ cells, arrows: [] }, true)).to.equal(
      [
        BEGIN,
        '    {[X,Y]} \\& A[1] \\\\',
        '    {|G|} \\& {[Y,Z]}',
        '\\end{tikzcd}',
      ].join('\n')
    )
  })

  it('does not emit the ampersand replacement token inside cells or labels', function () {
    const code = tikzcdCode({
      cells: [['A & B', '\\text{R\\&D}']],
      arrows: [arrow([0, 0], [0, 1], 'f & g')],
    })!
    expect(code).to.equal(
      [
        '\\[',
        BEGIN,
        '    A \\symbol{38} B \\arrow[r, "f \\symbol{38} g"] \\& \\text{R\\symbol{38}D}',
        '\\end{tikzcd}',
        '\\]',
      ].join('\n')
    )
  })

  it('writes objects A and B with an arrow labelled f', function () {
    expect(
      tikzcdCode({
        cells: [
          ['A', 'B'],
          ['', ''],
        ],
        arrows: [arrow([0, 0], [0, 1], 'f')],
      })
    ).to.equal(
      [
        '\\[',
        BEGIN,
        '    A \\arrow[r, "f"] \\& B',
        '\\end{tikzcd}',
        '\\]',
      ].join('\n')
    )
  })

  it('writes a commutative square with labels on both sides', function () {
    const code = tikzcdCode(
      {
        cells: [
          ['A', 'B'],
          ['C', 'D'],
        ],
        arrows: [
          arrow([0, 0], [0, 1], '\\phi'),
          arrow([0, 0], [1, 0], '\\psi', { position: 'above' }),
          arrow([0, 1], [1, 1], '\\eta', { position: 'below' }),
          arrow([1, 0], [1, 1], '\\xi', { position: 'below' }),
          arrow([0, 0], [1, 1], '', { style: 'dashed' }),
        ],
      },
      true
    )
    expect(code).to.equal(
      [
        BEGIN,
        '    A \\arrow[r, "\\phi"] \\arrow[d, "\\psi"\'] \\arrow[rd, dashed] \\& B \\arrow[d, "\\eta"] \\\\',
        '    C \\arrow[r, "\\xi"\'] \\& D',
        '\\end{tikzcd}',
      ].join('\n')
    )
  })

  it('puts labels of leftward and upward arrows on the chosen side', function () {
    const code = tikzcdCode({
      cells: [
        ['A', 'B'],
        ['C', ''],
      ],
      arrows: [
        arrow([0, 1], [0, 0], 'f', { position: 'above' }),
        arrow([0, 1], [0, 0], 'g', { position: 'below' }),
        arrow([1, 0], [0, 0], 'h', { position: 'above' }),
        arrow([1, 0], [0, 0], 'k', { position: 'below' }),
      ],
    })!
    expect(code).to.include('B \\arrow[l, "f"\'] \\arrow[l, "g"]')
    expect(code).to.include('C \\arrow[u, "h"] \\arrow[u, "k"\']')
  })

  it('writes arrow styles and braces labels with commas or quotes', function () {
    const code = tikzcdCode({
      cells: [['A', 'B', 'C']],
      arrows: [
        arrow([0, 0], [0, 1], 'f, g', { style: 'hook' }),
        arrow([0, 1], [0, 2], '"q"', { style: 'two-heads' }),
        arrow([0, 0], [0, 2], 'x \\mapsto y', { style: 'maps-to' }),
        arrow([0, 2], [0, 1], '', { style: 'equal' }),
      ],
    })!
    expect(code).to.include('\\arrow[r, hook, "{f, g}"]')
    expect(code).to.include('\\arrow[r, two heads, "{"q"}"]')
    expect(code).to.include('\\arrow[rr, maps to, "x \\mapsto y"]')
    expect(code).to.include('\\arrow[l, equal]')
  })

  it('keeps empty cells in the middle and leaves out empty ones at the end', function () {
    const code = tikzcdCode({
      cells: [
        ['', 'A', ''],
        ['', '', ''],
        ['B', '', ''],
        ['', '', ''],
      ],
      arrows: [arrow([2, 0], [0, 1], 'f')],
    })!
    expect(code.split('\n').slice(1, -1)).to.deep.equal([
      BEGIN,
      '     \\& A \\\\',
      '    \\\\',
      '    B \\arrow[ruu, "f"]',
      '\\end{tikzcd}',
    ])
  })

  it('writes nothing for an empty or invalid diagram', function () {
    expect(tikzcdCode({ cells: [['', '']], arrows: [] })).to.be.null
    expect(tikzcdCode({ cells: [['A{', 'B']], arrows: [] })).to.be.null
    expect(
      tikzcdCode({
        cells: [['A', 'B']],
        arrows: [arrow([0, 0], [0, 1], 'f}')],
      })
    ).to.be.null
    expect(tikzcdCode({ cells: [['A', 'B']], arrows: [arrow([0, 0], [0, 0])] }))
      .to.be.null
  })
})

describe('commutative diagram: preamble', function () {
  const code = tikzcdCode({
    cells: [['A', 'B']],
    arrows: [arrow([0, 0], [0, 1], 'f')],
  })!

  it('loads tikz-cd once', function () {
    const first = insertDiagram(MAIN, MAIN.indexOf('Text') + 4, code)
    expect(first.text).to.equal(
      `\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{tikz-cd}\n\\begin{document}\nText\n${code}\n\\end{document}\n`
    )
    const second = insertDiagram(first.text, first.cursor, code)
    expect(count(second.text, '\\usepackage{tikz-cd}')).to.equal(1)
    expect(count(second.text, '\\begin{tikzcd}')).to.equal(2)
  })

  it('ignores a package in a comment and keeps the cd library of TikZ', function () {
    const commented = MAIN.replace(
      '\\usepackage{amsmath}',
      '% \\usepackage{tikz-cd}\n% \\usetikzlibrary{cd}'
    )
    expect(diagramPreambleChanges(commented)).to.have.length(1)
    const library = MAIN.replace(
      '\\usepackage{amsmath}',
      '\\usepackage{tikz}\n\\usetikzlibrary{arrows.meta, cd}'
    )
    expect(diagramPreambleChanges(library)).to.deep.equal([])
  })

  it('changes no preamble in a file without one', function () {
    expect(diagramPreambleChanges('Some text\n')).to.deep.equal([])
  })

  it('loads what the objects and labels need', function () {
    const text = apply(MAIN, diagramPreambleChanges(MAIN, '\\mathbb{Z}'))
    expect(count(text, '\\usepackage{tikz-cd}')).to.equal(1)
    expect(count(text, '\\usepackage{amssymb}')).to.equal(1)
    expect(apply(text, diagramPreambleChanges(text, '\\mathbb{Z}'))).to.equal(
      text
    )
  })
})
