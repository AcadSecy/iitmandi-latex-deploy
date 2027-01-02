import { expect } from 'chai'
import {
  cleanNumber,
  commasAreUnclear,
  guessRoles,
  MAX_ROWS,
  readingsOf,
  readTable,
  usualCommas,
} from '../../frontend/js/table-reading'

const tableOf = (text: string) => {
  const result = readTable(text)
  if ('problem' in result) throw new Error(JSON.stringify(result.problem))
  return result.table
}

describe('line fit: reading numbers', function () {
  it('keeps the digits as they were typed', function () {
    for (const [cell, number] of [
      ['1.50', '1.50'],
      [' +2 ', '2'],
      ['.5', '0.5'],
      ['-.5', '-0.5'],
      ['5.', '5'],
      ['−3.2', '-3.2'],
      ['1,50', '1.50'],
      ['1.5E+03', '1.5e03'],
      ['1.6e-19', '1.6e-19'],
      ['1.6 x 10^-19', '1.6e-19'],
      ['1,6·10⁻¹⁹', '1.6e-19'],
      ['3×10^{8}', '3e8'],
      ['10^-3', '1e-3'],
      ['10^{-3}', '1e-3'],
      ['10⁻³', '1e-3'],
      ['−10^3', '-1e3'],
      ['1,234.5', '1234.5'],
      ['1.234,5', '1234.5'],
      ['1,23,456', '123456'],
      ['1\u00a0234,5', '1234.5'],
      ['1 234 567', '1234567'],
    ]) {
      expect(cleanNumber(cell), cell).to.equal(number)
    }
  })

  it('takes nothing else for a number', function () {
    for (const cell of [
      '',
      'abc',
      '1.5 V',
      '-',
      'NaN',
      '1e400',
      '1e-400',
      '5%',
      '1 2',
      '#DIV/0!',
      '0x10',
    ]) {
      expect(cleanNumber(cell), cell).to.equal(null)
    }
  })

  it('takes no slip of the finger for a number', function () {
    for (const cell of [
      '0..52',
      '0,,5',
      '1.2.3',
      '1.5,3',
      '1,234,5',
      '12.05.2026',
      '1.2e3.4',
    ]) {
      expect(cleanNumber(cell), cell).to.equal(null)
    }
    expect(cleanNumber('12,34,567.8')).to.equal('1234567.8')
    expect(cleanNumber('1.234.567,8')).to.equal('1234567.8')
  })

  it('knows when 1,234 can mean two things', function () {
    expect(cleanNumber('1,234')).to.equal('1.234')
    expect(cleanNumber('1,234', 'thousands')).to.equal('1234')
    expect(cleanNumber('1,234e-2', 'thousands')).to.equal('1234e-2')
    expect(cleanNumber('1,234e-2', 'decimal')).to.equal('1.234e-2')
    expect(commasAreUnclear(['1,234', '2,345', '10'])).to.equal(true)
    // 0,5 and 1,23 are decimal numbers, so 1,234 is one
    expect(commasAreUnclear(['1,234', '0,5'])).to.equal(false)
    expect(commasAreUnclear(['1.5', '2'])).to.equal(false)
    expect(usualCommas(['1,234', '1.5'])).to.equal('thousands')
    expect(usualCommas(['1,234', '2,345'])).to.equal('decimal')
    expect(usualCommas(['1,234.5', '2,000'])).to.equal('thousands')
    expect(usualCommas(['1,234,567', '2,000'])).to.equal('thousands')
    expect(usualCommas(['1,234', '1,5'])).to.equal('decimal')
    expect(usualCommas(['1.234,5', '2,000'])).to.equal('decimal')
  })

  it('offers the comma choice for grouped readings with powers of ten', function () {
    expect(commasAreUnclear(['1,234e-2', '2,345 × 10⁻²'])).to.equal(true)
    expect(commasAreUnclear(['1,234e-2', '2,34e-2'])).to.equal(false)
    expect(commasAreUnclear(['1,234e306'])).to.equal(false)
  })

  it('uses the mantissa of a power of ten to infer thousands grouping', function () {
    expect(usualCommas(['2.5 × 10⁴', '1,234'])).to.equal('thousands')
    expect(usualCommas(['1,234,567 × 10⁴', '1,234'])).to.equal('thousands')
    expect(usualCommas(['2.5 × 10^900', '1,234'])).to.equal('decimal')
  })
})

describe('line fit: reading tables', function () {
  it('reads cells of a spreadsheet', function () {
    expect(
      tableOf('Time (s)\tVoltage (V)\r\n0,5\t1,30\r\n1,0\t2,10\r\n')
    ).to.deep.equal({
      heads: ['Time (s)', 'Voltage (V)'],
      rows: [
        ['0,5', '1,30'],
        ['1,0', '2,10'],
      ],
    })
    // an empty cell keeps its place, empty rows go
    expect(tableOf('1\t\t3\n\t\t\n4\t5\t6').rows).to.deep.equal([
      ['1', '', '3'],
      ['4', '5', '6'],
    ])
  })

  it('reads CSV files', function () {
    expect(tableOf('x,y\n1,2\n3,4')).to.deep.equal({
      heads: ['x', 'y'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    })
    expect(tableOf('"Time, s";"U ""max"""\n1,5;2,5').heads).to.deep.equal([
      'Time, s',
      'U "max"',
    ])
    expect(tableOf('\ufeffx,y\n"1,5","2,5"').rows).to.deep.equal([
      ['1,5', '2,5'],
    ])
    expect(tableOf('sep=;\na;b\n1;2').heads).to.deep.equal(['a', 'b'])
    expect(tableOf('1, 2\n3, 4').rows).to.deep.equal([
      ['1', '2'],
      ['3', '4'],
    ])
  })

  it('reads columns with spaces between them', function () {
    expect(tableOf('1,5 2,3\n2,5 3,3').rows).to.deep.equal([
      ['1,5', '2,3'],
      ['2,5', '3,3'],
    ])
    expect(tableOf('Time (s)   Voltage (V)\n1   2\n3   4')).to.deep.equal({
      heads: ['Time (s)', 'Voltage (V)'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    })
    expect(tableOf('t U\n1 2\n3 4').heads).to.deep.equal(['t', 'U'])
  })

  it('passes over what an instrument writes at the top', function () {
    const table = tableOf(
      '# made by a meter\nModel,DS1054\nDate,2026-01-05 10:20\n\nTime,Channel 1\ns,mV\n0,1.5\n1,2.5'
    )
    expect(table.heads).to.deep.equal(['Time (s)', 'Channel 1 (mV)'])
    expect(table.rows).to.have.length(2)
  })

  it('has a limit, and says how many rows there are', function () {
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `${i},${i}`).join('\n')
    expect(tableOf(`x,y\n${lines(MAX_ROWS)}`).rows).to.have.length(MAX_ROWS)
    expect(readTable(lines(MAX_ROWS + 1))).to.deep.equal({
      problem: { kind: 'rows', count: MAX_ROWS + 1 },
    })
    expect(readTable(' \n ')).to.deep.equal({ problem: { kind: 'empty' } })
  })

  it('reads a large file without delay', function () {
    const text = Array.from(
      { length: 60000 },
      (_, i) => `${i},${i * 2},"a ""b"" c"`
    ).join('\n')
    const start = Date.now()
    expect(readTable(text)).to.have.property('problem')
    expect(Date.now() - start).to.be.below(2000)
  })

  it('shows text without numbers as it is', function () {
    expect(tableOf('a,b\nc,d')).to.deep.equal({
      heads: ['a', 'b'],
      rows: [['c', 'd']],
    })
    expect(tableOf('hello').heads).to.deep.equal(['hello'])
  })
})

describe('line fit: which column is which', function () {
  const roles = (...heads: string[]) => guessRoles(heads).join(' ')

  it('goes by the headings', function () {
    expect(roles('', '')).to.equal('x y')
    expect(roles('t (s)', 'U (V)', 'dU (V)')).to.equal('x y ey')
    expect(roles('t', 'U', 'Error in U')).to.equal('x y ey')
    expect(roles('t', 'dt', 'U', 'dU')).to.equal('x ex y ey')
    expect(roles('t', 'U', 'dt', 'dU')).to.equal('x y ex ey')
    expect(roles('t', 'U', '±')).to.equal('x y ey')
    expect(roles('t', 'U', 'σ_U', 'I', 'σ_I')).to.equal('x y ey none none')
    expect(roles('x', 'y', 'z')).to.equal('x y none')
    expect(roles('only')).to.equal('x')
  })

  it('takes a difference for a reading when there is no other', function () {
    expect(roles('t (s)', 'ΔT (K)')).to.equal('x y')
    expect(roles('Load', 'Uncertainty')).to.equal('x y')
  })
})

describe('line fit: readings of a table', function () {
  it('says which cells and rows it cannot use', function () {
    const result = readingsOf(
      [
        ['1', '2', '±0.1'],
        ['2', 'abc', '0.1'],
        ['', '', ''],
        ['4', '', '0.1'],
        ['5', '6', '-0.2'],
        ['6', '7', ''],
      ],
      ['x', 'y', 'ey'],
      'decimal'
    )
    expect(result.readings).to.deep.equal([
      { row: 0, x: '1', y: '2', ex: null, ey: '0.1' },
      { row: 4, x: '5', y: '6', ex: null, ey: null },
      { row: 5, x: '6', y: '7', ex: null, ey: null },
    ])
    expect(result.bad).to.deep.equal([
      { row: 1, column: 1, text: 'abc' },
      { row: 4, column: 2, text: '-0.2' },
    ])
    expect(result.incomplete).to.deep.equal([1, 3])
  })
})
