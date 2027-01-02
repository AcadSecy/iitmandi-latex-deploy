import { isNumber } from '../../../paste-table/frontend/js/utils/spreadsheet-table'
import { Book, Cell, finishedSheet, MAX_COLUMNS, MAX_ROWS } from './sheet'

/** The sign between the cells: the one that divides most lines alike */
function separatorOf(text: string) {
  const named = /^sep=(.)\r?\n/i.exec(text)
  if (named) return named[1]
  const lines = text
    .slice(0, 20000)
    .replace(/"(?:[^"]|"")*"/g, '')
    .split('\n')
    .filter(line => line.trim() !== '')
    .slice(0, 50)
  let best = ','
  let most = 0
  for (const sign of ['\t', ';', ',', '|']) {
    const counts = lines.map(line => line.split(sign).length - 1)
    const usual = counts.sort((a, b) => a - b)[Math.floor(counts.length / 2)]
    const same = counts.filter(count => count === usual).length
    const score = usual > 0 ? same * 10 + Math.min(usual, 9) : 0
    if (score > most) [best, most] = [sign, score]
  }
  return best
}

export function splitCsv(
  source: string,
  most = MAX_ROWS,
  maxColumns = MAX_COLUMNS
) {
  const separator = separatorOf(source)
  const text = source.replace(/^sep=.\r?\n/i, '')
  const rows: string[][] = [[]]
  let cell = ''
  let isQuoted = false
  let isCut = false
  const pushCell = () => {
    const row = rows[rows.length - 1]
    if (row.length < maxColumns) row.push(cell)
    else if (cell.trim() !== '') isCut = true
    cell = ''
  }
  for (let i = 0; i < text.length; i++) {
    const sign = text[i]
    if (isQuoted) {
      if (sign !== '"') cell += sign
      else if (text[i + 1] === '"') cell += text[i++]
      else isQuoted = false
    } else if (sign === '"' && cell.trim() === '') {
      cell = ''
      isQuoted = true
    } else if (sign === separator) {
      pushCell()
    } else if (sign === '\n' || sign === '\r') {
      if (sign === '\r' && text[i + 1] === '\n') i++
      pushCell()
      if (rows.length >= most) {
        return { rows, isCut: isCut || text.slice(i).trim() !== '' }
      }
      rows.push([])
    } else cell += sign
  }
  if (cell !== '' || rows[rows.length - 1].length > 0) {
    pushCell()
  }
  return { rows, isCut }
}

export function openCsv(text: string, name: string): Book {
  return {
    names: [name],
    async read() {
      const { rows, isCut } = splitCsv(text.replace(/^\ufeff/, ''))
      const cells = rows.map(row =>
        row.slice(0, MAX_COLUMNS).map((value): Cell | undefined => {
          const text = value.trim()
          return text === ''
            ? undefined
            : { text, kind: isNumber(text) ? 'number' : 'text' }
        })
      )
      return finishedSheet(name, cells, [], new Set(), new Set(), {
        isCut: isCut || rows.some(row => row.length > MAX_COLUMNS),
        emptyFormulas: 0,
      })
    },
  }
}
