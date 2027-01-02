// Reads an .xlsx file, which is a zip of XML parts

import {
  formatNumber,
  formatText,
  isSystemDate,
  knownFormat,
} from './number-format'
import {
  Align,
  Book,
  Cell,
  FileProblem,
  finishedSheet,
  MAX_COLUMNS,
  MAX_ROWS,
  Part,
  placeOf,
  Range,
  readRange,
  Sheet,
} from './sheet'
import { attribute, childOf, childrenOf, parseXml } from './xml'
import { decoded, Zip } from './zip'

type Text = { text: string; parts?: Part[] }

type Look = {
  format: string
  isSystemDate: boolean
  bold: boolean
  italic: boolean
  align?: Align
}

/** A path in the file, as seen from the folder of another part */
function pathFrom(folder: string, target: string) {
  const parts = target.startsWith('/') ? [] : folder.split('/').filter(Boolean)
  for (const part of target.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

async function relationsOf(zip: Zip, path: string) {
  const folder = folderOf(path)
  const text = await zip.text(
    `${folder}_rels/${path.slice(folder.length)}.rels`
  )
  const relations = new Map<string, { type: string; path: string }>()
  if (!text) return relations
  for (const relation of childrenOf(parseXml(text), 'Relationship')) {
    const id = attribute(relation, 'Id')
    const target = attribute(relation, 'Target')
    if (!id || !target || attribute(relation, 'TargetMode') === 'External') {
      continue
    }
    relations.set(id, {
      type: (attribute(relation, 'Type') ?? '').split('/').pop()!,
      path: pathFrom(folder, target),
    })
  }
  return relations
}

const isOn = (element: Element | undefined) =>
  element !== undefined &&
  !/^(?:0|false)$/.test(attribute(element, 'val') ?? '')

// Excel writes signs that XML does not allow as _x000D_
const plain = (text: string) =>
  text.replace(/_x([0-9A-F]{4})_/gi, (_, code) => {
    const sign = String.fromCharCode(parseInt(code, 16))
    return sign === '\r' ? '' : sign
  })

/** The text of a shared or inline string, without hints on how to say it */
function textOf(element: Element): Text {
  let text = ''
  const parts: Part[] = []
  for (const child of childrenOf(element)) {
    if (child.localName === 't') {
      text += plain(child.textContent ?? '')
    } else if (child.localName === 'r') {
      const piece = plain(childOf(child, 't')?.textContent ?? '')
      const look = childOf(child, 'rPr')
      const place = attribute(childOf(look, 'vertAlign'), 'val')
      text += piece
      parts.push({
        text: piece,
        ...(isOn(childOf(look, 'b')) ? { bold: true } : {}),
        ...(isOn(childOf(look, 'i')) ? { italic: true } : {}),
        ...(place === 'superscript'
          ? { shift: 'up' as const }
          : place === 'subscript'
            ? { shift: 'down' as const }
            : {}),
      })
    }
  }
  return parts.length > 0 ? { text, parts } : { text }
}

function looksIn(styles: Element | null): Look[] {
  if (!styles) return []
  const formats = new Map<number, string>()
  for (const one of childrenOf(childOf(styles, 'numFmts'), 'numFmt')) {
    formats.set(
      Number(attribute(one, 'numFmtId')),
      attribute(one, 'formatCode') ?? 'General'
    )
  }
  const fonts = [...childrenOf(childOf(styles, 'fonts'), 'font')].map(font => ({
    bold: isOn(childOf(font, 'b')),
    italic: isOn(childOf(font, 'i')),
  }))
  return [...childrenOf(childOf(styles, 'cellXfs'), 'xf')].map(xf => {
    const id = Number(attribute(xf, 'numFmtId') ?? 0)
    const font = fonts[Number(attribute(xf, 'fontId') ?? 0)]
    const align = attribute(childOf(xf, 'alignment'), 'horizontal')
    return {
      format: formats.get(id) ?? knownFormat(id),
      isSystemDate: isSystemDate(id),
      bold: font?.bold ?? false,
      italic: font?.italic ?? false,
      ...(align === 'left' || align === 'center' || align === 'right'
        ? { align }
        : align === 'centerContinuous'
          ? { align: 'center' as const }
          : {}),
    }
  })
}

/** More than this at once would stop the page for seconds */
const MAX_XML = 16 * 1024 * 1024
/** Excel itself allows at most 16,384 columns in a row */
const MAX_ROW_CELLS = 20_000

/**
 * The XML of the rows that are shown and of what follows them. A sheet can
 * have a million rows, and building all of them would stop the page.
 */
export function firstRows(xml: string, most: number) {
  // Markup inside a comment or a cell's CDATA does not count as worksheet tags.
  const tags =
    /<(?:!\[CDATA\[[^]*?\]\]>|!--[^]*?-->|(\/(\w+:)?row\s*>)|((?:\w+:)?c[\s/>]))/g
  let from = 0
  let rows = 0
  let cells = 0
  let prefix = ''
  for (let match; (match = tags.exec(xml)); ) {
    if (tags.lastIndex > MAX_XML) break
    if (match[1]) {
      from = tags.lastIndex
      prefix = match[2] ?? ''
      cells = 0
      if (++rows === most) break
    } else if (match[3] && ++cells > MAX_ROW_CELLS) {
      throw new FileProblem('too_large')
    }
  }
  if (xml.length > MAX_XML && from === 0) throw new FileProblem('too_large')
  if (rows < most && xml.length <= MAX_XML) {
    return { xml, isCut: false }
  }
  const tail =
    /<(?:!\[CDATA\[[^]*?\]\]>|!--[^]*?-->|(\/(?:\w+:)?sheetData\s*>)|((?:\w+:)?row[\s/>]))/g
  tail.lastIndex = from
  let hasMore = false
  for (let match; (match = tail.exec(xml)); ) {
    if (match[2]) hasMore = true
    if (match[1]) {
      return hasMore
        ? { xml: xml.slice(0, from) + xml.slice(match.index), isCut: true }
        : { xml, isCut: false }
    }
  }
  if (!hasMore) return { xml, isCut: false }
  // the part was too large to be read whole
  return {
    xml: `${xml.slice(0, from)}</${prefix}sheetData></${prefix}worksheet>`,
    isCut: true,
  }
}

/** Days from the first day of Excel to a date such as 2026-12-31T10:00:00 */
function serialOf(text: string, from1904: boolean) {
  const time = Date.parse(
    /(?:Z|[+-]\d\d:\d\d)$/.test(text)
      ? text
      : `${text.length > 10 ? text : `${text}T00:00:00`}Z`
  )
  if (Number.isNaN(time)) return null
  return (
    (time -
      Date.UTC(from1904 ? 1904 : 1899, from1904 ? 0 : 11, from1904 ? 1 : 30)) /
    86400000
  )
}

const DEFAULT_WIDTH = 8.43

/** The widths of the columns in characters, and which are hidden */
function columnsIn(worksheet: Element) {
  const usual =
    Number(attribute(childOf(worksheet, 'sheetFormatPr'), 'defaultColWidth')) ||
    DEFAULT_WIDTH
  const widths = Array<number>(MAX_COLUMNS).fill(usual)
  const hidden = new Set<number>()
  for (const col of childrenOf(childOf(worksheet, 'cols'), 'col')) {
    const from = Number(attribute(col, 'min')) - 1
    const to = Math.min(Number(attribute(col, 'max')), MAX_COLUMNS)
    const width = Number(attribute(col, 'width'))
    const isHidden =
      /^(?:1|true)$/.test(attribute(col, 'hidden') ?? '') ||
      attribute(col, 'width') === '0'
    for (let column = Math.max(0, from); column < to; column++) {
      if (width > 0) widths[column] = width
      if (isHidden) hidden.add(column)
    }
  }
  return { widths, hidden }
}

function readSheet(
  name: string,
  source: string,
  isPart: boolean,
  strings: Text[],
  looks: Look[],
  from1904: boolean
): Sheet {
  const { xml, isCut } = firstRows(source, MAX_ROWS)
  if (isPart && !isCut) throw new FileProblem('too_large')
  const worksheet = parseXml(xml)
  const { widths, hidden: hiddenColumns } = columnsIn(worksheet)
  const rows: (Cell | undefined)[][] = []
  const hiddenRows = new Set<number>()
  let isLarger = isCut
  let emptyFormulas = 0
  let row = -1
  for (const element of childrenOf(childOf(worksheet, 'sheetData'), 'row')) {
    const rawRow = attribute(element, 'r')
    const parsedRow = rawRow === null ? NaN : Number(rawRow)
    row = Number.isInteger(parsedRow) && parsedRow > 0 ? parsedRow - 1 : row + 1
    if (row >= MAX_ROWS) {
      isLarger = true
      break
    }
    if (/^(?:1|true)$/.test(attribute(element, 'hidden') ?? '')) {
      hiddenRows.add(row)
    }
    const cells: (Cell | undefined)[] = []
    let column = -1
    for (const c of childrenOf(element, 'c')) {
      column = placeOf(attribute(c, 'r') ?? '')?.column ?? column + 1
      if (column >= MAX_COLUMNS) {
        // a far cell with only a colour does not count
        isLarger ||=
          childOf(c, 'v') !== undefined || childOf(c, 'is') !== undefined
        continue
      }
      const look = looks[Number(attribute(c, 's') ?? 0)]
      const format = look?.format ?? 'General'
      const type = attribute(c, 't') ?? 'n'
      const value = childOf(c, 'v')?.textContent ?? null
      let cell: Cell | null = null
      const asText = ({ text, parts }: Text): Cell => ({
        text: formatText(text, format),
        kind: 'text',
        ...(parts && parts.length > 0 ? withOneLook(parts) : {}),
      })
      if (type === 'inlineStr') {
        const is = childOf(c, 'is')
        if (is) cell = asText(textOf(is))
      } else if (value === null || (value === '' && type !== 'str')) {
        if (childOf(c, 'f')) emptyFormulas++
      } else if (type === 's') {
        const text = strings[Number(value)]
        if (text) cell = asText(text)
      } else if (type === 'str') {
        cell = asText({ text: plain(value) })
      } else if (type === 'b') {
        cell = {
          text: value === '1' ? 'TRUE' : 'FALSE',
          kind: 'text',
          align: 'center',
        }
      } else if (type === 'e') {
        cell = { text: value, kind: 'text' }
      } else {
        const number = type === 'd' ? serialOf(value, from1904) : Number(value)
        if (number === null || Number.isNaN(number)) {
          cell = { text: value, kind: 'text' }
        } else {
          cell = formatNumber(
            number,
            type === 'd' && format === 'General' ? 'yyyy-mm-dd' : format,
            { width: widths[column], from1904 }
          )
          if (look?.isSystemDate && cell.kind === 'date') {
            cell.systemDate = number
          }
        }
      }
      if (!cell) continue
      cells[column] = {
        ...cell,
        ...(look?.bold || cell.bold ? { bold: true } : {}),
        ...(look?.italic || cell.italic ? { italic: true } : {}),
        ...(look?.align ? { align: look.align } : {}),
      }
    }
    rows[row] = cells
  }
  const merges: Range[] = [
    ...childrenOf(childOf(worksheet, 'mergeCells'), 'mergeCell'),
  ].flatMap(merge => {
    const range = readRange(attribute(merge, 'ref') ?? '')
    return range && range.top < MAX_ROWS && range.left < MAX_COLUMNS
      ? [range]
      : []
  })
  return finishedSheet(name, rows, merges, hiddenRows, hiddenColumns, {
    isCut: isLarger,
    emptyFormulas,
    from1904,
  })
}

/** Bold on all pieces is the look of the cell, and pieces that differ stay */
export function withOneLook(parts: Part[]): Partial<Cell> {
  const filled = parts.filter(({ text }) => text.trim() !== '')
  if (filled.length === 0) return {}
  const bold = filled.every(({ bold }) => bold)
  const italic = filled.every(({ italic }) => italic)
  const isMixed = filled.some(
    part =>
      part.shift !== undefined ||
      Boolean(part.bold) !== bold ||
      Boolean(part.italic) !== italic
  )
  return {
    ...(bold ? { bold } : {}),
    ...(italic ? { italic } : {}),
    ...(isMixed ? { parts } : {}),
  }
}

export async function openXlsx(zip: Zip): Promise<Book> {
  const first = [...(await relationsOf(zip, '')).values()].find(
    ({ type }) => type === 'officeDocument'
  )
  const path = first?.path ?? 'xl/workbook.xml'
  if (/\.bin$/i.test(path)) throw new FileProblem('old_excel')
  const text = await zip.text(path)
  if (!text) throw new FileProblem('unknown_kind')
  const workbook = parseXml(text)
  const relations = await relationsOf(zip, path)
  const partOf = (kind: string) =>
    [...relations.values()].find(({ type }) => type === kind)?.path
  const from1904 = /^(?:1|true)$/.test(
    attribute(childOf(workbook, 'workbookPr'), 'date1904') ?? ''
  )
  const sheets = [...childrenOf(childOf(workbook, 'sheets'), 'sheet')].flatMap(
    sheet => {
      // r:id, which another tool may write with another prefix
      const id =
        sheet.getAttribute('r:id') ??
        Array.from(sheet.attributes).find(
          ({ localName, namespaceURI }) => localName === 'id' && namespaceURI
        )?.value
      const part = id ? relations.get(id) : undefined
      // a sheet can also be a chart alone
      return part?.type === 'worksheet'
        ? [
            {
              name: attribute(sheet, 'name') ?? '',
              path: part.path,
              isHidden: (attribute(sheet, 'state') ?? 'visible') !== 'visible',
            },
          ]
        : []
    }
  )
  const visible = sheets.filter(({ isHidden }) => !isHidden)
  const shown = visible.length > 0 ? visible : sheets
  if (shown.length === 0) throw new FileProblem('no_sheets')

  let common: Promise<{ strings: Text[]; looks: Look[] }> | null = null
  const readCommon = async () => {
    const stringsPath = partOf('sharedStrings')
    const stylesPath = partOf('styles')
    const strings = stringsPath ? await zip.text(stringsPath) : null
    const styles = stylesPath ? await zip.text(stylesPath) : null
    return {
      strings: strings
        ? [...childrenOf(parseXml(strings), 'si')].map(textOf)
        : [],
      looks: looksIn(styles ? parseXml(styles) : null),
    }
  }
  return {
    names: shown.map(({ name }) => name),
    async read(index) {
      const { name, path } = shown[index]
      common ??= readCommon()
      const { strings, looks } = await common
      const part = await zip.read(path)
      if (!part) throw new FileProblem('damaged')
      return readSheet(
        name,
        decoded(part.bytes),
        part.isCut,
        strings,
        looks,
        from1904
      )
    },
  }
}
