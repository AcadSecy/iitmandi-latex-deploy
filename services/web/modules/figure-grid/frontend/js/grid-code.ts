import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { hasPackage } from '../../../page-setup/frontend/js/preamble'
import { groupAt } from '../../../table-fit/frontend/js/latex-tokens'
import type { PageSize } from '../../../table-fit/frontend/js/page-size'

export const MOST_PICTURES = 6

/** How many pictures are in each row */
export type GridLayout = number[]

/** The layouts for a number of pictures, the usual one first */
export const LAYOUTS: Record<number, GridLayout[]> = {
  2: [[2], [1, 1]],
  3: [[3], [1, 2], [2, 1], [1, 1, 1]],
  4: [[2, 2], [4], [1, 3], [3, 1]],
  5: [
    [3, 2],
    [2, 3],
    [1, 2, 2],
    [1, 4],
  ],
  6: [
    [3, 3],
    [2, 2, 2],
    [1, 3, 2],
    [1, 2, 3],
  ],
}

export type Sizing = 'height' | 'width'

export type GridPicture = {
  /** As LaTeX finds it */
  path: string
  /** Width divided by height */
  ratio: number
  caption: string
}

export type Grid = {
  pictures: GridPicture[]
  layout: GridLayout
  sizing: Sizing
  /** How much of its place a picture takes, in percent; null for what fits */
  size: number | null
  caption: string
  /** Over both columns of the page */
  across: boolean
}

/** The package that the document uses for parts of a figure */
export type Flavour = 'subcaption' | 'subfig' | 'subfigure'

const GAP = 0.03
export const MIN_SIZE = 10

export type Row = {
  /** The widths of the pictures, in parts of the line */
  widths: number[]
  /** Whether the row is as wide as the line */
  full: boolean
  start: number
}

const down = (value: number) => Math.floor(value * 1000 + 1e-6) / 1000

/** The widths that fit next to each other, with a gap between them */
export function gridRows({ pictures, layout, sizing }: Grid): Row[] {
  const most = Math.max(...layout)
  let start = 0
  return layout.map(count => {
    const row = pictures.slice(start, start + count)
    // a picture alone in its row is as wide as the line; a shorter row of
    // equal pictures keeps the width of the others
    const places = count === 1 || sizing === 'height' ? count : most
    const room = 1 - GAP * (places - 1)
    const sum = row.reduce((total, { ratio }) => total + ratio, 0)
    const widths = row.map(({ ratio }) =>
      down(sizing === 'height' ? (room * ratio) / sum : room / places)
    )
    const result = { widths, full: places === count, start }
    start += count
    return result
  })
}

const LINE = 1.25

/** The height of the figure in points when pictures take their whole place */
function heights(grid: Grid, page: PageSize) {
  const line = lineOf(grid, page)
  const type = page.fontSize * LINE
  const linesFor = (caption: string, width: number) =>
    Math.max(1, Math.ceil((caption.length * page.fontSize * 0.48) / width))
  let pictures = 0
  let captions = type * (1 + linesFor(grid.caption, line)) + 6
  for (const { widths, start } of gridRows(grid)) {
    const row = grid.pictures.slice(start, start + widths.length)
    pictures += Math.max(
      ...row.map(({ ratio }, i) => (widths[i] * line) / ratio)
    )
    captions +=
      type *
        Math.max(
          ...row.map(({ caption }, i) => linesFor(caption, widths[i] * line))
        ) +
      14
  }
  return { pictures, captions }
}

export const lineOf = ({ across }: Pick<Grid, 'across'>, page: PageSize) =>
  across ? page.textWidth : page.columnWidth

/** The largest size in percent that keeps the figure on a page */
export function sizeThatFits(grid: Grid, page: PageSize) {
  const { pictures, captions } = heights(grid, page)
  const room = page.textHeight * (page.beamer ? 0.9 : 0.85) - captions
  const size = Math.floor((room / pictures) * 20) * 5
  return Math.min(100, Math.max(MIN_SIZE, size))
}

export const sizeOf = (grid: Grid, page: PageSize) =>
  grid.size ?? sizeThatFits(grid, page)

/** Math that stops LaTeX: a brace without its partner, or a lone & or # */
export function captionProblem(caption: string) {
  const parts = caption.split('$')
  if (parts.length % 2 === 0) return false
  return parts.some((part, i) => i % 2 === 1 && !isSafeMath(part))
}

function isSafeMath(math: string) {
  if (math.trim() === '' || /(?:^|[^\\])(?:\\\\)*\\$/.test(math)) return false
  let depth = 0
  for (const token of math.match(/\\[^]|[^]/g) ?? []) {
    if (token === '{') depth++
    if (token === '}' && --depth < 0) return false
    if (/^[%#&]$/.test(token)) return false
  }
  return depth === 0
}

/** A caption as LaTeX: text is escaped and math between dollar signs is kept */
export function captionCode(caption: string) {
  const text = caption.trim().replace(/\s+/g, ' ')
  const parts = text.split('$')
  if (parts.length % 2 === 0) return escapeLatex(text)
  return parts
    .map((part, i) =>
      i % 2 === 0
        ? escapeLatex(part)
        : isSafeMath(part)
          ? `$${part}$`
          : escapeLatex(`$${part}$`)
    )
    .join('')
}

/** A caption for the preview, with formulas as plain text */
export const plainCaption = (caption: string) =>
  captionProblem(caption)
    ? caption
    : caption
        .split('$')
        .map((part, i, { length }) =>
          i % 2 === 1 && length % 2 === 1
            ? part.replace(/\\([a-zA-Z]+)/g, '$1').replace(/[\\{}]/g, '')
            : part + (length % 2 === 0 && i < length - 1 ? '$' : '')
        )
        .join('')

const slug = (text: string) =>
  text
    .replace(/\$[^$]*\$/g, ' ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^(.{1,28})(?:-.*)?$/, '$1')
    .slice(0, 28)
    .replace(/^-+|-+$/g, '')

const baseName = (path: string) =>
  path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '')

/** Labels for the figure and its parts that are not in `used` */
export function gridLabels(
  { pictures, caption }: Pick<Grid, 'pictures' | 'caption'>,
  used: Set<string>
) {
  const taken = new Set(used)
  const free = (name: string) => {
    for (let number = 1; ; number++) {
      const label = `fig:${name}${number > 1 ? `-${number}` : ''}`
      if (!taken.has(label)) {
        taken.add(label)
        return label
      }
    }
  }
  const whole = free(slug(caption) || 'pictures')
  return {
    whole,
    parts: pictures.map(({ path, caption }, i) =>
      free(slug(baseName(path)) || slug(caption) || `part-${'abcdef'[i]}`)
    ),
  }
}

/** The labels that some LaTeX defines */
export function labelsIn(text: string) {
  return [...text.matchAll(/\\label\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g)].map(
    match => match[1].trim()
  )
}

/** The package for the parts of a figure that fits this main file */
export function flavourOf(main: string | null): Flavour {
  if (main === null || hasPackage(main, ['subcaption'])) return 'subcaption'
  if (hasPackage(main, ['subfig'])) return 'subfig'
  if (hasPackage(main, ['subfigure'])) return 'subfigure'
  return 'subcaption'
}

export const gridNeeds = (flavour: Flavour): PreambleNeeds => ({
  packages: [{ name: 'graphicx' }, { name: flavour }],
})

/** A part of the line, such as 0.485\linewidth */
const part = (value: number) =>
  `${value >= 1 ? '' : Number(value.toFixed(3))}\\linewidth`

/** The figure as LaTeX */
export function gridCode(
  grid: Grid,
  page: PageSize,
  flavour: Flavour,
  used: Set<string>
) {
  const size = sizeOf(grid, page) / 100
  const labels = gridLabels(grid, used)
  const name = grid.across ? 'figure*' : 'figure'
  const option = page.beamer ? '' : grid.across ? '[tp]' : '[htbp]'
  const lines = [`\\begin{${name}}${option}`, '  \\centering']

  const block = (index: number, width: number): string[] => {
    const { path, caption } = grid.pictures[index]
    const text = captionCode(caption)
    const label = `\\label{${labels.parts[index]}}`
    if (flavour === 'subcaption') {
      return [
        `\\begin{subfigure}[t]{${part(width)}}`,
        '  \\centering',
        `  \\includegraphics[width=${part(size)}]{${path}}`,
        `  \\caption{${text}}`,
        `  ${label}`,
        '\\end{subfigure}',
      ]
    }
    const picture = `\\includegraphics[width=${part(down(width * size))}]{${path}}`
    const title = /[[\]]/.test(text) ? `{${text}}` : text
    return flavour === 'subfig'
      ? [`\\subfloat[${title}${label}]{%`, `  ${picture}}`]
      : [`\\subfigure[${title}]{${label}%`, `  ${picture}}`]
  }

  gridRows(grid).forEach(({ widths, full, start }, row) => {
    if (row > 0) lines.push('', '  \\medskip')
    widths.forEach((width, i) => {
      const code = block(start + i, width)
      const last = i === widths.length - 1
      if (!last) code[code.length - 1] += '%'
      lines.push(...code.map(line => `  ${line}`))
      if (!last)
        lines.push(full ? '  \\hfill' : `  \\hspace{${GAP}\\linewidth}%`)
    })
  })
  const more = grid.pictures.length > 1 && flavour !== 'subcaption'
  if (more) lines.push('')
  lines.push(
    `  \\caption{${captionCode(grid.caption)}}`,
    `  \\label{${labels.whole}}`,
    `\\end{${name}}`
  )
  return lines.join('\n')
}

/** Whether a slide is open at the end of some LaTeX of a beamer document */
export function isInSlide(before: string) {
  const clean = before.replace(
    /\\verb\*?([^\sa-zA-Z*])[^\n]*?\1|\\lstinline\*?(?:\s*\[[^\]]*\])?\s*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|([^\sa-zA-Z*{[])[^\n]*?\2)|\\begin\s*\{(verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|alltt|filecontents|comment)(\*?)\}[^]*?\\end\s*\{\3\4\}|\\[%\\]|%[^\n]*/g,
    match => (match === '\\%' ? match : '')
  )
  const count = (pattern: RegExp) => clean.match(pattern)?.length ?? 0
  if (count(/\\begin\s*\{frame\*?\}/g) > count(/\\end\s*\{frame\*?\}/g)) {
    return true
  }
  const short = /\\frame\s*(?:\[[^\]]*\]\s*)?(?=\{)(?![^]*\\frame\s*[[{])/.exec(
    clean
  )
  return short !== null && !groupAt(clean, short.index + short[0].length)
}
