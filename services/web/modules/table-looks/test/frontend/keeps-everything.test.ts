import { expect } from 'chai'
import { makeTable } from '../../../table-fit/test/frontend/make-table'
import { LOOK_IDS } from '../../frontend/js/looks'
import { inDocument, look } from './helpers'

const squeeze = (text: string) => text.replace(/\s+/g, ' ')
/** The names of the cells and texts, in their order */
const marks = (code: string) => code.match(/[CK]\d+\./g) ?? []
const ampersands = (code: string) =>
  (code.replace(/(?<!\\)%[^\n]*/g, '').match(/(?<!\\)&/g) ?? []).length

describe('what the looks keep', function () {
  it('keeps every cell, comment, caption, label and note of many tables', function () {
    this.timeout(400000)
    let count = 0
    for (let seed = 1; seed <= 64; seed++) {
      const { kept, table } = makeTable(seed)
      const marked = inDocument(
        table.replace('\\begin{tabular}', '\\begin{ta¦bular}')
      )
      for (const id of LOOK_IDS) {
        for (const headRows of [undefined, 0, 2]) {
          const { result, reason, text } = look(marked, id, {
            ...(headRows !== undefined && { headRows }),
            colour: 'teal',
            bold: seed % 2 === 0,
            air: [1, 1.15, 1.5][seed % 3],
            caption: seed % 4 < 2 ? 'above' : 'below',
            columns: seed % 5 === 0 ? { 0: 'c' } : {},
          })
          if (reason) continue
          const where = `${seed} ${id} ${headRows}\n${table}\n=====\n${text}`
          expect(result, where).not.to.equal(null)
          count++
          for (const part of kept) {
            // the space between the rows is a part of the look
            if (part.includes('arraystretch')) continue
            expect(
              squeeze(text).includes(squeeze(part).trim()),
              `${part} in ${where}`
            ).to.equal(true)
          }
          expect(marks(text).sort(), where).to.deep.equal(marks(table).sort())
          expect(ampersands(text), where).to.equal(ampersands(table))
          // a second time changes nothing
          const before = text.replace('\\begin{tabular}', '\\begin{ta¦bular}')
          const again = look(before, id, {
            ...(headRows !== undefined && { headRows }),
            colour: 'teal',
            bold: seed % 2 === 0,
            air: [1, 1.15, 1.5][seed % 3],
            caption: seed % 4 < 2 ? 'above' : 'below',
          })
          expect(again.text, where).to.equal(text)
          // and back again, nothing of this look is left
          const clean = look(before, 'clean', {
            air: 1,
            bold: false,
            ...(headRows !== undefined && { headRows }),
          }).text
          expect(clean, where).not.to.match(
            /\\rowcolor|\\hline|\\cline|textcolor|teal|\{[^{}]*\|[^{}]*\}/
          )
        }
      }
    }
    expect(count).to.be.greaterThan(1000)
  })
})
