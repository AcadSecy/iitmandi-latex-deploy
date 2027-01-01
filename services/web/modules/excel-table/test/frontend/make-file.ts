// Makes small spreadsheet files for the tests, part by part
import { crc32, deflateRawSync } from 'zlib'

const bytesOf = (text: string) => new TextEncoder().encode(text)

/** A zip file with these parts */
export function makeZip(
  parts: Record<string, string>,
  { isPacked = true, flags = 0 } = {}
) {
  const files: Buffer[] = []
  const directory: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(parts)) {
    const plain = bytesOf(text)
    const data = isPacked ? deflateRawSync(plain) : Buffer.from(plain)
    const title = Buffer.from(name)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt16LE(flags, 2)
    common.writeUInt16LE(isPacked ? 8 : 0, 4)
    common.writeUInt32LE(crc32(plain), 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(plain.length, 18)
    common.writeUInt16LE(title.length, 22)
    files.push(Buffer.from([0x50, 0x4b, 3, 4]), common, title, data)
    const rest = Buffer.alloc(14)
    rest.writeUInt32LE(at, 10)
    directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, rest, title)
    at += 30 + title.length + data.length
  }
  const list = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(parts).length, 8)
  end.writeUInt16LE(Object.keys(parts).length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  return new Uint8Array(Buffer.concat([...files, list, end]))
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006/relationships'

const relations = (list: [id: string, type: string, target: string][]) =>
  `<Relationships xmlns="${PACKAGE}">${list
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"/>`
    )
    .join('')}</Relationships>`

/** An .xlsx file: sheets by their names, as the XML inside <worksheet> */
export function makeXlsx(
  sheets: Record<string, string>,
  {
    strings = '',
    styles = '',
    workbook = '',
    hidden = [] as string[],
    more = {} as Record<string, string>,
  } = {}
) {
  const names = Object.keys(sheets)
  return makeZip({
    '_rels/.rels': relations([['rId1', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}">${workbook}<sheets>${names
      .map(
        (name, i) =>
          `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"${hidden.includes(name) ? ' state="hidden"' : ''}/>`
      )
      .join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': relations([
      ...names.map((_, i): [string, string, string] => [
        `rId${i + 1}`,
        'worksheet',
        `worksheets/sheet${i + 1}.xml`,
      ]),
      ['rS', 'sharedStrings', '/xl/sharedStrings.xml'],
      ['rY', 'styles', 'styles.xml'],
    ]),
    'xl/sharedStrings.xml': `<sst xmlns="${MAIN}">${strings}</sst>`,
    'xl/styles.xml': `<styleSheet xmlns="${MAIN}">${styles}</styleSheet>`,
    ...Object.fromEntries(
      names.map((name, i) => [
        `xl/worksheets/sheet${i + 1}.xml`,
        `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="${MAIN}">${sheets[name]}</worksheet>`,
      ])
    ),
    ...more,
  })
}

/** Rows of cells: numbers, or text as inline strings */
export const rowsXml = (rows: (string | number | null)[][]) =>
  `<sheetData>${rows
    .map(
      cells =>
        `<row>${cells
          .map(cell =>
            cell === null
              ? '<c/>'
              : typeof cell === 'number'
                ? `<c><v>${cell}</v></c>`
                : `<c t="inlineStr"><is><t>${cell}</t></is></c>`
          )
          .join('')}</row>`
    )
    .join('')}</sheetData>`
