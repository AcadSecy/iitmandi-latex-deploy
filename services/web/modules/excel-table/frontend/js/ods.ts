// Reads an .ods file of LibreOffice, which keeps the text of each cell as shown

import {
  Align,
  Book,
  Cell,
  FileProblem,
  finishedSheet,
  MAX_COLUMNS,
  MAX_ROWS,
  Range,
  Sheet,
} from './sheet'
import { attribute, childOf, childrenOf, parseXml } from './xml'
import type { Zip } from './zip'

type Look = { bold: boolean; italic: boolean; align?: Align }

const ALIGNS: Record<string, Align> = {
  start: 'left',
  left: 'left',
  center: 'center',
  end: 'right',
  right: 'right',
}

function looksIn(content: Element) {
  const looks = new Map<string, Look>()
  for (const style of childrenOf(
    childOf(content, 'automatic-styles'),
    'style'
  )) {
    const text = childOf(style, 'text-properties')
    const paragraph = childOf(style, 'paragraph-properties')
    const rawAlign = attribute(paragraph, 'text-align') ?? ''
    const align = Object.hasOwn(ALIGNS, rawAlign) ? ALIGNS[rawAlign] : undefined
    looks.set(attribute(style, 'name') ?? '', {
      bold: attribute(text, 'font-weight') === 'bold',
      italic: attribute(text, 'font-style') === 'italic',
      ...(align ? { align } : {}),
    })
  }
  return looks
}

function textOf(element: Element): string {
  let text = ''
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === 3) text += node.textContent
    else if (node.nodeType === 1) {
      const child = node as Element
      if (child.localName === 's') {
        text += ' '.repeat(Math.min(100, Number(attribute(child, 'c') ?? 1)))
      } else if (child.localName === 'tab') text += ' '
      else if (child.localName === 'line-break') text += '\n'
      else if (child.localName !== 'note' && child.localName !== 'annotation') {
        text += textOf(child)
      }
    }
  }
  return text
}

/** The rows or cells in a group, which can hold groups of their own */
function* rowsIn(element: Element): Generator<Element> {
  for (const child of childrenOf(element)) {
    if (child.localName === 'table-row') yield child
    else if (/^table-(?:header-rows|rows|row-group)$/.test(child.localName)) {
      yield* rowsIn(child)
    }
  }
}

const countOf = (element: Element, name: string) =>
  Math.max(1, Number(attribute(element, name) ?? 1) || 1)

function readTable(table: Element, looks: Map<string, Look>): Sheet {
  const rows: (Cell | undefined)[][] = []
  const merges: Range[] = []
  const hiddenRows = new Set<number>()
  const hiddenColumns = new Set<number>()
  let isCut = false
  let at = 0
  for (const column of Array.from(
    table.getElementsByTagNameNS('*', 'table-column')
  )) {
    const count = countOf(column, 'number-columns-repeated')
    if (/collapse|filter/.test(attribute(column, 'visibility') ?? '')) {
      for (let i = at; i < Math.min(at + count, MAX_COLUMNS); i++) {
        hiddenColumns.add(i)
      }
    }
    at += count
  }
  let row = 0
  for (const element of rowsIn(table)) {
    const repeat = countOf(element, 'number-rows-repeated')
    const cells: (Cell | undefined)[] = []
    let column = 0
    for (const c of childrenOf(element)) {
      const isCovered = c.localName === 'covered-table-cell'
      if (!isCovered && c.localName !== 'table-cell') continue
      const count = countOf(c, 'number-columns-repeated')
      const text = [...childrenOf(c, 'p')].map(textOf).join('\n')
      if (text !== '' && !isCovered) {
        const type = attribute(c, 'value-type') ?? 'string'
        const look = looks.get(attribute(c, 'style-name') ?? '')
        const cell: Cell = {
          text,
          kind: /^(?:float|percentage|currency)$/.test(type)
            ? 'number'
            : /^(?:date|time)$/.test(type)
              ? 'date'
              : 'text',
          ...(look?.bold ? { bold: true } : {}),
          ...(look?.italic ? { italic: true } : {}),
          ...(look?.align ? { align: look.align } : {}),
        }
        for (let i = 0; i < count && column + i < MAX_COLUMNS; i++) {
          cells[column + i] = cell
        }
        if (column + count > MAX_COLUMNS) isCut = true
      }
      const right = column + countOf(c, 'number-columns-spanned') - 1
      const bottom = row + countOf(c, 'number-rows-spanned') - 1
      if ((right > column || bottom > row) && row < MAX_ROWS) {
        merges.push({ top: row, left: column, bottom, right })
      }
      column += count
    }
    const isFilled = cells.some(Boolean)
    if (isFilled && row + repeat > MAX_ROWS) isCut = true
    const isHidden = /collapse|filter/.test(
      attribute(element, 'visibility') ?? ''
    )
    for (let i = row; i < Math.min(row + repeat, MAX_ROWS); i++) {
      if (isFilled) rows[i] = cells
      if (isHidden) hiddenRows.add(i)
    }
    row += repeat
    if (row >= MAX_ROWS && isCut) break
  }
  return finishedSheet(
    attribute(table, 'name') ?? '',
    rows,
    merges,
    hiddenRows,
    hiddenColumns,
    { isCut, emptyFormulas: 0 }
  )
}

export async function openOds(zip: Zip): Promise<Book> {
  const manifest = await zip.text('META-INF/manifest.xml')
  if (manifest && /<(?:\w+:)?encryption-data[\s/>]/.test(manifest)) {
    throw new FileProblem('locked')
  }
  const text = await zip.text('content.xml')
  if (!text) throw new FileProblem('unknown_kind')
  const content = parseXml(text)
  const body = childOf(childOf(content, 'body'), 'spreadsheet')
  const all = [...childrenOf(body, 'table')]
  if (all.length === 0) throw new FileProblem('unknown_kind')
  const hiddenStyles = new Set(
    [...childrenOf(childOf(content, 'automatic-styles'), 'style')]
      .filter(
        style =>
          attribute(childOf(style, 'table-properties'), 'display') === 'false'
      )
      .map(style => attribute(style, 'name'))
  )
  const visible = all.filter(
    table => !hiddenStyles.has(attribute(table, 'style-name'))
  )
  const tables = visible.length > 0 ? visible : all
  const looks = looksIn(content)
  return {
    names: tables.map(table => attribute(table, 'name') ?? ''),
    read: async index => readTable(tables[index], looks),
  }
}
