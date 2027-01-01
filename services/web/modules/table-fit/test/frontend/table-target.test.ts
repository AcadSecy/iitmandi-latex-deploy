import { expect } from 'chai'
import { tablesOf } from '../../frontend/js/table-target'
import { document, find, LONG, NUMBERS, SENTENCES, stateOf } from './helpers'

const problem = (marked: string) => {
  const found = find(document(marked))
  return found.kind === 'problem' ? found.problem : found.kind
}

describe('finding a table', function () {
  it('takes the whole table environment, from anywhere in it', function () {
    for (const place of [
      '\\centering',
      'Ti-6Al',
      '\\caption',
      '\\end{table}',
    ]) {
      const text = NUMBERS.replace('¦', '')
      const found = find(document(text.replace(place, `¦${place}`)))
      expect(found.kind).to.equal('table')
      if (found.kind !== 'table') return
      expect(found.target.table.text).to.equal(text)
      expect(found.target.caption).to.equal('Alloys')
      expect(found.target.table.columns).to.have.length(9)
      expect(found.target.table.rows).to.have.length(3)
    }
  })

  it('finds a tabular on its own, and one that is selected', function () {
    const found = find(
      document('Text\n\n\\begin{tabular}{ll}\na & ¦b\n\\end{tabular}')
    )
    expect(found.kind).to.equal('table')
    if (found.kind !== 'table') return
    expect(found.target.table.holder).to.equal(null)
    expect(found.target.table.rows).to.have.length(1)
  })

  it('says when there is none at the cursor and lists the others', function () {
    const doc = document(
      `He¦re\n${NUMBERS.replace('¦', '')}\n% \\begin{tabular}{l}x\\end{tabular}\n\\begin{verbatim}\n\\begin{tabular}{l}x\\end{tabular}\n\\end{verbatim}\n\\begin{tabular}{l}y\\end{tabular}`
    )
    expect(find(doc).kind).to.equal('none')
    expect(
      tablesOf(stateOf(doc)).map(({ line, caption }) => [line, caption])
    ).to.deep.equal([
      [8, 'Alloys'],
      [21, ''],
    ])
  })

  it('leaves nested tables alone from both sides', function () {
    const nested = (a: string, b: string) =>
      `\\begin{tabular}{ll}\na${a} & \\begin{tabular}{l}x${b}\\\\y\\end{tabular} \\\\\n\\end{tabular}`
    expect(problem(nested('¦', ''))).to.deep.equal({ kind: 'nested' })
    expect(problem(nested('', '¦'))).to.deep.equal({ kind: 'nested' })
  })

  it('refuses what it can not read, and says why', function () {
    expect(problem('\\begin{tabular}{lY}¦a & b\\end{tabular}')).to.deep.equal({
      kind: 'column',
      letter: 'Y',
    })
    expect(
      problem('\\begin{tabular}{ll}¦a & b \\\\ a & b & c \\\\\\end{tabular}')
    ).to.deep.equal({ kind: 'cells', row: 2, has: 3, columns: 2 })
    expect(
      problem('\\begin{tabular}{ll}¦\\input{rows}\\end{tabular}')
    ).to.deep.equal({ kind: 'input' })
    expect(problem('\\begin{tabular}{ll}¦\\hline\\end{tabular}')).to.deep.equal(
      {
        kind: 'empty',
      }
    )
    const two = '\\begin{tabular}{l}a\\end{tabular}'
    expect(problem(`\\begin{table}¦${two}\n${two}\\end{table}`)).to.deep.equal({
      kind: 'several',
    })
  })

  it('says when a table is fitted already', function () {
    const inside: [string, string, string][] = [
      [
        '\\begin{tabularx}{\\linewidth}{lX}a & ¦b\\end{tabularx}',
        'wraps',
        'tabularx',
      ],
      ['\\begin{longtable}{ll}a & ¦b\\end{longtable}', 'pages', 'longtable'],
      [
        '\\resizebox{\\textwidth}{!}{%\n\\begin{tabular}{ll}a & ¦b\\end{tabular}}',
        'shrunk',
        'resizebox',
      ],
      [
        '\\begin{landscape}\\begin{table}\\begin{tabular}{ll}a & ¦b\\end{tabular}\\end{table}\\end{landscape}',
        'turned',
        'landscape',
      ],
    ]
    for (const [text, how, name] of inside) {
      expect(problem(text), name).to.deep.equal({ kind: 'fitted', how, name })
    }
  })

  it('counts cells past \\&, math, comments and \\multicolumn', function () {
    const found = find(
      document(
        '\\begin{tabular}{*{2}{l}r}¦\na \\& b & $\\begin{matrix}1 & 2\\end{matrix}$ % & no\n & \\verb|&| \\\\\n\\multicolumn{2}{c}{x} & {1 & 2} \\\\[2pt]\n\\cline{1-2}\n\\end{tabular}'
      )
    )
    if (found.kind !== 'table') throw new Error(found.kind)
    expect(
      found.target.table.rows.map(row => row.cells.map(cell => cell.column))
    ).to.deep.equal([
      [0, 1, 2],
      [0, 2],
    ])
    expect(found.target.table.tail.rules.map(({ name }) => name)).to.deep.equal(
      ['cline']
    )
  })

  it('reads the samples of the other tests', function () {
    for (const sample of [LONG, SENTENCES]) {
      expect(find(document(sample)).kind).to.equal('table')
    }
  })
})
