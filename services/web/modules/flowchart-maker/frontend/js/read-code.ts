// Finds a flowchart in a document and reads it back. Only code as
// tikz-code.ts writes it is accepted: a chart that was changed by hand in a
// way that the dialog can't show must not lose that change.
import {
  documentBodyStart,
  maskComments,
  readPageSetup,
} from '../../../page-setup/frontend/js/preamble'
import {
  Arrow,
  Chart,
  Colour,
  COLOURS,
  Kind,
  KINDS,
  routeArrows,
  Shape,
  Side,
  TEXT_WIDTHS,
  Width,
  WIDTHS,
} from './chart'
import { readLabelCode } from './label'
import {
  Area,
  ARROW_TIP,
  BASE_OPTIONS,
  colourName,
  colourStyle,
  Figure,
  kindStyle,
} from './tikz-code'

const squeeze = (text: string) => text.replace(/\s+/g, '')

/** Splits at `separator` where it stands outside of every { } */
function splitOutside(text: string, separator: string): string[] | null {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (ch === '{') depth++
    else if (ch === '}') {
      if (--depth < 0) return null
    } else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  if (depth !== 0) return null
  return [...parts, text.slice(start)]
}

const KNOWN_OPTIONS = new Set(
  [
    ...BASE_OPTIONS,
    ARROW_TIP,
    ...KINDS.map(kindStyle),
    ...COLOURS.map(colourStyle),
  ].map(squeeze)
)

function readNodeOptions(options: string) {
  const [kind, ...rest] = options.split(',').map(option => option.trim())
  if (!KINDS.includes(kind as Kind)) return null
  const result = {
    kind: kind as Kind,
    colour: 'plain' as Colour,
    width: 'normal' as Width,
  }
  let coloured = kind === 'note'
  for (const option of rest) {
    const colour = COLOURS.find(colour => colourName(colour) === option)
    const width = /^text width\s*=\s*([\d.]+)cm$/.exec(option)
    const widthName =
      width &&
      WIDTHS.find(
        name => TEXT_WIDTHS[result.kind][name] === parseFloat(width[1])
      )
    if (colour && !coloured) {
      result.colour = colour
      coloured = true
    } else if (widthName) result.width = widthName
    else return null
  }
  return coloured ? result : null
}

const NAME = '([A-Za-z0-9][A-Za-z0-9-]*)'
const NODE = new RegExp(
  `^\\\\node\\s*\\[([^\\]]*)\\]\\s*\\(${NAME}\\)\\s*at\\s*` +
    `\\(\\s*(-?\\d*\\.?\\d+)\\s*,\\s*(-?\\d*\\.?\\d+)\\s*\\)\\s*\\{([^]*)\\}$`
)
const SIDE = '(?:\\.(north|south|east|west))?'
const DRAW = new RegExp(
  `^\\\\draw\\s*\\[([^\\]]*)\\]\\s*\\(${NAME}${SIDE}\\)\\s*` +
    `(--\\s*\\+\\+\\s*\\([-\\d.,\\s]*\\)\\s*)?(--|-\\||\\|-)\\s*` +
    `(?:node\\s*\\[(?:pos=0\\.[27]5\\s*,\\s*)?(?:above|left|right|above left|above right)\\]\\s*` +
    `\\{([^]*)\\}\\s*)?\\(${NAME}${SIDE}\\)$`
)
const PICTURE = '\\begin{tikzpicture}'
const PICTURE_END = '\\end{tikzpicture}'

/** The chart in a tikzpicture, or null when it says anything else */
export function readPicture(code: string): Chart | null {
  const inside = code.slice(PICTURE.length, -PICTURE_END.length)
  const opening = /^\s*\[/.exec(inside)
  if (!opening) return null
  const [options, ...body] = splitOutside(inside, ']') ?? []
  if (options === undefined || body.length === 0) return null
  const optionList = splitOutside(options.slice(opening[0].length), ',')
  if (
    !optionList?.every(option => {
      const squeezed = squeeze(option)
      return (
        squeezed === '' ||
        KNOWN_OPTIONS.has(squeezed) ||
        /^[xy]=[\d.]+cm$/.test(squeezed)
      )
    })
  ) {
    return null
  }

  const statements = splitOutside(body.join(']'), ';')
  if (!statements || statements.pop()?.trim() !== '') return null
  const shapes: Shape[] = []
  const arrows: Arrow[] = []
  for (const statement of statements) {
    const text = statement.trim()
    const node = NODE.exec(text)
    if (node) {
      const [, nodeOptions, id, x, y, labelText] = node
      const look = readNodeOptions(nodeOptions)
      const label = readLabelCode(labelText)
      if (!look || label === null || arrows.length > 0) return null
      if (shapes.some(shape => shape.id === id)) return null
      shapes.push({ id, ...look, x: Number(x), y: 0 - Number(y), label })
      continue
    }
    const draw = DRAW.exec(text)
    if (!draw) return null
    const [, look, from, fromSide, step, operator, labelText, to, toSide] = draw
    const arrowLook = squeeze(look)
    const label = readLabelCode(labelText ?? '')
    if (
      (arrowLook !== '->' && arrowLook !== '->,dashed') ||
      label === null ||
      from === to ||
      ![from, to].every(id => shapes.some(shape => shape.id === id))
    ) {
      return null
    }
    const direct = operator === '--'
    // a line of two parts names both sides, a direct one names none
    if (direct) {
      if (fromSide || toSide || step) return null
    } else {
      if (!fromSide || !toSide) return null
      const leavesUpOrDown = fromSide === 'north' || fromSide === 'south'
      const arrivesUpOrDown = toSide === 'north' || toSide === 'south'
      const goesAcross = operator === '-|'
      if (
        goesAcross !== (leavesUpOrDown === Boolean(step)) ||
        goesAcross !== arrivesUpOrDown
      ) {
        return null
      }
    }
    arrows.push({
      id: `arrow-${arrows.length + 1}`,
      from,
      to,
      label,
      straight: direct,
      dashed: arrowLook !== '->',
      fromSide: (fromSide as Side) ?? null,
      toSide: (toSide as Side) ?? null,
    })
  }
  if (shapes.length === 0) return null
  return withFreeSides({ shapes, arrows })
}

/**
 * Forgets the sides that the dialog would pick by itself, so that these arrows
 * find new ones when a shape moves
 */
function withFreeSides(chart: Chart): Chart {
  const ways = (chart: Chart) =>
    [...routeArrows(chart).values()].map(({ way, fromSide, toSide }) =>
      way === 'direct' ? way : `${way} ${fromSide} ${toSide}`
    )
  const wanted = ways(chart).join()
  const free = (arrow: Arrow): Arrow => ({
    ...arrow,
    straight: false,
    fromSide: null,
    toSide: null,
  })
  const allFree = { ...chart, arrows: chart.arrows.map(free) }
  const keepsWay = (candidate: Chart) =>
    ways(candidate).join() === wanted &&
    // a slanted line only comes from an arrow that is drawn straight
    [...routeArrows(candidate).values()].every(
      ({ way, points }, index) =>
        way !== 'direct' ||
        candidate.arrows[index].straight ||
        Math.abs(points[0].x - points[1].x) < 0.05 ||
        Math.abs(points[0].y - points[1].y) < 0.05
    )
  if (keepsWay(allFree)) return allFree
  let result = chart
  for (const arrow of chart.arrows) {
    const candidate = {
      ...result,
      arrows: result.arrows.map(other =>
        other.id === arrow.id ? free(other) : other
      ),
    }
    if (keepsWay(candidate)) result = candidate
  }
  return result
}

export type FoundChart =
  | {
      status: 'chart'
      chart: Chart
      /** Its own figure; 'other' for a figure with more in it, which stays */
      frame: Figure | 'center' | 'other' | 'bare'
      /** What the new code replaces */
      from: number
      to: number
      /** The space in front of its first line */
      indent: string
    }
  | {
      /** A flowchart that was changed by hand, or some other picture */
      status: 'changed' | 'foreign'
      /** The end of what it stands in, where a new block can go */
      to: number
    }

const BEFORE = {
  // another size was set by hand and stays
  resize:
    /\\resizebox\s*(?:\{\\linewidth\}\s*\{!\}|\{!\}\s*\{0\.[79]\\textheight\})\s*\{\s*$/,
  center: /\\begin\{center\}\s*$/,
  figure: /\\begin\{figure\}\s*\[htbp\]\s*\\centering\s*$/,
}

/** The end of the { } group that starts at `at` */
function groupEnd(text: string, at: number) {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** A figure with nothing but the picture, a caption and a label */
function readOwnFigure(doc: string, masked: string, from: number, to: number) {
  const before = BEFORE.figure.exec(masked.slice(Math.max(0, from - 200), from))
  if (!before) return null
  const figure: Figure = { caption: '', label: '' }
  let at = to
  const caption = /^\s*\\caption\{/.exec(masked.slice(at, at + 200))
  if (caption) {
    const open = at + caption[0].length - 1
    const end = groupEnd(masked, open)
    if (end === -1) return null
    const text = readLabelCode(doc.slice(open + 1, end - 1))
    if (text === null) return null
    figure.caption = text
    at = end
  }
  const label = /^\s*\\label\{([^{}]*)\}/.exec(masked.slice(at, at + 300))
  if (label) {
    figure.label = label[1]
    at += label[0].length
  }
  const end = /^\s*\\end\{figure\}/.exec(masked.slice(at, at + 200))
  if (!end) return null
  return { figure, from: from - before[0].length, to: at + end[0].length }
}

/** The environment around a place, such as someone's own figure */
function surrounding(masked: string, name: string, at: number) {
  const from = masked.lastIndexOf(`\\begin{${name}}`, at)
  if (from === -1) return null
  const end = `\\end{${name}}`
  const to = masked.indexOf(end, from)
  return to === -1 || to < at ? null : { from, to: to + end.length }
}

/**
 * What a new chart at a place would stand in: a figure, or something else in
 * which LaTeX allows no figure
 */
export function placeOf(doc: string, at: number): 'figure' | 'box' | 'text' {
  const masked = maskComments(doc)
  const isIn = (names: string[]) =>
    names.some(name => {
      const found = surrounding(masked, name, at - 1)
      return found !== null && found.from < at && at < found.to
    })
  if (isIn(['figure', 'figure*', 'wrapfigure', 'subfigure'])) return 'figure'
  return isIn(['table', 'table*', 'minipage', 'multicols']) ? 'box' : 'text'
}

const lineBounds = (doc: string, from: number, to: number) => {
  const newline = doc.indexOf('\n', to)
  return {
    from: doc.lastIndexOf('\n', from - 1) + 1,
    to: newline === -1 ? doc.length : newline,
  }
}

/** The picture that holds the selection, if there is one */
export function findFlowchart(
  doc: string,
  selection: { from: number; to: number }
): FoundChart | null {
  const masked = maskComments(doc)
  const isSelected = (from: number, to: number) => {
    const lines = lineBounds(doc, from, to)
    return (
      (lines.from <= selection.from && selection.to <= lines.to) ||
      (selection.from <= from && to <= selection.to)
    )
  }
  for (
    let from = masked.indexOf(PICTURE);
    from !== -1;
    from = masked.indexOf(PICTURE, from + 1)
  ) {
    const endAt = masked.indexOf(PICTURE_END, from)
    if (endAt === -1) return null
    const to = endAt + PICTURE_END.length

    // the \resizebox belongs to the picture
    let outer = { from, to }
    const resize = BEFORE.resize.exec(
      masked.slice(Math.max(0, from - 120), from)
    )
    const closing = /^\s*\}/.exec(masked.slice(to, to + 80))
    if (resize && closing) {
      outer = { from: from - resize[0].length, to: to + closing[0].length }
    }
    const own = readOwnFigure(doc, masked, outer.from, outer.to)
    const other = own
      ? null
      : (surrounding(masked, 'figure', outer.from) ??
        surrounding(masked, 'figure*', outer.from))
    const centerBefore = BEFORE.center.exec(
      masked.slice(Math.max(0, outer.from - 60), outer.from)
    )
    const centerAfter = /^\s*\\end\{center\}/.exec(
      masked.slice(outer.to, outer.to + 60)
    )
    const centred =
      centerBefore && centerAfter
        ? {
            from: outer.from - centerBefore[0].length,
            to: outer.to + centerAfter[0].length,
          }
        : null
    const block = own ?? other ?? centred ?? outer
    if (!isSelected(block.from, block.to)) continue

    const code = doc.slice(from, to)
    // comments in the picture would be lost
    const chart = masked.slice(from, to) === code ? readPicture(code) : null
    if (!chart) {
      const isOurs = [...KINDS.map(kindStyle), ...COLOURS.map(colourStyle)]
        .map(style => style.slice(0, style.indexOf('{')))
        .filter(start => code.includes(start))
      return {
        status:
          isOurs.length > 1 && isOurs.some(start => start.includes(' box/'))
            ? 'changed'
            : 'foreign',
        to: block.to,
      }
    }
    const replaced = own ?? centred ?? outer
    const lineStart = lineBounds(doc, replaced.from, replaced.to).from
    return {
      status: 'chart',
      chart,
      frame: own ? own.figure : centred ? 'center' : other ? 'other' : 'bare',
      from: replaced.from,
      to: replaced.to,
      indent: /^[ \t]*/.exec(doc.slice(lineStart, replaced.from))![0],
    }
  }
  return null
}

/** About how much space a picture has on the pages of this document */
export function pageArea(doc: string): Area {
  const documentClass = readPageSetup(doc)?.documentClass
  const preamble = maskComments(doc.slice(0, documentBodyStart(doc) + 1))
  const options =
    /\\documentclass\s*\[([^\]]*)\]/.exec(preamble)?.[1].split(',') ?? []
  const has = (option: string) => options.some(o => o.trim() === option)
  if (documentClass === 'beamer') {
    return {
      width: options.some(o => /aspectratio\s*=\s*(169|1610)/.test(o))
        ? 13
        : 10.8,
      height: 6,
      share: 0.7,
    }
  }
  if (documentClass === 'IEEEtran' || has('twocolumn') || has('sigconf')) {
    return { width: 8.2, height: 18, share: 0.9 }
  }
  return { width: 12, height: 17.5, share: 0.9 }
}

/** fig:flowchart, or with a number behind it when the document has that */
export function freeFigureLabel(doc: string) {
  const base = 'fig:flowchart'
  let label = base
  for (let i = 2; doc.includes(`\\label{${label}}`); i++) {
    label = `${base}-${i}`
  }
  return label
}
