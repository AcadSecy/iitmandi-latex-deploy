import { expect } from 'chai'
import {
  emptySheet,
  exampleSheet,
  isEmptySheet,
  sheetOf,
  sheetOfSelection,
  withCell,
  withPasted,
} from '../../frontend/js/sheet'
import { explain } from '../../frontend/js/explanation'
import {
  FileTooLarge,
  MAX_BYTES,
  readDataFile,
} from '../../frontend/js/project-file'
import strings from '../../../../locales/en.json'

const pasted = (...args: Parameters<typeof withPasted>) => {
  const result = withPasted(...args)
  if ('problem' in result) throw new Error(result.problem.kind)
  return result.sheet
}

describe('line fit: the grid', function () {
  it('grows while the last row is filled', function () {
    const sheet = emptySheet()
    expect(isEmptySheet(sheet)).to.equal(true)
    const last = sheet.rows.length - 1
    const next = withCell(sheet, last, 1, '5')
    expect(next.rows).to.have.length(last + 2)
    expect(next.rows[last]).to.deep.equal(['', '5', ''])
    // the others are the same rows, so that they are not drawn again
    expect(next.rows[0]).to.equal(sheet.rows[0])
    expect(withCell(sheet, -1, 0, 'Time').heads[0]).to.equal('Time')
  })

  it('puts a whole table in place of the old one', function () {
    const sheet = pasted(exampleSheet('a', 'b', 'c'), 'x\ty\n1\t2\n3\t4', 0, 0)
    expect(sheet.heads).to.deep.equal(['x', 'y', ''])
    expect(sheet.roles).to.deep.equal(['x', 'y', 'ey'])
    expect(sheet.rows.slice(0, 3)).to.deep.equal([
      ['1', '2', ''],
      ['3', '4', ''],
      ['', '', ''],
    ])
  })

  it('keeps the readings when one row is pasted at the start', function () {
    const old = sheetOf({
      heads: ['x', 'y'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    })
    expect(pasted(old, '1\t2.5', 0, 0).rows.slice(0, 2)).to.deep.equal([
      ['1', '2.5', ''],
      ['3', '4', ''],
    ])
    const named = pasted(old, 'Time (s)\tForce (N)', -1, 0)
    expect(named.heads).to.deep.equal(['Time (s)', 'Force (N)', ''])
    expect(named.rows[1]).to.deep.equal(['3', '4', ''])
  })

  it('pastes a column where the cursor is', function () {
    const old = sheetOf({
      heads: ['x', 'y'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    })
    const sheet = pasted(old, '7\n8\n9', 1, 1)
    expect(sheet.rows.slice(0, 4).map(row => row.join())).to.deep.equal([
      '1,2,',
      '3,7,',
      ',8,',
      ',9,',
    ])
    expect(sheet.heads).to.deep.equal(['x', 'y', ''])
    // and makes room at the side
    const wide = pasted(old, '7\t8\n9\t10', 0, 2)
    expect(wide.heads).to.have.length(4)
    expect(wide.roles).to.deep.equal(['x', 'y', 'ey', 'none'])
  })

  it('starts with a selected table of numbers only', function () {
    expect(sheetOfSelection('1 2\n3 4')!.rows[1].slice(0, 2)).to.deep.equal([
      '3',
      '4',
    ])
    expect(sheetOfSelection('In 2020 we had\n3 dogs')).to.equal(null)
    expect(sheetOfSelection('\\alpha 1\n2 3')).to.equal(null)
    expect(sheetOfSelection('')).to.equal(null)
  })
})

describe('line fit: explanation', function () {
  it('has a text for each case', function () {
    for (const model of ['line', 'origin', 'power', 'exponential'] as const) {
      for (const weights of ['none', 'x', 'y', 'both'] as const) {
        for (const freedom of [0, 3]) {
          const { sentences, formulas } = explain({
            model,
            weights,
            freedom,
            isExact: false,
          })
          for (const key of sentences) expect(strings).to.have.property(key)
          expect(new Set(formulas).size).to.equal(formulas.length)
          expect(sentences.includes('line_fit_how_weighted')).to.equal(
            weights !== 'none'
          )
        }
      }
    }
  })
})

describe('line fit: files of the project', function () {
  const snapshot = (docs: Record<string, string>, binary?: string) =>
    ({
      getDocPaths: () => Object.keys(docs),
      getDocContents: (path: string) => docs[path],
      getBinaryFileContents: async (_: string, options: { maxSize: number }) =>
        binary?.slice(0, options.maxSize) ?? null,
    }) as any

  it('reads the whole file', async function () {
    const long = 'x,y\n'.repeat(50000)
    expect(await readDataFile(snapshot({ 'a.csv': long }), 'a.csv')).to.equal(
      long
    )
    expect(await readDataFile(snapshot({}, long), 'b.csv')).to.equal(long)
  })

  it('does not read a part of a larger one', async function () {
    let error: unknown
    await readDataFile(
      snapshot({}, '1,2\n'.repeat(MAX_BYTES / 4 + 1)),
      'b.csv'
    ).catch(caught => {
      error = caught
    })
    expect(error).to.be.instanceOf(FileTooLarge)
  })
})
