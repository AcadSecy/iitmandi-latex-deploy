import { Card, Notes } from '../../../revision-cards/frontend/js/cards'
import {
  collectFormulas,
  displayForm,
  printableTitle,
  sheetSetup,
} from '../../../revision-cards/frontend/js/formulas'
import {
  Block,
  Inline,
  parseLatexLine,
  parseLatexText,
} from '../../../revision-cards/frontend/js/latex-text'
import type { Macro } from '../../../revision-cards/frontend/js/macros'
import { escapeLatex } from '../../../slides-maker/frontend/js/latex-clean'
import { readHindiSetup } from '../../../hindi-typing/frontend/js/hindi-setup'
import { withHindi } from './lecture'

// Chooses formulas, definitions and theorems of the notes and writes them as
// one page with narrow columns. The text of a statement is read and written
// anew, so that nothing but plain text and formulas is on the sheet.

/** A piece of an item: words on the line, or a formula on a line of its own */
export type Piece = { type: 'text' | 'formula'; tex: string }

export type CribItem = {
  id: string
  /** A kind of card, or 'formula' */
  kind: string
  /** LaTeX; empty for a formula and a statement without a name */
  title: string
  pieces: Piece[]
  document: number
  /** Whether it is a good one to begin with */
  suggested: boolean
}

export type CribTopic = {
  key: string
  /** LaTeX; empty for what stands before the first heading */
  heading: string
  path: string
  items: CribItem[]
}

export type CribOptions = {
  columns: 3 | 4
  fontSize: CribSize
  landscape: boolean
  headings: boolean
  /** Printed in the first line; text, not LaTeX */
  title: string
}

export const CRIB_SIZES = [6, 7, 8, 9] as const
export type CribSize = (typeof CRIB_SIZES)[number]

/** In millimetres, for the file and the picture of it in the dialog */
export const PAGE = { long: 297, short: 210, margin: 8, gap: 4 }
/** The distance of two lines, in parts of the size of the letters */
export const LINE = 1.15

const NOT_ON_A_SHEET = new Set([
  'example',
  'remark',
  'equation',
  'block',
  'Exercise',
  'Problem',
  'Question',
])

/** A displayed formula shorter than this goes on with the words */
const SHORT = 22

const squeeze = (tex: string) => tex.replace(/\s+/g, '')

type Context = {
  macros: Macro[]
  labels: Map<string, string>
  hindi: ReturnType<typeof readHindiSetup>
}

function words(nodes: Inline[], context: Context): string {
  return nodes
    .map((node): string => {
      switch (node.type) {
        case 'text':
          return withHindi(
            escapeLatex(node.text).replace(/\u00a0/g, '~'),
            context.hindi
          )
        case 'math':
          return `$${node.tex.replace(/\s+/g, ' ')}$`
        case 'break':
          return ' '
        case 'reference': {
          const title = context.labels.get(node.label)
          return title
            ? words(parseLatexLine(title, context.macros), {
                ...context,
                labels: new Map(),
              })
            : escapeLatex(node.words)
        }
        case 'style': {
          const inner = words(node.children, context)
          return node.style === 'strong'
            ? `\\textbf{${inner}}`
            : node.style === 'em'
              ? `\\emph{${inner}}`
              : node.style === 'code'
                ? `\\texttt{${inner}}`
                : inner
        }
        default:
          return ''
      }
    })
    .join('')
}

const counter = (index: number, kind: string) =>
  kind === 'numbers' ? `(${index + 1}) ` : '\\textbullet\\ '

function pieces(blocks: Block[], context: Context): Piece[] {
  const found: Piece[] = []
  const say = (tex: string) => {
    const last = found.at(-1)
    const text = tex.replace(/\s+/g, ' ')
    if (!text.trim()) return
    if (last?.type === 'text') last.tex = `${last.tex.trimEnd()} ${text}`
    else found.push({ type: 'text', tex: text.trimStart() })
  }
  for (const block of blocks) {
    switch (block.type) {
      case 'paragraph':
        say(words(block.children, context))
        break
      case 'math': {
        const tex = displayForm(block.tex, context.macros)
        if (squeeze(tex).length <= SHORT && !/\\begin/.test(tex)) {
          say(`$${tex}$`)
        } else {
          found.push({ type: 'formula', tex })
        }
        break
      }
      case 'list':
        block.items.forEach((item, index) => {
          const term = item.term && words(item.term, context)
          say(term ? `\\textbf{${term}} ` : counter(index, block.kind))
          for (const piece of pieces(item.blocks, context)) {
            if (piece.type === 'text') say(piece.tex)
            else found.push(piece)
          }
        })
        break
      case 'quote':
        for (const piece of pieces(block.blocks, context)) {
          if (piece.type === 'text') say(piece.tex)
          else found.push(piece)
        }
        break
      default:
      // tables, code and pictures have no place in a narrow column
    }
  }
  return found
}

/** Where each line of the notes stands in the text that TeX reads */
function linePositions(notes: Notes) {
  const positions = new Map<string, number>()
  notes.documents.forEach(({ source, bodyStart, bodyEnd }, index) => {
    for (let at = bodyStart; at < bodyEnd; ) {
      const { path, line } = source.locate(at)
      const key = `${index}|${path}|${line}`
      if (!positions.has(key)) positions.set(key, at)
      const newline = source.code.indexOf('\n', at)
      if (newline === -1) break
      at = newline + 1
    }
  })
  return positions
}

/** Everything that can go on the sheet, by the headings of the notes */
export function collectCrib(notes: Notes): CribTopic[] {
  const positions = linePositions(notes)
  const found: { at: number; heading: string; path: string; item: CribItem }[] =
    []
  const contexts = notes.documents.map(
    ({ preamble }, index): Context => ({
      macros: notes.macros[index],
      labels: notes.labels,
      hindi: readHindiSetup(preamble),
    })
  )
  const add = (
    from: Pick<Card, 'heading' | 'document' | 'path' | 'line'>,
    item: Omit<CribItem, 'document'>
  ) => {
    const { heading, document, path, line } = from
    const at = positions.get(`${document}|${path}|${line}`) ?? Infinity
    found.push({ at, heading, path, item: { ...item, document } })
  }

  const statements = new Map<number, string>()
  for (const card of notes.cards) {
    if (NOT_ON_A_SHEET.has(card.kind)) continue
    const context = contexts[card.document]
    const parts = pieces(
      parseLatexText(card.statement, context.macros),
      context
    )
    if (parts.length === 0) continue
    add(card, {
      id: card.id,
      kind: card.kind,
      title: words(parseLatexLine(card.title, context.macros), context).trim(),
      pieces: parts,
      suggested: card.document === 0,
    })
    statements.set(
      card.document,
      `${statements.get(card.document) ?? ''}|${squeeze(card.statement)}`
    )
  }
  for (const formula of collectFormulas(notes)) {
    // one in a chosen theorem would be there twice
    const inside = statements
      .get(formula.document)
      ?.includes(
        squeeze(formula.tex.replace(/\\(?:begin|end)\{aligned\}/g, ''))
      )
    add(formula, {
      id: `formula|${formula.id}`,
      kind: 'formula',
      title: '',
      pieces: [{ type: 'formula', tex: formula.tex }],
      suggested: formula.document === 0 && !inside,
    })
  }

  const topics: CribTopic[] = []
  let last = ''
  for (const { heading, path, item } of found.sort(
    (a, b) => a.item.document - b.item.document || a.at - b.at || 0
  )) {
    const key = `${item.document}|${heading}`
    if (key !== last) {
      const context = contexts[item.document]
      topics.push({
        key: `${key}|${topics.length}`,
        heading: words(parseLatexLine(heading, context.macros), context).trim(),
        path,
        items: [],
      })
      last = key
    }
    topics.at(-1)!.items.push(item)
  }
  return topics
}

/** The name in front of a statement */
export const itemName = (
  { title, kind }: CribItem,
  kindName: (kind: string) => string
) => title || (kind === 'formula' ? '' : escapeLatex(kindName(kind)))

export const isCribSheet = (text: string) =>
  text.includes('\\newcommand{\\cribformula}')

/** The sheet as a LaTeX file, with the items of `chosen` */
export function cribFile(
  notes: Notes,
  topics: CribTopic[],
  chosen: ReadonlySet<string>,
  options: CribOptions,
  texts: { made: string; rules: string; kindName: (kind: string) => string }
) {
  const left = topics
    .map(topic => ({
      ...topic,
      items: topic.items.filter(({ id }) => chosen.has(id)),
    }))
    .filter(({ items }) => items.length > 0)
  const items = left.flatMap(({ items }) => items)
  const used = [...new Set(items.map(({ document }) => document))].sort(
    (a, b) => a - b
  )
  const setup = sheetSetup(notes, used, index =>
    left
      .filter(({ items }) => items[0].document === index)
      .flatMap(({ heading, items }) => [
        heading,
        ...items.flatMap(({ title, pieces }) => [
          title,
          ...pieces.map(({ tex }) => tex),
        ]),
      ])
      .join('\n')
  )
  const { fontSize, columns, landscape, headings } = options
  const title = printableTitle(options.title)
  const hasColours = setup.packages.some(line => /\{xcolor\}/.test(line))

  const lines = [
    `% ${texts.made}`,
    `% ${texts.rules}`,
    `\\documentclass[10pt,a4paper${landscape ? ',landscape' : ''}]{article}`,
    `\\usepackage[margin=${PAGE.margin}mm]{geometry}`,
    ...setup.packages,
    ...(hasColours ? [] : ['\\usepackage{xcolor}']),
    '\\usepackage{multicol}',
    '\\usepackage{adjustbox} % makes wide formulas fit',
    ...setup.definitions,
    '',
    ...(headings
      ? [
          '\\newcommand{\\cribtopic}[1]{\\par\\vspace{2pt}%',
          '  {\\setlength{\\fboxsep}{1.5pt}\\colorbox{black!14}{%',
          '    \\parbox{\\dimexpr\\linewidth-3pt}{\\raggedright\\textbf{#1}}}}%',
          '  \\par\\nobreak\\vspace{1pt}}',
        ]
      : []),
    '\\newcommand{\\cribformula}[1]{\\par',
    '  \\adjustbox{max width=\\linewidth}{$\\displaystyle #1$}\\par}',
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\parskip}{1pt}',
    '\\setlength{\\lineskip}{1pt}',
    `\\setlength{\\columnsep}{${PAGE.gap}mm}`,
    '\\setlength{\\columnseprule}{.2pt}',
    '\\pagestyle{empty}',
    '',
    '\\begin{document}',
    `\\fontsize{${fontSize}}{${Number((fontSize * LINE).toFixed(2))}}\\selectfont`,
    '\\sloppy',
    `\\begin{multicols*}{${columns}}`,
    ...(title
      ? [
          `{${setup.hasScript ? '\\fontfamily{lmr}\\selectfont' : ''}\\textbf{${title}}\\par}`,
        ]
      : []),
  ]
  let document = used[0]
  for (const topic of left) {
    const from = topic.items[0].document
    if (from !== document) {
      document = from
      lines.push(...setup.definitionsOf(document))
    }
    if (headings && topic.heading) {
      lines.push('', `\\cribtopic{${topic.heading}}`)
    }
    for (const item of topic.items) {
      const name = itemName(item, texts.kindName)
      if (name) lines.push('', `\\textbf{${name}.}`)
      for (const { type, tex } of item.pieces) {
        lines.push(
          ...(type === 'text'
            ? wrapped(tex.trim())
            : [`\\cribformula{${inLines(tex)}}`])
        )
      }
    }
  }
  lines.push('\\end{multicols*}', '\\end{document}', '')
  return lines.join('\n')
}

const inLines = (tex: string) =>
  tex.includes('\n') ? `\n${tex.replace(/^/gm, '  ')}\n` : tex

/** Breaks a long line at its spaces */
function wrapped(text: string, width = 92) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && line.length + word.length >= width) {
      lines.push(line)
      line = word
    } else {
      line += (line ? ' ' : '') + word
    }
  }
  return [...lines, line]
}
