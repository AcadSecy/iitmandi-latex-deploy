import { Table, tablesOf } from './html-table'

/** A notebook as the dialog shows it, the same for both versions of the format */
export type Notebook = {
  /** The name of the file without .ipynb */
  name: string
  /** What listings calls the language of the code, or null */
  language: string | null
  cells: Cell[]
  pictures: Picture[]
}

export type Cell = {
  id: string
  kind: 'text' | 'code'
  source: string
  outputs: Output[]
  /** What the author of the notebook folded away or tagged as hidden */
  hidesCode: boolean
  hidesOutput: boolean
}

export type Output =
  | { type: 'text'; text: string; isWarning: boolean; isStream?: boolean }
  | { type: 'error'; name: string; message: string }
  | { type: 'table'; table: Table }
  | { type: 'picture'; picture: string }
  | { type: 'latex'; latex: string; text: string }
  /** Something that only lives in a browser, such as a slider */
  | { type: 'other' }

export type Picture = {
  id: string
  mime: string
  /** In base64, or the text of an SVG */
  data: string
  alt: string
}

export type NotebookProblem =
  | 'too-large'
  | 'not-json'
  | 'not-notebook'
  | 'old'
  | 'empty'

export class NotebookError extends Error {
  constructor(public problem: NotebookProblem) {
    super(problem)
  }
}

export const MAX_BYTES = 80 * 1024 * 1024

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const objects = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter(isObject) : []
/** Text is one string, or the lines of it */
const textOf = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : Array.isArray(value)
      ? value.filter(part => typeof part === 'string').join('')
      : ''

const LANGUAGES: Record<string, string> = {
  python: 'Python',
  python2: 'Python',
  python3: 'Python',
  ipython: 'Python',
  r: 'R',
  ir: 'R',
  octave: 'Octave',
  matlab: 'Matlab',
  sql: 'SQL',
  bash: 'bash',
  'c++': 'C++',
  c: 'C',
  java: 'Java',
  scala: 'Scala',
  ruby: 'Ruby',
  haskell: 'Haskell',
  go: 'Go',
  perl: 'Perl',
}

function languageOf(metadata: Json) {
  const info = isObject(metadata.language_info) ? metadata.language_info : {}
  const kernel = isObject(metadata.kernelspec) ? metadata.kernelspec : {}
  for (const value of [info.name, kernel.language, kernel.name]) {
    if (typeof value !== 'string') continue
    const name = value.toLowerCase().replace(/^x?(c\+\+)\d*$/, '$1')
    return Object.hasOwn(LANGUAGES, name) ? LANGUAGES[name] : null
  }
  return 'Python'
}

// Names of kinds of data in version 3
const OLD_NAMES: Record<string, string> = {
  text: 'text/plain',
  html: 'text/html',
  latex: 'text/latex',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpeg: 'image/jpeg',
  pdf: 'application/pdf',
}
const PICTURES = [
  'image/png',
  'image/jpeg',
  'image/svg+xml',
  'image/gif',
  'image/webp',
]

const OBJECT = /<[\w.][^<>]*>/g
const OBJECT_WORDS =
  /^<(?:Figure|IPython|class|BarContainer)| at 0x[0-9a-f]|object|axes/i

/** What a notebook prints about an object, which tells a reader nothing */
function isObjectName(text: string) {
  let found = 0
  const drop = () => {
    found++
    return ''
  }
  let rest = text
    .replace(OBJECT, name => (OBJECT_WORDS.test(name) ? drop() : name))
    .replace(/Text\([\d.-]+, [\d.-]+, .*\)/g, drop)
  // plt.hist gives its numbers together with the bars
  if (/<BarContainer/.test(text)) {
    rest = rest.replace(/array\(\[[^\]]*\]\)/g, '')
  }
  return found > 0 && /^[\s[\](),.]*$/.test(rest)
}

/** Without the colours of a terminal, and with lines as they ended up */
export function plainOutput(text: string) {
  let result = text
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
  // a progress bar writes over its own line
  if (result.includes('\r')) {
    result = result
      .split('\n')
      .map(line => line.split('\r').filter(Boolean).pop() ?? '')
      .join('\n')
  }
  for (let i = 0; i < 20 && /[^\b\n]\u0008/.test(result); i++) {
    result = result.replace(/[^\b\n]\u0008/g, '')
  }
  return result
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .split('\n')
    .map(line => line.trimEnd())
    .join('\n')
    .replace(/^\n+/, '')
    .trimEnd()
}

/** Stands before the id of a picture inside of Markdown */
export const PLACE = 'notebook/'

const DATA_ADDRESS =
  /data:(image\/[\w.+-]+)(?:;[\w=-]+)*;base64,([A-Za-z0-9+/=\s%]*)/g

class Reader {
  pictures: Picture[] = []

  private picture(mime: string, data: string, alt = '') {
    const id = `picture-${this.pictures.length + 1}`
    this.pictures.push({ id, mime, data, alt })
    return id
  }

  cell(cell: Json, index: number): Cell | null {
    const metadata = isObject(cell.metadata) ? cell.metadata : {}
    const jupyter = isObject(metadata.jupyter) ? metadata.jupyter : {}
    const tags = Array.isArray(metadata.tags) ? metadata.tags : []
    const has = (...names: string[]) =>
      names.some(name =>
        tags.some(
          tag => typeof tag === 'string' && tag.replace(/_/g, '-') === name
        )
      )
    const type = cell.cell_type
    const base = {
      id: `cell-${index}`,
      hidesCode:
        jupyter.source_hidden === true ||
        metadata.cellView === 'form' ||
        metadata.hide_input === true ||
        has('hide-input', 'remove-input', 'hide-cell', 'remove-cell'),
      hidesOutput:
        jupyter.outputs_hidden === true ||
        has('hide-output', 'remove-output', 'hide-cell', 'remove-cell'),
    }
    if (type === 'code') {
      return {
        ...base,
        kind: 'code',
        source: textOf(cell.source ?? cell.input)
          .replace(/\r\n?/g, '\n')
          .replace(/^(?:[ \t]*\n)+|\s+$/g, ''),
        outputs: joinStreams(
          objects(cell.outputs).flatMap(output => this.read(output))
        ),
      }
    }
    let source = textOf(cell.source).replace(/\r\n?/g, '\n')
    if (type === 'heading') {
      const level = typeof cell.level === 'number' ? cell.level : 1
      source = `${'#'.repeat(Math.min(6, Math.max(1, level)))} ${source.replace(/\s*\n\s*/g, ' ')}`
    } else if (type !== 'markdown' && type !== 'raw') {
      return null
    }
    return {
      ...base,
      kind: 'text',
      source: this.withPictures(source, cell.attachments),
      outputs: [],
    }
  }

  /** Pictures inside of the text get short names */
  private withPictures(source: string, attachments: unknown) {
    let text = source.replace(
      DATA_ADDRESS,
      (_, mime: string, data: string) => PLACE + this.picture(mime, data)
    )
    if (!isObject(attachments)) return text
    const used = new Map<Json, string>()
    text = text.replace(
      /attachment:([^\s"'<>)\]]+)/g,
      (whole: string, name: string) => {
        let plain = name
        try {
          plain = decodeURIComponent(name)
        } catch {
          // a name with a % of its own
        }
        const file = attachments[name] ?? attachments[plain]
        if (!isObject(file)) return whole
        const previous = used.get(file)
        if (previous) return PLACE + previous
        const mime = PICTURES.find(mime => textOf(file[mime]))
        if (!mime) return whole
        const id = this.picture(mime, textOf(file[mime]))
        used.set(file, id)
        return PLACE + id
      }
    )
    return text
  }

  private read(output: Json): Output[] {
    const type = output.output_type
    if (type === 'stream') {
      const text = textOf(output.text)
      const name = output.name ?? output.stream
      return text
        ? [{ type: 'text', text, isWarning: name === 'stderr', isStream: true }]
        : []
    }
    if (type === 'error' || type === 'pyerr') {
      return [
        {
          type: 'error',
          name: textOf(output.ename) || 'Error',
          message: plainOutput(textOf(output.evalue)),
        },
      ]
    }
    if (
      type !== 'display_data' &&
      type !== 'execute_result' &&
      type !== 'pyout'
    )
      return []
    const data: Json = isObject(output.data)
      ? output.data
      : Object.fromEntries(
          Object.entries(OLD_NAMES)
            .filter(([name]) => name in output)
            .map(([name, mime]) => [mime, output[name]])
        )
    return this.display(data)
  }

  /** The richest form that a report can show */
  private display(data: Json): Output[] {
    const latex = textOf(data['text/latex']).trim()
    const text = plainOutput(textOf(data['text/plain']))
    if (latex) return [{ type: 'latex', latex, text }]
    const mime = PICTURES.find(mime => textOf(data[mime]).trim())
    if (mime) {
      const alt = /^<Figure/.test(text) ? '' : text
      const picture = this.picture(mime, textOf(data[mime]), alt.slice(0, 200))
      return [{ type: 'picture', picture }]
    }
    const html = textOf(data['text/html'])
    if (html) {
      const tables = tablesOf(html)
      if (tables.length > 0) {
        return tables.map(table => ({ type: 'table', table }))
      }
    }
    const markdown = textOf(data['text/markdown']).trim()
    const printed = markdown || text
    if (printed && !isObjectName(printed)) {
      return [{ type: 'text', text: printed, isWarning: false }]
    }
    return html ||
      Object.keys(data).some(mime => /^application\//.test(mime)) ||
      /\bobject>$/.test(text)
      ? [{ type: 'other' }]
      : []
  }
}

/** A program that prints often has many pieces of output for one text */
function joinStreams(outputs: Output[]) {
  const result: Output[] = []
  for (const output of outputs) {
    const last = result.at(-1)
    if (
      output.type === 'text' &&
      last?.type === 'text' &&
      output.isWarning === last.isWarning
    ) {
      // what is no stream begins on a line of its own
      const gap =
        output.isStream && last.isStream
          ? ''
          : last.text.endsWith('\n')
            ? ''
            : '\n'
      result[result.length - 1] = {
        ...last,
        text: last.text + gap + output.text,
      }
    } else {
      result.push(output)
    }
  }
  return result.flatMap((output): Output[] => {
    if (output.type !== 'text') return [output]
    const text = plainOutput(output.text)
    return text ? [{ type: 'text', text, isWarning: output.isWarning }] : []
  })
}

/** Reads the text of an .ipynb file of version 3 or 4 */
export function parseNotebook(text: string, fileName: string): Notebook {
  const name =
    fileName
      .replace(/^.*[\\/]/, '')
      .replace(/(?:\.ipynb)?(?:\.json|\.txt)?$/i, '')
      .trim() || 'notebook'
  let file: unknown
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new NotebookError('not-json')
  }
  if (!isObject(file)) throw new NotebookError('not-notebook')
  const sheets = objects(file.worksheets)
  if (!Array.isArray(file.cells) && sheets.length === 0) {
    const isOld = typeof file.nbformat === 'number' && file.nbformat < 3
    throw new NotebookError(isOld ? 'old' : 'not-notebook')
  }
  const source = Array.isArray(file.cells)
    ? objects(file.cells)
    : sheets.flatMap(sheet => objects(sheet.cells))
  const reader = new Reader()
  const cells = source
    .map((cell, index) => reader.cell(cell, index + 1))
    .filter(
      (cell): cell is Cell =>
        cell !== null && (cell.source.trim() !== '' || cell.outputs.length > 0)
    )
  if (cells.length === 0) throw new NotebookError('empty')
  const metadata = isObject(file.metadata) ? file.metadata : {}
  return {
    name,
    language: languageOf(metadata),
    cells,
    pictures: reader.pictures,
  }
}
