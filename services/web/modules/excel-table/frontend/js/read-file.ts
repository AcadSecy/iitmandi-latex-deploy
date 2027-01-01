// Opens a file of cells in the browser. Nothing is sent anywhere.

import { openCsv } from './csv'
import { openOds } from './ods'
import { Book, FileProblem } from './sheet'
import { openXlsx } from './xlsx'
import { decoded, Zip } from './zip'

/** Larger files are data, not a table for a report */
export const MAX_FILE = 25 * 1024 * 1024
export const ENDINGS = ['.xlsx', '.xlsm', '.ods', '.csv', '.tsv']

/** Whether a part with this name is in a file of the old kind */
function hasPart(bytes: Uint8Array, name: string) {
  const text = new TextDecoder('latin1').decode(bytes)
  return text.includes([...name].map(sign => `${sign}\0`).join(''))
}

/** Words in the encoding of old Windows programs, if they are not in UTF-8 */
function textIn(bytes: Uint8Array) {
  const text = decoded(bytes)
  return text.includes('\ufffd')
    ? new TextDecoder('windows-1252').decode(bytes)
    : text
}

export async function openFile(bytes: Uint8Array, name: string): Promise<Book> {
  if (bytes.length > MAX_FILE) throw new FileProblem('too_large')
  const starts = (...signs: number[]) =>
    signs.every((sign, i) => bytes[i] === sign)
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    // an .xls file, or a newer one that a password locks
    throw new FileProblem(
      hasPart(bytes, 'EncryptedPackage') ? 'locked' : 'old_excel'
    )
  }
  if (starts(0x50, 0x4b)) {
    const zip = new Zip(bytes)
    if (zip.has('content.xml')) return await openOds(zip)
    if (zip.names.some(name => name.startsWith('xl/'))) {
      return await openXlsx(zip)
    }
    throw new FileProblem('unknown_kind')
  }
  const isUtf16 = starts(0xff, 0xfe) || starts(0xfe, 0xff)
  if (!isUtf16 && bytes.subarray(0, 4096).includes(0)) {
    throw new FileProblem('unknown_kind')
  }
  const text = textIn(bytes)
  // a web page or XML that is called .xls
  if (/^\s*<(?:!doctype|html|\?xml|table)/i.test(text)) {
    throw new FileProblem('unknown_kind')
  }
  return openCsv(text, name.replace(/^.*\//, '').replace(/\.[^.]*$/, ''))
}
