import { EditorSelection, EditorState } from '@codemirror/state'
import { getIndentUnit, indentString } from '@codemirror/language'

// Pasted images go in this top-level folder
export const FIGURES_FOLDER = 'figures'

// The image types a paste is uploaded for, and the extension each is saved
// with. Only types that pdfLaTeX, XeLaTeX and LuaLaTeX can include: a gif or
// webp would give "Unknown graphics extension", so those pastes go to the
// figure modal as before.
export const PASTED_IMAGE_EXTENSIONS: ReadonlyMap<string, string> = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
])

/**
 * The image file a paste holds, or null if the paste is not just one image:
 * no file, several files, a file of another type, or text as well as the file.
 * Spreadsheets and word processors put a picture of the copied cells next to
 * the text, and the text is what the user wants then.
 */
export function pastedImageFile(
  data: DataTransfer | null | undefined
): File | null {
  if (!data || data.files.length !== 1) {
    return null
  }
  if (Array.from(data.types).includes('text/plain')) {
    return null
  }
  const file = data.files[0]
  return file && PASTED_IMAGE_EXTENSIONS.has(file.type) ? file : null
}

export const isTeXFile = (name: string | null | undefined) =>
  /\.tex$/i.test(name ?? '')

const pad = (value: number) => String(value).padStart(2, '0')

/** `YYYYMMDD-HHMMSS`, in local time */
export function timestamp(date: Date) {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

/**
 * `pasted-YYYYMMDD-HHMMSS.<extension>`, with `-2`, `-3`, … before the
 * extension while the name is taken. Names are compared ignoring case, so
 * that a project downloaded to a Mac or Windows keeps both files.
 */
export function pastedImageName(
  date: Date,
  extension: string,
  taken: Iterable<string>
): string {
  const takenNames = new Set(Array.from(taken, name => name.toLowerCase()))
  const base = `pasted-${timestamp(date)}`
  for (let n = 1; ; n++) {
    const name = `${base}${n === 1 ? '' : `-${n}`}.${extension}`
    if (!takenNames.has(name.toLowerCase())) {
      return name
    }
  }
}

export const withoutExtension = (name: string) => name.replace(/\.[^.]*$/, '')

/**
 * The change that replaces `from`–`to` with a figure showing
 * `figures/<name>`: on lines of its own, indented like the line it starts
 * on, with the cursor in `\caption{}`.
 */
export function figureInsertion(
  state: EditorState,
  from: number,
  to: number,
  name: string
) {
  const startLine = state.doc.lineAt(from)
  const before = state.sliceDoc(startLine.from, from)
  const startsLine = before.trim() === ''
  const baseIndent = startsLine ? before : /^[ \t]*/.exec(startLine.text)![0]

  const endLine = state.doc.lineAt(to)
  const textAfter = state.sliceDoc(to, endLine.to).trim() !== ''

  const unit = indentString(state, getIndentUnit(state))
  const figure = [
    '\\begin{figure}',
    `${unit}\\centering`,
    `${unit}\\includegraphics[width=\\linewidth]{${FIGURES_FOLDER}/${name}}`,
    `${unit}\\caption{}`,
    `${unit}\\label{fig:${withoutExtension(name)}}`,
    '\\end{figure}',
  ].join(`\n${baseIndent}`)

  const insert =
    (startsLine ? '' : `\n${baseIndent}`) +
    figure +
    (textAfter ? `\n${baseIndent}` : '')

  const caption = '\\caption{'
  return {
    changes: { from, to, insert },
    selection: EditorSelection.cursor(
      from + insert.indexOf(caption) + caption.length
    ),
  }
}
