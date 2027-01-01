import { expect } from 'chai'
import { document, fit } from './helpers'
import { makeTable } from './make-table'

const marks = (code: string) => code.match(/C\d+\./g) ?? []
const body = (code: string) =>
  code.replace(/^[^]*\\endhead|^[^]*\\endfirsthead/, '')

describe('what the ways keep', function () {
  it('keeps every cell, comment, caption, label and note of many tables', function () {
    this.timeout(60000)
    for (let seed = 1; seed <= 400; seed++) {
      const { kept, table } = makeTable(seed)
      const marked = table.replace('\\begin{tabular}', '\\begin{ta¦bular}')
      for (const headRows of [null, 0, 1, 2]) {
        for (const preamble of [
          '\\documentclass{article}',
          '\\documentclass[twocolumn]{article}',
        ]) {
          const { advice, code } = fit(document(marked, preamble), { headRows })
          for (const { id, reason } of advice.ways) {
            if (reason) continue
            const result = code(id)
            const where = `${id} ${headRows}\n${table}\n=====\n${result}`
            for (const text of kept) {
              if (id === 'pages' && text.startsWith('\\vspace')) continue
              // smaller type takes the place of the size that was there
              if (id !== 'pages' && /^\\(?:small|footnotesize)$/.test(text))
                continue
              expect(result.includes(text), `${text} in ${where}`).to.equal(
                true
              )
            }
            // the cells stand in their order, and only the head twice
            const order = marks(result)
            expect([...new Set(order)], where).to.deep.equal(marks(table))
            const rest = marks(body(result))
            expect(new Set(rest).size, where).to.equal(rest.length)
            // a name of a command must not run into the text after it
            expect(result, where).not.to.match(
              /\\end(?:first)?(?:head|foot)[a-zA-Z]/
            )
          }
        }
      }
    }
  })

  it('closes a tabular that is right before the end of its table', function () {
    const { code } = fit(
      document(
        `\\begin{table}\\begin{ta¦bular}{ll}a & ${'word '.repeat(40)}\\\\b & c\\end{tabular}\\end{table}`
      )
    )
    expect(code('wrap')).to.match(/b & c\\end\{tabularx\}\\end\{table\}$/)
    expect(code('pages')).to.match(/b & c\n\\end\{longtable\}/)
    expect(code('pages')).not.to.contain('tabular}')
  })

  it('keeps fonts and lengths of the table inside a group', function () {
    const { code } = fit(
      document(
        '\\begin{table}\n\\sffamily\n\\addtolength{\\tabcolsep}{2pt}\n\\begin{ta¦bular}{ll}\na & b\\\\\nc & d\\\\\n\\end{tabular}\n\\end{table}'
      )
    )
    expect(code('pages')).to.match(/^\{\\sffamily\n\\addtolength/)
    expect(code('pages')).to.match(/\\par\}$/)
  })

  it('keeps a comment in the columns from hiding the brace', function () {
    const { code } = fit(
      document(
        `\\begin{tabular}{\n l % name\n l % text\n}\na¦ & ${'word '.repeat(40)}\\\\\nc & d\\\\\n\\end{tabular}`
      )
    )
    for (const id of ['wrap', 'pages'] as const) {
      expect(code(id)).to.match(/% text\n\}/)
    }
  })

  it('does not take a table out of the text that flows around it', function () {
    const { way } = fit(
      document(
        '\\begin{wraptable}{r}{5cm}\n\\begin{ta¦bular}{ll}\na & b\\\\\nc & d\\\\\n\\end{tabular}\n\\end{wraptable}'
      )
    )
    expect(way('pages').reason).to.equal('inside')
    expect(way('turn').reason).to.equal('inside')
  })
})
