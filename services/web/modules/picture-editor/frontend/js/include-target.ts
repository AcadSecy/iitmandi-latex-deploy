// The \includegraphics at the cursor, and how it names the new picture
import { maskLiteralText } from '@/features/source-editor/languages/latex/mask-literal-text'
import { maskComments } from '../../../page-setup/frontend/js/preamble'

export type IncludeTarget = {
  from: number
  to: number
  /** The command as it stands in the text */
  text: string
  /** The picture as it is written there */
  name: string
}

const INCLUDE =
  /\\includegraphics\s*\*?\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\]\s*){0,2}\{([^{}]*)\}/g

const visible = (doc: string) => maskComments(maskLiteralText(doc))

function includesIn(doc: string): IncludeTarget[] {
  return [...visible(doc).matchAll(INCLUDE)].map(match => ({
    from: match.index,
    to: match.index + match[0].length,
    text: doc.slice(match.index, match.index + match[0].length),
    name: match[1].trim(),
  }))
}

/**
 * The \includegraphics that the cursor is in. Else the only one on its line,
 * or the only one in the figure around it.
 */
export function includeAt(doc: string, cursor: number): IncludeTarget | null {
  const all = includesIn(doc)
  if (all.length === 0) return null
  const own = all.find(({ from, to }) => from <= cursor && cursor <= to)
  if (own) return own
  const only = (from: number, to: number) => {
    const inside = all.filter(
      include => include.from >= from && include.to <= to
    )
    return inside.length === 1 ? inside[0] : null
  }
  const lineEnd = doc.indexOf('\n', cursor)
  const line = only(
    doc.lastIndexOf('\n', cursor - 1) + 1,
    lineEnd === -1 ? doc.length : lineEnd
  )
  if (line) return line
  const text = visible(doc)
  for (const [name] of [['figure'], ['figure*'], ['wrapfigure']]) {
    const from = text.lastIndexOf(`\\begin{${name}}`, cursor)
    if (from === -1) continue
    const end = text.indexOf(`\\end{${name}}`, from)
    if (end !== -1 && cursor <= end + name.length + 6) return only(from, end)
  }
  return null
}

const EXTENSIONS = ['', '.png', '.jpg', '.jpeg', '.PNG', '.JPG', '.JPEG']

/**
 * The path in the project of a picture as it is written. `folders` are those
 * in which LaTeX looks, each with a / at its end or empty.
 */
export function findPath(
  name: string,
  paths: string[],
  folders: string[]
): string | null {
  const clean = name.replace(/^"|"$/g, '').replace(/^(?:\.\/)+/, '')
  if (!clean) return null
  for (const folder of folders) {
    const parts: string[] = []
    for (const part of (folder + clean).split('/')) {
      if (part === '..') parts.pop()
      else if (part && part !== '.') parts.push(part)
    }
    const path = parts.join('/')
    for (const extension of EXTENSIONS) {
      if (paths.includes(path + extension)) return path + extension
    }
  }
  // the folders may be set somewhere that was not read
  const last = clean.replace(/^(?:\.\.\/)+/, '')
  const like = paths.filter(path =>
    EXTENSIONS.some(
      extension =>
        path === last + extension || path.endsWith(`/${last}${extension}`)
    )
  )
  return like.length === 1 ? like[0] : null
}

/** Splits options at the commas outside of braces */
function splitOptions(options: string) {
  const parts = ['']
  let depth = 0
  for (const ch of options) {
    if (ch === '{') depth++
    if (ch === '}') depth--
    if (ch === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += ch
  }
  return parts
}

export type Change = {
  /** Whether the command showed the picture that was changed */
  isSame?: boolean
  /** Cropped, so that a part that LaTeX cuts out would be another one */
  isCropped: boolean
  /** Turned here, or upright now as the camera meant it */
  isTurned: boolean
}

/** The options that would be wrong for the new picture */
function isOutdated(
  option: string,
  { isCropped, isTurned, isSame = true }: Change
) {
  const key = option.split('=')[0].trim()
  // they were for another picture
  if (!isSame)
    return !/^(?:width|height|totalheight|scale|keepaspectratio|alt|draft)$/.test(
      key
    )
  if (key === 'angle' || key === 'origin') return isTurned
  return /^(?:trim|viewport|clip|bb|bb[lu][lrxy]|natwidth|natheight|page|pagebox)$/.test(
    key
  )
    ? isCropped || isTurned
    : false
}

/**
 * The command with the new picture, and the options that were taken out. The
 * new picture is beside the old one: a name without a folder keeps the folder
 * that is written there.
 */
export function renamedInclude(
  target: IncludeTarget,
  fileName: string,
  change: Change
): { text: string; dropped: string[] } {
  const open = target.text.lastIndexOf('{')
  const written = target.text.slice(open + 1, -1)
  const trimmed = written.trim()
  const isQuoted =
    trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')
  const inner = isQuoted ? trimmed.slice(1, -1) : trimmed
  const folder = inner.slice(0, inner.lastIndexOf('/') + 1)
  const dropped: string[] = []
  const start = target.text
    .slice(0, open)
    .replace(/\[((?:[^[\]{}]|\{[^{}]*\})*)\]/, (all, options: string) => {
      const kept = splitOptions(options).filter(option => {
        if (!isOutdated(option, change)) return true
        dropped.push(option.trim())
        return false
      })
      if (dropped.length === 0) return all
      const text = kept.join(',').trim()
      return text ? `[${text}]` : ''
    })
  const path = change.isSame === false ? fileName : folder + fileName
  return { text: `${start}{${isQuoted ? `"${path}"` : path}}`, dropped }
}
