import { expect } from 'chai'
import {
  emptySheet,
  groupsIn,
  MAX_ROWS,
  namedData,
  numberColumns,
  pointsIn,
  readSheet,
  roomy,
  sheetOfSelection,
  withCell,
  withPasted,
} from '../../frontend/js/chart-data'

const sheetOf = (text: string) => {
  const result = readSheet(text)
  if ('problem' in result) throw new Error(result.problem.kind)
  return roomy(result.table)
}

describe('chart data', function () {
  it('takes names and series from pasted cells', function () {
    const sheet = sheetOf(
      'Subject\tA\tB\r\nPhysics\t62\t68,5\r\nहिन्दी\t55\t\r\nIT & CS\tabsent\t12 %\r\n'
    )
    const data = namedData(sheet, 'decimal')
    expect(data.names).to.deep.equal(['Physics', 'हिन्दी', 'IT & CS'])
    expect(data.series).to.deep.equal([
      { name: 'A', values: ['62', '55', null] },
      { name: 'B', values: ['68.5', null, '12'] },
    ])
    expect(data.bad).to.deep.equal([{ row: 2, column: 1, text: 'absent' }])
  })

  it('sees that years above the numbers are headings', function () {
    expect(
      sheetOf('City\t2023\t2024\nMandi\t5\t7\nShimla\t6\t8').heads
    ).to.deep.equal(['City', '2023', '2024'])
    // but not where the years are the data
    expect(sheetOf('Ravi\t2003\nAsha\t2004\nDev\t2001').heads).to.deep.equal([
      '',
      '',
      '',
    ])
  })

  it('reads a long list in parts', function () {
    const lines = Array.from({ length: 1700 }, (_, i) => `${i}\t${i / 2}`)
    const sheet = sheetOf(['x\ty', ...lines].join('\n'))
    expect(sheet.heads.slice(0, 2)).to.deep.equal(['x', 'y'])
    expect(sheet.rows).to.have.length(1700)
    expect(sheet.rows[1699].slice(0, 2)).to.deep.equal(['1699', '849.5'])
    const more = readSheet(
      Array(MAX_ROWS + 50)
        .fill('1\t2')
        .join('\n')
    )
    expect(more).to.deep.equal({ problem: { kind: 'rows', count: 2050 } })
  })

  it('finds groups in columns or by their names', function () {
    const byColumn = groupsIn(sheetOf('A\tB\n1\t4\n2\t5\n3\t'), 'decimal')
    expect(byColumn.groups).to.deep.equal([
      { name: 'A', values: ['1', '2', '3'] },
      { name: 'B', values: ['4', '5'] },
    ])
    const byName = groupsIn(
      sheetOf('Group\tTime (s)\nred\t1\nblue\t4\nred\t2\nblue\t5'),
      'decimal'
    )
    expect(byName.groups).to.deep.equal([
      { name: 'red', values: ['1', '2'] },
      { name: 'blue', values: ['4', '5'] },
    ])
    expect(byName.heads).to.deep.equal(['Group', 'Time (s)'])
  })

  it('takes points that have both numbers', function () {
    const sheet = sheetOf('t\tu\n1\t2\n2\t\n3\tx\n4\t1e-3')
    const { points, bad } = pointsIn(sheet, 0, 1, 'decimal')
    expect(points).to.deep.equal([
      ['1', '2'],
      ['4', '1e-3'],
    ])
    expect(bad).to.have.length(1)
    expect(numberColumns(sheet, 'decimal')).to.deep.equal([0, 1])
  })

  it('pastes into the middle and types below the last row', function () {
    const sheet = sheetOf('a\tb\n1\t2\n3\t4')
    const pasted = withPasted(sheet, '7\t8\n9\t10', 1, 1)
    if ('problem' in pasted) throw new Error()
    expect(pasted.sheet.rows[1]).to.deep.equal(['3', '7', '8'])
    expect(pasted.sheet.heads).to.deep.equal(['a', 'b', ''])
    const typed = withCell(emptySheet(), 5, 0, '1')
    expect(typed.rows).to.have.length(7)
  })

  it('starts with a selected table only', function () {
    expect(sheetOfSelection('a,1\nb,2')?.rows[1][1]).to.equal('2')
    expect(sheetOfSelection('In 2024 we measured 5 things.')).to.equal(null)
    expect(sheetOfSelection('\\section{1}\n2')).to.equal(null)
    expect(sheetOfSelection('')).to.equal(null)
  })
})
