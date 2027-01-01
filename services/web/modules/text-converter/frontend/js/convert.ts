import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import {
  maskComments,
  documentBodyStart,
} from '../../../page-setup/frontend/js/preamble'
import { readHindiSetup } from '../../../hindi-typing/frontend/js/hindi-setup'
import { parseHtml } from './html'
import { parseMarkdown } from './markdown'
import type { Block } from './model'
import { Note, Notes } from './notes'
import { parsePdfText } from './pdf-text'
import { Level, LatexOptions, Target, toLatex } from './to-latex'

export type Kind = 'markdown' | 'pdf' | 'rich' | 'plain'
export type Pasted = { text: string; html: string | null }

/** More than this is a book, and the page would get slow */
export const MAX_LENGTH = 400_000

/** Pictures inside a page are long, and only their place matters here */
const withoutPictures = (html: string) =>
  html.replace(/(data:[a-z]+\/[\w+.-]+;base64,)[\w+/=%]+/gi, '$1')

/** Whether the end of what was pasted is left out */
export const isTooLong = ({ text, html }: Pasted) =>
  text.length > MAX_LENGTH ||
  (html !== null &&
    html.length > MAX_LENGTH * 8 &&
    withoutPictures(html).length > MAX_LENGTH * 8)

/** How much speaks for Markdown in a text */
function markdownScore(text: string) {
  const count = (pattern: RegExp) =>
    Math.min(6, text.match(pattern)?.length ?? 0)
  return (
    count(/^ {0,3}#{1,6}\s+\S/gm) * 3 +
    count(/^ {0,3}(?:```|~~~)/gm) * 3 +
    count(/^\s*\|?\s*:?-{2,}:?\s*\|/gm) * 4 +
    count(/\*\*[^*\n]+\*\*|__[^_\n]+__/g) * 2 +
    count(/(?<!\*)\*[^*\s][^*\n]*\*(?!\*)/g) +
    count(/`[^`\n]+`/g) * 2 +
    count(/!?\[[^\]\n]+\]\([^)\s]+\)/g) * 3 +
    count(/^\s*[-*+]\s+\S/gm) +
    count(/^\s*\d+[.)]\s+\S/gm) +
    count(/^ {0,3}>\s/gm) +
    count(/\$\$|\\\(|\\\[|^\s*\[\s*$|\$[^$\s][^$\n]*[\\^_=][^$\n]*\$/gm) * 3 +
    count(/^\s*\\begin\{/gm) * 3 +
    count(/\[\^[^\]]+\]/g) * 3
  )
}

/** How much speaks for lines that a PDF broke */
function pdfScore(text: string) {
  const lines = text.split('\n').map(line => line.trim())
  const full = lines.filter(Boolean)
  if (full.length < 3) return /[ﬀ-ﬆ]/.test(text) ? 4 : 0
  let broken = 0
  let hyphens = 0
  for (let i = 0; i + 1 < lines.length; i++) {
    const line = lines[i]
    const next = lines[i + 1]
    if (!line || !next) continue
    if (/\p{Ll}[-\u2010]$/u.test(line) && /^\p{Ll}/u.test(next)) hyphens++
    if (
      line.length > 30 &&
      !/[.!?:;।|]$/.test(line) &&
      /^[\p{L}\p{N}(“"]/u.test(next)
    )
      broken++
  }
  const share = broken / full.length
  return (
    hyphens * 3 +
    (share > 0.3 ? 4 : share > 0.15 ? 2 : 0) +
    Math.min(6, (text.match(/[ﬀ-ﬆ\f]/g)?.length ?? 0) * 2) +
    Math.min(4, (text.match(/^\s*(?:Page )?\d{1,4}\s*$/gm)?.length ?? 0) * 2)
  )
}

/** What a pasted text most likely is */
export function recognise({ text, html }: Pasted): Kind {
  const markdown = markdownScore(text)
  // a chat's copy button gives Markdown, and some add a page without format
  const isClearlyMarkdown =
    /^ {0,3}#{1,6}\s+\S|^ {0,3}```|^\s*\|?\s*:?-{2,}:?\s*\|/m.test(text) ||
    (text.match(/\*\*[^*\n]+\*\*/g)?.length ?? 0) > 1
  if (html !== null && !isClearlyMarkdown) return 'rich'
  const pdf = pdfScore(text)
  if (pdf >= 3 && pdf >= markdown) return 'pdf'
  if (markdown >= 1) return 'markdown'
  return 'plain'
}

/** Ordinary text: an empty line starts a paragraph */
function parsePlain(source: string): Block[] {
  return source
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => ({
      type: 'paragraph',
      children: part
        .split('\n')
        .flatMap((line, i) => [
          ...(i > 0 ? [{ type: 'break' as const }] : []),
          { type: 'text' as const, text: line.trim() },
        ]),
    }))
}

const CHAPTERS =
  /^(?:report|book|scrreprt|scrbook|memoir|amsbook|extreport|extbook|iitmandi-thesis|ctexbook|ctexrep)$/
const PAPERS = /^(?:IEEEtran|acmart|revtex4-[12]|sigconf)$/

/** What the document says about how the result has to be written */
export function readTarget(
  doc: string,
  compiler?: string,
  /** The preamble with the files it loads, when it is known */
  preamble?: string
): Target {
  const start = documentBodyStart(doc)
  const code = maskComments(
    preamble ?? (start === -1 ? '' : doc.slice(0, start))
  )
  const match = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/.exec(code)
  const documentClass = match?.[2].trim() ?? null
  const classOptions = (match?.[1] ?? '')
    .split(',')
    .map(option => option.trim())
  const macros = new Set<string>()
  for (const [, name] of code.matchAll(
    /\\(?:(?:re|provide)?newcommand|providecommand|renewcommand|DeclareMathOperator|DeclarePairedDelimiter\w*|def|let|NewDocumentCommand|newrobustcmd)\*?\s*\{?\\([a-zA-Z]+)/g
  )) {
    macros.add(name)
  }
  return {
    documentClass,
    hasChapters: documentClass
      ? CHAPTERS.test(documentClass)
      : /\\chapter\*?\s*[[{]/.test(maskComments(doc)),
    isBeamer:
      documentClass === 'beamer' ||
      (documentClass === null && /\\begin\{frame\}/.test(doc)),
    twoColumns:
      classOptions.includes('twocolumn') ||
      (documentClass !== null &&
        PAPERS.test(documentClass) &&
        !classOptions.includes('onecolumn')),
    hasAllLatin:
      compiler === 'xelatex' ||
      compiler === 'lualatex' ||
      /\\usepackage\s*\[[^\]]*T1[^\]]*\]\s*\{fontenc\}|\{(?:fontspec|polyglossia)\}/.test(
        code
      ),
    hindi: readHindiSetup(code),
    macros,
  }
}

/** The highest heading that fits: a chapter only for a text with chapters */
export function usualTop(target: Target, doc: string): Level {
  if (!target.hasChapters) return 'section'
  return /\\chapter\*?\s*[[{]/.test(maskComments(doc)) ? 'section' : 'chapter'
}

export type Result = {
  latex: string
  notes: Note[]
  packages: string[]
  needs: PreambleNeeds
  hasHeadings: boolean
  hasCode: boolean
}

export type ConvertOptions = LatexOptions & { keepPageLines: boolean }

const holds = (blocks: Block[], type: Block['type']): boolean =>
  blocks.some(
    block =>
      block.type === type ||
      (block.type === 'quote' && holds(block.blocks, type)) ||
      (block.type === 'list' &&
        block.items.some(item => holds(item.blocks, type)))
  )

/** Turns what was pasted into LaTeX for a document */
export function convert(
  pasted: Pasted,
  kind: Kind,
  target: Target,
  options: ConvertOptions
): Result {
  const notes = new Notes()
  const source = pasted.text.slice(0, MAX_LENGTH)
  let blocks: Block[]
  if (kind === 'rich' && pasted.html !== null) {
    blocks = parseHtml(
      withoutPictures(pasted.html).slice(0, MAX_LENGTH * 8),
      notes
    )
  } else if (kind === 'pdf') {
    const read = parsePdfText(source, options.keepPageLines)
    blocks = read.blocks
    for (const word of read.changes.joined) notes.add('joined', word)
    for (const line of read.changes.pageLines) notes.add('page-lines', line)
    if (read.changes.hasMath) notes.add('pdf-math')
    if (read.changes.hasNumbers) notes.add('numbers')
  } else if (kind === 'markdown') {
    const read = parseMarkdown(source)
    blocks = read.blocks
    for (let i = 0; i < read.cut; i++) notes.add('cut')
    for (const line of read.settings) notes.add('settings', line.trim())
  } else {
    blocks = parsePlain(source)
  }
  const { latex, packages } = toLatex(blocks, target, options, notes)
  return {
    latex,
    notes: notes.list(),
    packages,
    needs: { packages: orderPackages(packages) },
    hasHeadings: holds(blocks, 'heading'),
    hasCode: holds(blocks, 'code'),
  }
}

// hyperref wants to come after the others
const ORDER = ['amsmath', 'amssymb', 'mathtools', 'mathrsfs', 'bm']
const ALSO: Record<string, string[]> = {
  amsmath: ['mathtools'],
  amssymb: ['unicode-math', 'newtxmath', 'newpxmath'],
  xcolor: ['tikz', 'pgfplots'],
}
function orderPackages(packages: string[]) {
  const rank = (name: string) =>
    name === 'hyperref' ? 99 : ORDER.includes(name) ? ORDER.indexOf(name) : 50
  return [...packages]
    .sort((a, b) => rank(a) - rank(b))
    .map(name => ({
      name,
      ...(ALSO[name] ? { alternatives: ALSO[name] } : {}),
    }))
}
