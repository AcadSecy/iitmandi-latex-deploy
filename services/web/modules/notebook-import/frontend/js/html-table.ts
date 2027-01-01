/** A table out of a page, such as pandas writes it */
export type Table = {
  /** Rows of the head; a cell may go over several columns */
  head: HeadCell[][]
  rows: string[][]
  /** How many columns at the left name the row */
  labels: number
  columns: number
  /** What stands below it, such as "500 rows × 12 columns" */
  note: string
}
export type HeadCell = { text: string; span: number }

const MOST_COLUMNS = 200
const MOST_ROWS = 2000

const clean = (element: Element) =>
  (element.textContent ?? '').replace(/\s+/g, ' ').trim()

const spanOf = (cell: Element, name: string, most: number) =>
  Math.min(most, Math.max(1, Number(cell.getAttribute(name)) || 1))

/** The tables in the HTML of an output. It is only read and never shown. */
export function tablesOf(html: string): Table[] {
  if (!/<table/i.test(html)) return []
  // scripts of a page never run here, and a browser would note each of them
  const quiet = html.replace(/<[a-zA-Z][^<>]*>/g, tag =>
    tag.replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  )
  const page = new DOMParser().parseFromString(quiet, 'text/html')
  return [...page.querySelectorAll('table')]
    .filter(
      table =>
        !table.querySelector('table, img, canvas, input, video') &&
        !table.parentElement?.closest('table')
    )
    .flatMap(table => readTable(table) ?? [])
}

type Spot = { text: string; isLabel: boolean; span: number }

function readTable(table: Element): Table | null {
  const rows = [...table.querySelectorAll('tr')].slice(0, MOST_ROWS)
  const grid: Spot[][] = rows.map(() => [])
  const isHead = rows.map(
    row =>
      row.parentElement?.tagName === 'THEAD' ||
      (row.children.length > 0 &&
        [...row.children].every(({ tagName }) => tagName === 'TH'))
  )
  rows.forEach((row, r) => {
    let c = 0
    for (const cell of row.children) {
      if (!/^T[DH]$/.test(cell.tagName)) continue
      while (grid[r][c]) c++
      const columns = spanOf(cell, 'colspan', MOST_COLUMNS)
      const down = Math.min(rows.length - r, spanOf(cell, 'rowspan', MOST_ROWS))
      const text = clean(cell)
      for (let y = 0; y < down; y++) {
        for (let x = 0; x < columns && c + x < MOST_COLUMNS; x++) {
          grid[r + y][c + x] ??= {
            text: y === 0 && x === 0 ? text : '',
            isLabel: cell.tagName === 'TH',
            span: y === 0 && x === 0 ? columns : 0,
          }
        }
      }
      c += columns
    }
  })
  const columns = Math.max(0, ...grid.map(row => row.length))
  let headRows = isHead.findIndex(head => !head)
  if (headRows === -1) headRows = isHead.length > 1 ? 1 : 0
  const body = grid
    .slice(headRows)
    .filter(row => Object.values(row).some(({ text }) => text))
  if (columns === 0 || body.length === 0) return null
  let labels = 0
  while (labels < columns && body.every(row => row[labels]?.isLabel)) labels++
  if (labels === columns) labels = 0

  const head = grid.slice(0, headRows).map(row => {
    const cells: HeadCell[] = []
    for (let c = 0; c < columns; c++) {
      const spot = row[c]
      // what a wider cell covers has no cell of its own
      if (spot?.span === 0 && cells.length > 0 && covered(row, c)) continue
      cells.push({ text: spot?.text ?? '', span: Math.max(1, spot?.span ?? 1) })
    }
    return cells
  })
  const note = clean(
    table.parentElement?.querySelector('p') ??
      table.ownerDocument.createElement('p')
  )
  return {
    head: joinNames(
      head.filter(row => row.some(({ text }) => text)),
      labels
    ),
    rows: body.map(row =>
      Array.from({ length: columns }, (_, c) => row[c]?.text ?? '')
    ),
    labels,
    columns,
    note: /^[\d,]+ rows? × [\d,]+ columns?$/.test(note) ? note : '',
  }
}

const covered = (row: Spot[], at: number) => {
  for (let c = at - 1; c >= 0; c--) {
    if (row[c]?.span) return c + row[c].span > at
  }
  return false
}

/** pandas names the labels in a row of their own, below the other names */
function joinNames(head: HeadCell[][], labels: number) {
  const last = head.at(-1)
  const before = head.at(-2)
  if (
    !last ||
    !before ||
    labels === 0 ||
    [...last, ...before].some(({ span }) => span > 1) ||
    !last.every(({ text }, c) => c < labels || !text) ||
    !before.every(({ text }, c) => c >= labels || !text)
  )
    return head
  return [
    ...head.slice(0, -2),
    before.map((cell, c) => (c < labels ? last[c] : cell)),
  ]
}
