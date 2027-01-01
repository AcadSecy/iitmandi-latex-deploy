// Finds a picture in a document and reads it back. Reading is strict: what was
// read must give the same code again, so that nothing that somebody added by
// hand is ever lost without a word.
import { maskComments } from '../../../page-setup/frontend/js/preamble'
import {
  Anchor,
  Arc,
  Body,
  CORNERS,
  distance,
  Fill,
  FILLS,
  Force,
  Incline,
  Ink,
  INKS,
  isBody,
  Item,
  Link,
  LinkKind,
  linkPath,
  Place,
  PLACES,
  Point,
  SIDES,
  Spot,
  turn,
} from './model'
import { coilsOf, inclineArc, linkPlace } from './layout'
import { readLabel } from './label'
import {
  FILL_CODE,
  Frame,
  forceStyle,
  INK_CODE,
  pictureStatements,
  STYLES,
  usualInkOf,
  writeCode,
} from './tikz-code'

class Unreadable extends Error {}

const squeeze = (code: string) => code.replace(/\s+/g, '')
/** With numbers in one way only, and without what follows from the rest */
const comparable = (statement: string) =>
  squeeze(statement)
    .replace(/segmentlength=[\d.]+mm/g, '')
    .replace(/\d*\.\d+|\d+/g, digits => String(Number(digits)))

/** Splits at `separator` where it stands outside of every { } */
function splitOutside(text: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (ch === '{') depth++
    else if (ch === '}') {
      if (--depth < 0) throw new Unreadable()
    } else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  if (depth !== 0) throw new Unreadable()
  return [...parts, text.slice(start)]
}

const INK_BY_STYLE = new Map(INKS.map(ink => [squeeze(forceStyle(ink)), ink]))
const KNOWN_STYLES = new Set(
  Object.values(STYLES).map(lines => squeeze(lines.join('')))
)

const NUMBER = '\\s*(-?\\d*\\.?\\d+)\\s*'
const POINT = `\\(${NUMBER},${NUMBER}\\)`
const ANCHORS: Anchor[] = ['center', ...SIDES, ...CORNERS]
// `any` catches nothing by itself
const SPOT = `(\\([^()]*\\))`
const LABEL = '\\{([^]*)\\}'
const PLACE = `(${[...PLACES].sort((a, b) => b.length - a.length).join('|')})`
const exact = (...parts: string[]) => new RegExp(`^${parts.join('\\s*')}$`)

const SURFACE = exact('\\\\path\\[ground\\]', POINT, 'rectangle', POINT)
const SURFACE_LINE = exact('\\\\draw\\[thick\\]', POINT, '--', POINT)
const INCLINE = exact(
  '\\\\draw\\[thick, fill=black!4\\]',
  POINT,
  '--',
  POINT,
  '--',
  `\\(${NUMBER},\\s*\\{[^{}]*\\btan\\(${NUMBER}\\)\\s*\\}\\s*\\)`,
  '--',
  'cycle'
)
const ARC = exact(
  '\\\\draw\\s*(\\[->, >=Stealth\\])?',
  POINT,
  `\\+\\+\\(${NUMBER}:${NUMBER}\\)`,
  `arc\\[start angle=${NUMBER},\\s*end angle=${NUMBER},\\s*radius=${NUMBER}\\]`
)
const ARC_LABEL = exact(
  '\\\\path',
  POINT,
  `\\+\\+\\(${NUMBER}:${NUMBER}\\)`,
  'node',
  LABEL
)
const BODY = exact(
  '\\\\node\\[body,([^\\]]*)\\]',
  '\\(([mp]\\d+)\\)',
  'at',
  POINT,
  '\\{\\s*\\}'
)
const BODY_LABEL = exact(
  `\\\\node\\s*(?:\\[${PLACE}\\])?`,
  'at',
  `\\(([mp]\\d+)(?:\\.[a-z ]+)?\\)`,
  LABEL
)
const TEXT = exact('\\\\node', 'at', POINT, LABEL)
const DOT = exact(
  '\\\\fill',
  POINT,
  'circle\\[radius=0?\\.06\\]',
  `(?:node\\s*\\[${PLACE}\\]\\s*${LABEL})?`
)
const AXLE = exact('\\\\fill', '\\([mp]\\d+\\)', 'circle\\[radius=0?\\.05\\]')
const PIC = exact(
  `\\\\pic\\s*(?:\\[rotate=${NUMBER}\\])?`,
  'at',
  POINT,
  '\\{(pin|roller)\\}'
)
const LINK = exact(
  '\\\\draw\\[(rope|rod|dashed|dimension|spring)' +
    `(?:,\\s*decoration=\\{segment length=${NUMBER}mm\\})?\\]`,
  SPOT,
  '--',
  `(?:node\\s*\\[(${[...PLACES].join('|')})(?:=[\\d.]+mm)?\\]\\s*` +
    `(\\{[^]*\\})(?=\\s*\\())?`,
  `(?:\\((p\\d+)\\.[\\d.]+\\)\\s*arc\\[[^\\]]*\\]\\s*--)?`,
  SPOT
)
const FORCE_OUT = exact(
  '\\\\draw\\[force([^\\]]*)\\]',
  SPOT,
  '--',
  `\\+\\+\\(${NUMBER}:${NUMBER}\\)`,
  `(?:node\\s*\\[${PLACE}\\]\\s*${LABEL})?`
)
const FORCE_IN = exact(
  '\\\\draw\\[force([^\\]]*)\\]',
  SPOT,
  `\\+\\+\\(${NUMBER}:${NUMBER}\\)`,
  `(?:node\\s*\\[${PLACE}\\]\\s*${LABEL})?`,
  '--',
  SPOT
)

const numbers = (values: (string | undefined)[]) => {
  const result = values.map(Number)
  if (result.some(value => !(Math.abs(value) < 1000))) throw new Unreadable()
  return result
}
const pointOf = (x: string, y: string): Point => {
  const [px, py] = numbers([x, y])
  return { x: px, y: py }
}
const label = (code: string | undefined) => {
  if (code === undefined) return ''
  const text = readLabel(code)
  if (text === null) throw new Unreadable()
  return text
}

function readItems(statements: string[], usualInk: Ink): Item[] {
  const items: Item[] = []
  const names = new Map<string, Body>()
  let hatch: [Point, Point] | null = null
  let id = 0
  const spot = (code: string): Spot => {
    const point = exact(POINT).exec(code)
    if (point) return pointOf(point[1], point[2])
    const [, name, anchor] = /^\(([mp]\d+)(?:\.([a-z ]+))?\)$/.exec(code) ?? []
    const body = names.get(name)
    if (!body || (anchor && !ANCHORS.includes(anchor as Anchor))) {
      throw new Unreadable()
    }
    return { of: body.id, anchor: (anchor as Anchor) ?? 'auto' }
  }

  for (const statement of statements) {
    let match: RegExpExecArray | null
    const is = (pattern: RegExp) => (match = pattern.exec(statement)) !== null
    const last = items[items.length - 1] as Item | undefined
    if (is(SURFACE)) {
      const [, ax, ay, bx, by] = match!
      hatch = [pointOf(ax, ay), pointOf(bx, by)]
    } else if (is(SURFACE_LINE) && hatch) {
      const [, ax, ay, bx, by] = match!
      const a = pointOf(ax, ay)
      const b = pointOf(bx, by)
      const isWall = a.x === b.x
      items.push({
        id: ++id,
        kind: isWall ? 'wall' : hatch[1].y < a.y ? 'floor' : 'ceiling',
        at: a,
        length: isWall ? b.y - a.y : b.x - a.x,
        solid: hatch[1].x < a.x ? 'left' : 'right',
      })
      hatch = null
    } else if (is(INCLINE)) {
      const [, x, y, ex, , , angle] = match!
      const at = pointOf(x, y)
      const [end, slope] = numbers([ex, angle])
      items.push({
        id: ++id,
        kind: 'incline',
        at,
        base: Math.round(Math.abs(end - at.x) * 100) / 100,
        angle: slope,
        flip: end < at.x,
        label: '',
      })
    } else if (is(ARC)) {
      const [, arrow, x, y, , , start, end, radius] = match!
      const [from, to, size] = numbers([start, end, radius])
      items.push({
        id: ++id,
        kind: 'angle',
        at: pointOf(x, y),
        start: from,
        end: to,
        radius: size,
        arrow: arrow !== undefined,
        label: '',
      })
    } else if (is(ARC_LABEL) && last?.kind === 'angle') {
      last.label = label(match![5])
    } else if (is(BODY)) {
      const [, options, name, x, y] = match!
      const sizes = new Map(
        options.split(',').map(option => {
          const [key, value = ''] = option.split('=')
          return [key.trim(), value.trim()] as const
        })
      )
      const size = (key: string) => {
        const [, amount] = /^([\d.]+)cm$/.exec(sizes.get(key) ?? '') ?? []
        return numbers([amount])[0]
      }
      const isRound = sizes.has('circle')
      const body: Body = {
        id: ++id,
        kind: !isRound ? 'block' : name.startsWith('p') ? 'pulley' : 'ball',
        at: pointOf(x, y),
        width: size(isRound ? 'minimum size' : 'minimum width'),
        height: size(isRound ? 'minimum size' : 'minimum height'),
        angle: numbers([sizes.get('rotate') ?? '0'])[0],
        label: '',
        place: 'auto',
        fill:
          FILLS.find(fill => FILL_CODE[fill] === sizes.get('fill')) ??
          ('grey' as Fill),
      }
      if (names.has(name)) throw new Unreadable()
      names.set(name, body)
      items.push(body)
    } else if (is(BODY_LABEL)) {
      const [, place, name, text] = match!
      const body = names.get(name)
      if (!body) throw new Unreadable()
      body.label = label(text)
      body.place = (place as Place) ?? 'middle'
    } else if (is(TEXT)) {
      const [, x, y, text] = match!
      items.push({
        id: ++id,
        kind: 'text',
        at: pointOf(x, y),
        label: label(text),
        place: 'above',
      })
    } else if (is(DOT)) {
      const [, x, y, place, text] = match!
      items.push({
        id: ++id,
        kind: 'dot',
        at: pointOf(x, y),
        label: label(text),
        place: (place as Place) ?? 'above',
      })
    } else if (is(AXLE)) {
      // belongs to its pulley
    } else if (is(PIC)) {
      const [, angle = '0', x, y, kind] = match!
      items.push({
        id: ++id,
        kind: kind as 'pin' | 'roller',
        at: pointOf(x, y),
        angle: numbers([angle])[0],
      })
    } else if (is(LINK)) {
      const [, style, turnLength, a, place, text, pulley, b] = match!
      const link: Link = {
        id: ++id,
        kind: (style === 'dashed' ? 'dashes' : style) as LinkKind,
        a: spot(a),
        b: spot(b),
        over: pulley ? (names.get(pulley)?.id ?? -1) : null,
        coils: 8,
        label: label(text?.slice(1, -1)),
        side: 'left',
      }
      items.push(link)
      const path = linkPath(items, link)
      if (!path || link.over === -1) throw new Unreadable()
      if (turnLength) link.coils = coilsOf(path, Number(turnLength) / 10)
      if (place && linkPlace(link, path).place !== place) link.side = 'right'
    } else if (is(FORCE_OUT) || is(FORCE_IN)) {
      const [, options, from, angle, length, place, text, to] = match!
      const into = to !== undefined
      const list = options.split(',').map(option => option.trim())
      const ink = INKS.find(ink => list.includes(INK_CODE[ink]))
      const [way, size] = numbers([angle, length])
      if (into && squeeze(from) !== squeeze(to)) throw new Unreadable()
      items.push({
        id: ++id,
        kind: 'force',
        at: spot(from),
        angle: turn(into ? way + 180 : way),
        length: size,
        into,
        label: label(text),
        place: (place as Place) ?? 'auto',
        ink: ink ?? usualInk,
        dashed: list.includes('dashed'),
      } as Force)
    } else {
      throw new Unreadable()
    }
  }
  return withFreePlaces(withInclineAngles(items))
}

/** The arc at the sharp corner of an incline is a part of it */
function withInclineAngles(items: Item[]): Item[] {
  const used = new Set<number>()
  const inclines = new Map<number, string>()
  for (const incline of items) {
    if (incline.kind !== 'incline') continue
    const arc = items.find((item): item is Arc => {
      if (item.kind !== 'angle' || used.has(item.id) || !item.label)
        return false
      const own = inclineArc({ ...incline, label: item.label } as Incline)!
      return (
        distance(own.at, item.at) < 0.001 &&
        own.start === item.start &&
        own.end === item.end &&
        own.radius === item.radius &&
        !item.arrow
      )
    })
    if (!arc) continue
    used.add(arc.id)
    inclines.set(incline.id, arc.label)
  }
  return items
    .filter(item => !used.has(item.id))
    .map(item =>
      inclines.has(item.id)
        ? ({ ...item, label: inclines.get(item.id) } as Item)
        : item
    )
}

const sameStatements = (a: string[], b: string[]) => {
  const sorted = (statements: string[]) =>
    statements.map(comparable).sort().join(';')
  return sorted(a) === sorted(b)
}

/** Forgets the places that the dialog picks by itself, so that they move */
function withFreePlaces(items: Item[]): Item[] {
  let result = items
  const wanted = pictureStatements(items)
  for (const item of items) {
    if (!('place' in item) || (!isBody(item) && item.kind !== 'force')) continue
    const free = result.map(other =>
      other.id === item.id ? ({ ...other, place: 'auto' } as Item) : other
    )
    if (sameStatements(pictureStatements(free), wanted)) result = free
  }
  return result
}

/** The picture in the lines of a tikzpicture environment, or null */
export function readPicture(code: string): Item[] | null {
  const match = /^\\begin\{tikzpicture\}\s*([^]*)\\end\{tikzpicture\}$/.exec(
    code.trim()
  )
  if (!match) return null
  try {
    let body = match[1]
    let usualInk: Ink = 'black'
    if (body.startsWith('[')) {
      const [options, ...rest] = splitOutside(body.slice(1), ']')
      if (rest.length === 0) return null
      body = rest.join(']')
      for (const option of splitOutside(options, ',')) {
        const style = squeeze(option)
        const ink = INK_BY_STYLE.get(style)
        if (ink) usualInk = ink
        else if (style && !KNOWN_STYLES.has(style)) return null
      }
    }
    const statements = splitOutside(body, ';').map(line =>
      line.trim().replace(/\s+/g, ' ')
    )
    if (statements.pop() !== '' || statements.length === 0) return null
    const items = readItems(statements, usualInk)
    if (items.length === 0) return null
    // another colour in the style, which nothing uses, changes nothing
    return sameStatements(
      pictureStatements(items).map(line => line.slice(0, -1)),
      withUsualInk(statements, usualInk, usualInkOf(items))
    )
      ? items
      : null
  } catch (error) {
    if (error instanceof Unreadable) return null
    throw error
  }
}

/** The arrows as they read with another usual colour */
function withUsualInk(statements: string[], from: Ink, to: Ink) {
  if (from === to) return statements
  return statements.map(statement => {
    const match = /^(\\draw\s*\[force)([^\]]*)(\].*)$/.exec(statement)
    if (!match) return statement
    const [, start, options, rest] = match
    const own = INKS.find(ink =>
      options.split(',').some(option => option.trim() === INK_CODE[ink])
    )
    if (!own) return `${start}${options}, ${INK_CODE[from]}${rest}`
    return own === to
      ? start + options.replace(`, ${INK_CODE[own]}`, '') + rest
      : statement
  })
}

const TEXT_BY_ESCAPE: [RegExp, string][] = [
  [/\\textasciitilde\{\}/g, '~'],
  [/\\textasciicircum\{\}/g, '^'],
  [/\\textless\{\}/g, '<'],
  [/\\textgreater\{\}/g, '>'],
  [/\\textbar\{\}/g, '|'],
  [/\\([{}&#%_$])/g, '$1'],
]
const readCaption = (code: string) =>
  code
    .split(/(?<!\\)\$/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part
            // wrapped by hand; a text field has one line
            .replace(/\s+/g, ' ')
            .split('\\textbackslash{}')
            .map(piece =>
              TEXT_BY_ESCAPE.reduce(
                (text, [from, to]) => text.replace(from, to),
                piece
              )
            )
            .join('\\')
    )
    .join('$')

export type FoundPicture = {
  /** What the new code replaces */
  from: number
  to: number
  original: string
  /** Null when the code is not one that this tool can read */
  items: Item[] | null
  frame: Frame
}

/** The end of the group that starts with the brace at `open`, or -1 */
function groupEnd(text: string, open: number) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i
  }
  return -1
}

/** What is around the picture from `from` to `to`, and where that is */
function findFrame(doc: string, from: number, to: number) {
  const before = doc.slice(Math.max(0, from - 200), from)
  const after = doc.slice(to, to + 5000)
  const center = /\\begin\{center\}\s*$/.exec(before)
  const centerEnd = /^\s*\\end\{center\}/.exec(after)
  if (center && centerEnd) {
    return {
      from: from - center[0].length,
      to: to + centerEnd[0].length,
      frame: { type: 'center' } as Frame,
    }
  }
  const figure =
    /\\begin\{figure\}(?:\[([a-zA-Z!]*)\])?\s*\\centering\s*$/.exec(before)
  if (!figure) return null
  let rest = after
  let caption = ''
  const captionStart = /^\s*\\caption\{/.exec(rest)
  if (captionStart) {
    const open = captionStart[0].length - 1
    const close = groupEnd(rest, open)
    if (close === -1) return null
    caption = readCaption(rest.slice(open + 1, close))
    rest = rest.slice(close + 1)
  }
  const end = /^\s*(?:\\label\{fig:([^{}]*)\}\s*)?\\end\{figure\}/.exec(rest)
  if (!end) return null
  return {
    from: from - figure[0].length,
    to: to + after.length - rest.length + end[0].length,
    frame: {
      type: 'figure',
      caption,
      label: end[1] ?? '',
      placement: figure[1] ?? '',
    } as Frame,
  }
}

const frameOnly = (frame: Frame, picture: string) =>
  squeeze(
    writeCode([], frame).replace(
      /\\begin\{tikzpicture\}\s*\\end\{tikzpicture\}/,
      () => picture
    )
  )

/** The tikzpicture that the cursor is in, with its figure */
export function findPicture(doc: string, cursor: number): FoundPicture | null {
  const visible = maskComments(doc)
  const pictures = /\\begin\{tikzpicture\}[^]*?\\end\{tikzpicture\}/g
  for (const match of visible.matchAll(pictures)) {
    const from = match.index
    const to = from + match[0].length
    const around = findFrame(visible, from, to)
    const inside = cursor >= from && cursor <= to
    if (!inside && !(around && cursor >= around.from && cursor <= around.to)) {
      continue
    }
    const code = doc.slice(from, to)
    // comments in the picture would be lost
    const items = code === match[0] ? readPicture(code) : null
    const found = around && {
      ...around,
      original: doc.slice(around.from, around.to),
      items,
    }
    // a caption with commands of its own stays as it is
    if (
      found &&
      (!items || frameOnly(found.frame, code) === squeeze(found.original))
    ) {
      return found
    }
    return { from, to, original: code, items, frame: { type: 'kept' } }
  }
  return null
}

/** Where `found` is now, after other people's changes; null when it's gone */
export function findAgain(doc: string, found: FoundPicture) {
  const { from, original } = found
  const at = doc.startsWith(original, from) ? from : doc.indexOf(original)
  if (at === -1) return null
  if (at !== from && doc.indexOf(original, at + 1) !== -1) return null
  return { from: at, to: at + original.length }
}
