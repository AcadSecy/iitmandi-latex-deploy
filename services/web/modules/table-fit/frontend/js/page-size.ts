import {
  maskComments,
  readPageSetup,
  splitList,
} from '../../../page-setup/frontend/js/preamble'

/** The page that a document is printed on. Lengths are in points. */
export type PageSize = {
  documentClass: string
  beamer: boolean
  twoColumns: boolean
  paperWidth: number
  paperHeight: number
  /** The left margin */
  left: number
  textWidth: number
  textHeight: number
  /** The width of a line: of one column when there are two */
  columnWidth: number
  /** The size of the normal type */
  fontSize: number
  lineHeight: number
  /** How wide the letters are, next to Computer Modern */
  letters: number
}

const UNITS: Record<string, number> = {
  pt: 1,
  bp: 1.00375,
  mm: 2.84528,
  cm: 28.4528,
  in: 72.27,
  pc: 12,
  em: 10,
  ex: 4.3,
}

/** A length such as 2.5cm or 0.5\linewidth in points, or null */
export function toPoints(length: string, line = 345, em = 10): number | null {
  const match =
    /^\s*(-?\d*\.?\d*)\s*(?:(pt|bp|mm|cm|in|pc|em|ex)|\\(linewidth|textwidth|columnwidth|hsize))\s*$/.exec(
      length
    )
  if (!match) return null
  const factor = match[1] === '' ? 1 : match[1] === '-' ? -1 : Number(match[1])
  if (!Number.isFinite(factor)) return null
  if (match[3]) return factor * line
  const scale = match[2] === 'em' || match[2] === 'ex' ? em / 10 : 1
  return factor * UNITS[match[2]] * scale
}

const PAPERS: Record<string, [number, number]> = {
  a4paper: [597.5, 845],
  a5paper: [421.1, 597.5],
  b5paper: [500.8, 711.3],
  letterpaper: [614.3, 795],
  legalpaper: [614.3, 1011.8],
  executivepaper: [524, 758.8],
}

const BEAMER: Record<string, [number, number, number, number]> = {
  // paper, and the text on it with room for a title
  '43': [364.2, 273.1, 307.3, 230],
  '169': [455.2, 256.1, 398.3, 213],
  '1610': [455.2, 284.5, 398.3, 240],
  '149': [398.3, 256.1, 341.4, 213],
  '32': [384.1, 256.1, 327.2, 213],
}

const LINE_HEIGHTS: Record<number, number> = { 10: 12, 11: 13.6, 12: 14.5 }
const LINE_WIDTHS: Record<number, number> = { 10: 345, 11: 360, 12: 390 }

// Classes of publishers: text width, width of a column, text height
const OWN_SIZES: Record<string, [number, number, number]> = {
  IEEEtran: [516, 252, 672],
  llncs: [347.1, 347.1, 549],
  'revtex4-2': [510, 246, 672],
  'revtex4-1': [510, 246, 672],
  acmart: [506.3, 241.1, 626],
}

function geometryOptions(masked: string) {
  const lists = [
    ...masked.matchAll(
      /\\usepackage\s*\[([^\]]*)\]\s*\{[^{}]*\bgeometry\b[^{}]*\}/g
    ),
    ...masked.matchAll(/\\geometry\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g),
  ].map(match => match[1])
  return new Map(
    lists.flatMap(splitList).map(option => {
      const [key, ...value] = option.split('=')
      return [key.trim(), value.join('=').trim()] as [string, string]
    })
  )
}

/** The page of a main file. Without one, of an article on A4 paper. */
export function readPageSize(text: string | null): PageSize {
  const info = text === null ? null : readPageSetup(text)
  const masked = info
    ? maskComments(text!.slice(0, text!.search(/\\begin\s*\{document\}/)))
    : ''
  const documentClass = info?.documentClass ?? 'article'
  const options = splitList(
    /\\documentclass\s*\[([^\]]*)\]/.exec(masked)?.[1] ?? ''
  ).map(option => option.replace(/\s/g, ''))
  const thesis = documentClass === 'iitmandi-thesis'
  const beamer = documentClass === 'beamer'

  const size = Number(
    /^(\d+)/.exec(info?.setup.fontSize ?? '')?.[1] ??
      (thesis ? 12 : beamer || documentClass.startsWith('scr') ? 11 : 10)
  )
  const near = size <= 10 ? 10 : size === 11 ? 11 : 12
  const common = {
    documentClass,
    beamer,
    fontSize: size === 11 ? 10.95 : size,
    lineHeight: LINE_HEIGHTS[size] ?? size * 1.2,
    letters: beamer
      ? 0.95
      : info?.setup.font === 'times'
        ? 0.9
        : info?.setup.font === 'helvetica'
          ? 1.02
          : 1,
  }
  if (beamer) {
    const aspect = options
      .find(option => option.startsWith('aspectratio='))
      ?.slice('aspectratio='.length)
    const [paperWidth, paperHeight, textWidth, textHeight] =
      BEAMER[aspect ?? '43'] ?? BEAMER['43']
    return {
      ...common,
      twoColumns: false,
      paperWidth,
      paperHeight,
      left: (paperWidth - textWidth) / 2,
      textWidth,
      textHeight,
      columnWidth: textWidth,
    }
  }

  const twoColumns =
    options.includes('twocolumn') ||
    /\\twocolumn\b/.test(masked) ||
    (documentClass === 'IEEEtran' && !options.includes('onecolumn')) ||
    (documentClass === 'acmart' &&
      /^(?:sigconf|sigplan|siggraph|acmtog)$/m.test(options.join('\n'))) ||
    (documentClass === 'elsarticle' && options.includes('5p'))
  const geometry = geometryOptions(masked)
  const usesGeometry =
    geometry.size > 0 ||
    /\\usepackage\s*\{[^{}]*\bgeometry\b[^{}]*\}/.test(masked)
  const paper =
    PAPERS[info?.setup.paper ?? ''] ??
    // the classes of LaTeX itself start with the American size
    (info && /^(?:article|report|book|IEEEtran)$/.test(documentClass)
      ? PAPERS.letterpaper
      : PAPERS.a4paper)
  const landscape =
    options.includes('landscape') || geometry.has('landscape') ? 1 : 0
  const paperWidth = paper[landscape]
  const paperHeight = paper[1 - landscape]

  let textWidth = Math.min(
    twoColumns ? paperWidth - 144.5 : LINE_WIDTHS[near],
    paperWidth - 144.5
  )
  let textHeight = paperHeight - 247
  const own = OWN_SIZES[documentClass]
  if (own && !usesGeometry) {
    const [width, , height] = own
    textWidth = width
    textHeight = height
  } else if (documentClass === 'elsarticle' && options.includes('5p')) {
    textWidth = 522
    textHeight = 682
  } else if (documentClass.startsWith('scr')) {
    textWidth = paperWidth * (near === 12 ? 0.75 : 0.7)
    textHeight = paperHeight * (near === 12 ? 0.75 : 0.705)
  }
  let left = (paperWidth - textWidth) / 2
  const fullpage = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{fullpage\}/.test(masked)
  if (usesGeometry || thesis || fullpage) {
    const length = (...names: string[]) => {
      for (const name of names) {
        const value = geometry.get(name)
        const points = value ? toPoints(value.split(',')[0], textWidth) : null
        if (points !== null) return points
      }
      return null
    }
    const all = length('margin') ?? (fullpage ? 72.27 : null)
    const sides = length('hmargin') ?? all
    const ends = length('vmargin') ?? all
    const first =
      length('left', 'lmargin', 'inner') ?? sides ?? (thesis ? 85.4 : null)
    const last =
      length('right', 'rmargin', 'outer') ?? sides ?? (thesis ? 71.1 : null)
    const top = length('top', 'tmargin') ?? ends ?? (thesis ? 71.1 : null)
    const bottom = length('bottom', 'bmargin') ?? ends ?? (thesis ? 71.1 : null)
    textWidth =
      length('textwidth', 'width', 'totalwidth') ??
      (first !== null && last !== null
        ? paperWidth - first - last
        : first !== null || last !== null
          ? paperWidth - 2 * (first ?? last!)
          : paperWidth * 0.7)
    left = first ?? (paperWidth - textWidth) / 2
    textHeight =
      length('textheight', 'height', 'totalheight') ??
      (top !== null && bottom !== null
        ? paperHeight - top - bottom
        : paperHeight * 0.7)
  }
  if (!(textWidth > 50)) textWidth = 345
  if (!(textHeight > 50)) textHeight = 550
  const gap = toPoints(geometry.get('columnsep') ?? '') ?? 10
  return {
    ...common,
    twoColumns,
    paperWidth,
    paperHeight,
    left,
    textWidth,
    textHeight,
    columnWidth: !twoColumns
      ? textWidth
      : own && !usesGeometry
        ? own[1]
        : (textWidth - gap) / 2,
  }
}
