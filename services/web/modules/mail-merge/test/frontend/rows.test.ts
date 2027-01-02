import { expect } from 'chai'
import {
  guessName,
  listOf,
  readRows,
  repeatedNames,
} from '../../frontend/js/rows'

const column = (n: number) => (n === 0 ? 'Name' : `Column ${n}`)
const read = (text: string) => {
  const reading = readRows(text)
  return listOf(reading, reading.hasHeads, column)
}

describe('one for each name: reading the list', function () {
  it('reads cells of a spreadsheet, with line ends in a cell', function () {
    expect(
      read(
        'Name\tDepartment\r\nAsha "Ash" Verma\t"Civil\nEngineering"\r\n\t\r\n'
      )
    ).to.deep.equal({
      heads: ['Name', 'Department'],
      rows: [['Asha "Ash" Verma', 'Civil Engineering']],
    })
  })

  it('reads a CSV file with quotes, commas in cells and Hindi', function () {
    expect(
      read('\ufeffनाम,विभाग\n"Verma, Asha","He said ""yes"""\nरवि कुमार,भौतिकी')
    ).to.deep.equal({
      heads: ['नाम', 'विभाग'],
      rows: [
        ['Verma, Asha', 'He said "yes"'],
        ['रवि कुमार', 'भौतिकी'],
      ],
    })
  })

  it('reads one name in each line, numbered or not', function () {
    expect(read('1. Asha\n2. Ravi\n')).to.deep.equal({
      heads: ['Name'],
      rows: [['Asha'], ['Ravi']],
    })
    expect(read('Asha Verma\n  Ravi   Kumar ').rows).to.deep.equal([
      ['Asha Verma'],
      ['Ravi Kumar'],
    ])
    expect(read('Name\nAsha').heads).to.deep.equal(['Name'])
  })

  it('does not take people for headings', function () {
    expect(readRows('Asha,Physics\nRavi,Civil').hasHeads).to.equal(false)
    expect(readRows('S.No.,Full Name\n1,Asha').hasHeads).to.equal(true)
    expect(readRows('Name').hasHeads).to.equal(false)
  })

  it('keeps going with odd texts', function () {
    expect(read('')).to.deep.equal({ heads: [], rows: [] })
    expect(read('"Asha\nRavi').rows).to.deep.equal([['"Asha'], ['Ravi']])
    expect(read('a;b;;\nc;d;;').rows).to.deep.equal([
      ['a', 'b'],
      ['c', 'd'],
    ])
    const wide = read(Array(30).fill('x').join('\t'))
    expect(wide.heads).to.have.length(12)
    expect(new Set(wide.heads).size).to.equal(12)
  })

  it('gives every column its own name', function () {
    expect(read('Name,name,,{{x}}\na,b,c,d').heads).to.deep.equal([
      'Name',
      'name 2',
      'Column 3',
      'x',
    ])
  })

  it('finds the column with the names', function () {
    const at = (text: string) => guessName(read(text))
    expect(at('S.No.,Team name,Student Name\n1,A,Asha')).to.equal(2)
    expect(at('1,Asha\n2,Ravi')).to.equal(1)
    expect(at('')).to.equal(0)
  })

  it('finds names that are there twice', function () {
    expect(
      repeatedNames({ heads: ['n'], rows: [['A b'], ['c'], ['a B'], ['']] }, 0)
    ).to.deep.equal(['A b'])
  })
})
