// Writes a picture as a tikzpicture. read-code.ts reads exactly this again.
import { escapeLabel } from '../../../insert-plot/frontend/js/plot-code'
import { isInvalid, labelCode } from './label'
import {
  anchorFor,
  Arc,
  Body,
  bodyPlace,
  Fill,
  Force,
  Incline,
  inclineCorners,
  Ink,
  INKS,
  isBody,
  isLink,
  isNote,
  isOn,
  isSupport,
  isSurface,
  Item,
  Link,
  linkPath,
  Note,
  plus,
  Point,
  polar,
  round,
  Spot,
  Support,
  Surface,
  surfaceEnd,
  surfaceNormal,
  turn,
} from './model'
import {
  ANGLE_LABEL_GAP,
  coilLength,
  forcePlace,
  HATCH,
  inclineArc,
  linkPlace,
} from './layout'

export type Figure = {
  caption: string
  /** Without the fig: that starts it */
  label: string
  /** Such as htbp */
  placement: string
}
/** What is around the picture; `kept` is somebody's own and stays as it is */
export type Frame =
  | { type: 'center' }
  | { type: 'kept' }
  | ({ type: 'figure' } & Figure)

/** The TikZ libraries that the code of a picture needs */
export const neededLibraries = (code: string) => [
  ...(code.includes('Stealth') ? ['arrows.meta'] : []),
  ...(code.includes('north east lines') ? ['patterns'] : []),
  ...(code.includes('decorate') ? ['decorations.pathmorphing'] : []),
]

const INDENT = '    '

export const INK_CODE: Record<Ink, string> = {
  black: 'black',
  red: 'red!80!black',
  blue: 'blue!80!black',
  green: 'green!50!black',
  orange: 'orange!90!black',
  violet: 'violet',
}
export const FILL_CODE: Record<Fill, string> = {
  grey: 'black!8',
  blue: 'blue!12',
  green: 'green!14',
  orange: 'orange!22',
  white: 'white',
}

/** The styles of the picture by name; a picture has only those it uses */
export const STYLES: Record<string, string[]> = {
  ground: ['ground/.style={pattern=north east lines}'],
  body: [
    `body/.style={draw, thick, fill=${FILL_CODE.grey}, inner sep=0pt, outer sep=0pt}`,
  ],
  pin: [
    'pin/.pic={',
    '    \\path[ground] (-0.45,-0.5) rectangle (0.45,-0.7);',
    '    \\draw[thick, fill=black!8] (0,0) -- (-0.3,-0.5) -- (0.3,-0.5) -- cycle;',
    '    \\draw[thick] (-0.45,-0.5) -- (0.45,-0.5);',
    '}',
  ],
  roller: [
    'roller/.pic={',
    '    \\path[ground] (-0.45,-0.56) rectangle (0.45,-0.76);',
    '    \\draw[thick, fill=black!8] (0,0) -- (-0.3,-0.4) -- (0.3,-0.4) -- cycle;',
    '    \\draw[thick] (-0.15,-0.48) circle[radius=0.08] (0.15,-0.48) circle[radius=0.08];',
    '    \\draw[thick] (-0.45,-0.56) -- (0.45,-0.56);',
    '}',
  ],
  rope: ['rope/.style={thick}'],
  rod: [
    'rod/.style={thick, double=black!8, double distance=3pt, line cap=round}',
  ],
  spring: [
    'spring/.style={thick, decorate, decoration={coil, aspect=0.4,',
    '    amplitude=2mm, pre length=2mm, post length=2mm}}',
  ],
  dimension: ['dimension/.style={|<->|, >=Stealth}'],
  force: ['force/.style={-Stealth, very thick}'],
}
export const forceStyle = (ink: Ink) =>
  ink === 'black'
    ? STYLES.force[0]
    : STYLES.force[0].replace('}', `, ${INK_CODE[ink]}}`)

export const number = (value: number) => String(round(value))
const at = ({ x, y }: Point) => `(${number(x)},${number(y)})`
const around = (angle: number, length: number) =>
  `++(${String(round(turn(angle), 0.1))}:${number(length)})`
const cm = (length: number) => `${number(length)}cm`

/**
 * The items from the bottom to the top of the drawing. Names have to be there
 * before something refers to them.
 */
export function inLayers(items: Item[]): Item[] {
  const layer = (item: Item) => {
    if (isSurface(item)) return 0
    if (item.kind === 'incline') return 1
    if (isSupport(item)) return 2
    if (isBody(item)) return 3
    if (isLink(item)) return 4
    if (item.kind === 'angle') return 5
    if (item.kind === 'dot') return 6
    return item.kind === 'force' ? 7 : 8
  }
  return [0, 1, 2, 3, 4, 5, 6, 7, 8].flatMap(wanted =>
    items.filter(item => layer(item) === wanted)
  )
}

/** m1, m2 ... for what has a mass, and p1 ... for pulleys */
export function bodyNames(items: Item[]): Map<number, string> {
  const names = new Map<number, string>()
  let bodies = 0
  let pulleys = 0
  for (const item of items.filter(isBody)) {
    names.set(
      item.id,
      item.kind === 'pulley' ? `p${++pulleys}` : `m${++bodies}`
    )
  }
  return names
}

function surfaceLines(item: Surface) {
  const end = surfaceEnd(item)
  const far = plus(end, polar(surfaceNormal(item), -HATCH))
  return [
    `\\path[ground] ${at(item.at)} rectangle ${at(far)};`,
    `\\draw[thick] ${at(item.at)} -- ${at(end)};`,
  ]
}

function arcLines(arc: Arc) {
  const { start, end, radius, label } = arc
  const lines = [
    `\\draw${arc.arrow ? '[->, >=Stealth]' : ''} ${at(arc.at)} ` +
      `${around(start, radius)} arc[start angle=${round(start, 0.1)}, ` +
      `end angle=${round(end, 0.1)}, radius=${number(radius)}];`,
  ]
  if (label.trim()) {
    lines.push(
      `\\path ${at(arc.at)} ` +
        `${around((start + end) / 2, radius + ANGLE_LABEL_GAP)} ` +
        `node {${labelCode(label)}};`
    )
  }
  return lines
}

function inclineLines(item: Incline) {
  const end = inclineCorners(item)[2]
  const from = round(item.at.y)
  const arc = inclineArc(item)
  return [
    `\\draw[thick, fill=black!4] ${at(item.at)} -- ${at(end)} -- ` +
      `(${number(end.x)},{${from ? `${from}+` : ''}${number(item.base)}` +
      `*tan(${round(item.angle, 0.1)})}) -- cycle;`,
    ...(arc ? arcLines(arc) : []),
  ]
}

function bodyLines(items: Item[], item: Body, name: string) {
  const options = ['body']
  if (item.kind === 'block') {
    options.push(
      `minimum width=${cm(item.width)}`,
      `minimum height=${cm(item.height)}`
    )
    if (round(item.angle, 0.1)) options.push(`rotate=${round(item.angle, 0.1)}`)
  } else {
    options.push('circle', `minimum size=${cm(item.width)}`)
  }
  if (item.fill !== 'grey') options.push(`fill=${FILL_CODE[item.fill]}`)
  const lines = [
    `\\node[${options.join(', ')}] (${name}) at ${at(item.at)} {};`,
  ]
  if (item.label.trim()) {
    const place = bodyPlace(items, item)
    const label = `{${labelCode(item.label)}};`
    lines.push(
      place === 'middle'
        ? `\\node at (${name}) ${label}`
        : `\\node[${place}] at (${name}.${anchorFor(item, place)}) ${label}`
    )
  }
  return lines
}

function supportLine({ kind, at: tip, angle }: Support) {
  const turned = round(angle, 0.1)
  return `\\pic${turned ? `[rotate=${turned}]` : ''} at ${at(tip)} {${kind}};`
}

function spotCode(spot: Spot, names: Map<number, string>) {
  if (!isOn(spot)) return at(spot)
  const name = names.get(spot.of)
  return spot.anchor === 'auto' ? `(${name})` : `(${name}.${spot.anchor})`
}

function linkLine(items: Item[], item: Link, names: Map<number, string>) {
  const path = linkPath(items, item)
  if (!path) return null
  let style: string = item.kind === 'dashes' ? 'dashed' : item.kind
  if (item.kind === 'spring') {
    const length = round(coilLength(path, item.coils) * 10)
    style += `, decoration={segment length=${length}mm}`
  }
  const { place, shift } = linkPlace(item, path)
  const label = item.label.trim()
    ? ` node[${place}${shift ? `=${number(shift * 10)}mm` : ''}]` +
      ` {${labelCode(item.label)}}`
    : ''
  const round_ = path.arc
    ? ` (${names.get(item.over!)}.${round(turn(path.arc.start), 0.1)})` +
      ` arc[start angle=${round(path.arc.start, 0.1)},` +
      ` end angle=${round(path.arc.end, 0.1)},` +
      ` radius=${number(path.arc.radius)}] --`
    : ''
  return (
    `\\draw[${style}] ${spotCode(item.a, names)} --${label}${round_} ` +
    `${spotCode(item.b, names)};`
  )
}

function forceLine(
  items: Item[],
  item: Force,
  names: Map<number, string>,
  usualInk: Ink
) {
  const options = ['force']
  if (item.dashed) options.push('dashed')
  if (item.ink !== usualInk) options.push(INK_CODE[item.ink])
  const spot = spotCode(item.at, names)
  const label = item.label.trim()
    ? ` node[${forcePlace(item)}] {${labelCode(item.label)}}`
    : ''
  return (
    `\\draw[${options.join(', ')}] ${spot} ` +
    (item.into
      ? `${around(item.angle + 180, item.length)}${label} -- ${spot};`
      : `-- ${around(item.angle, item.length)}${label};`)
  )
}

const noteLine = (item: Note) =>
  item.kind === 'text'
    ? `\\node at ${at(item.at)} {${labelCode(item.label)}};`
    : `\\fill ${at(item.at)} circle[radius=0.06]` +
      (item.label.trim()
        ? ` node[${item.place}] {${labelCode(item.label)}};`
        : ';')

/** The colour that most arrows have, which goes in their style */
export function usualInkOf(items: Item[]): Ink {
  const inks = items.flatMap(item => (item.kind === 'force' ? [item.ink] : []))
  const count = (ink: Ink) => inks.filter(other => other === ink).length
  return INKS.reduce((best, ink) => (count(ink) > count(best) ? ink : best))
}

export function pictureStatements(items: Item[]): string[] {
  const names = bodyNames(items)
  const usualInk = usualInkOf(items)
  const sorted = inLayers(items)
  const axles = sorted
    .filter(item => item.kind === 'pulley')
    .map(item => `\\fill (${names.get(item.id)}) circle[radius=0.05];`)
  const lines = (item: Item): string[] => {
    if (isSurface(item)) return surfaceLines(item)
    if (isBody(item)) return bodyLines(items, item, names.get(item.id)!)
    if (isSupport(item)) return [supportLine(item)]
    if (isLink(item))
      return [linkLine(items, item, names) ?? ''].filter(Boolean)
    if (isNote(item))
      return item.kind === 'text' && !item.label.trim() ? [] : [noteLine(item)]
    if (item.kind === 'incline') return inclineLines(item)
    if (item.kind === 'angle') return arcLines(item)
    return [forceLine(items, item, names, usualInk)]
  }
  return [
    ...sorted.filter(isUnderAxles).flatMap(lines),
    ...axles,
    ...sorted.filter(item => !isUnderAxles(item)).flatMap(lines),
  ]
}
/** Whether an item is drawn before the axles of the pulleys */
export const isUnderAxles = (item: Item) =>
  isSurface(item) ||
  isBody(item) ||
  isSupport(item) ||
  isLink(item) ||
  item.kind === 'incline'

function usedStyles(items: Item[]): string[][] {
  const kinds = new Set<string>(items.map(({ kind }) => kind))
  const used = (name: string) => {
    if (name === 'ground') {
      return items.some(item => isSurface(item) || isSupport(item))
    }
    if (name === 'body') return items.some(isBody)
    return kinds.has(name)
  }
  return Object.keys(STYLES)
    .filter(used)
    .map(name =>
      name === 'force' ? [forceStyle(usualInkOf(items))] : STYLES[name]
    )
}

function pictureLines(items: Item[]) {
  const statements = pictureStatements(items)
  const styles = usedStyles(items)
  const isBare = styles.length === 0
  return [
    isBare ? '\\begin{tikzpicture}' : '\\begin{tikzpicture}[',
    ...styles.flatMap(lines =>
      lines.map(
        (line, i) => INDENT + line + (i === lines.length - 1 ? ',' : '')
      )
    ),
    ...(isBare ? [] : [']']),
    ...statements.map(line => INDENT + line),
    '\\end{tikzpicture}',
  ]
}

const freePoints = (item: Item): Point[] => {
  if (isLink(item))
    return [item.a, item.b].filter(spot => !isOn(spot)) as Point[]
  if (item.kind === 'force') return isOn(item.at) ? [] : [item.at]
  if (item.kind === 'incline') return inclineCorners(item)
  return [item.at]
}

/** Moves a whole picture */
export function shiftItems(items: Item[], dx: number, dy: number): Item[] {
  const move = ({ x, y }: Point) => ({ x: round(x + dx), y: round(y + dy) })
  const spot = (spot: Spot) => (isOn(spot) ? spot : move(spot))
  return items.map(item => {
    if (isLink(item)) return { ...item, a: spot(item.a), b: spot(item.b) }
    if (item.kind === 'force') return { ...item, at: spot(item.at) }
    return { ...item, at: move(item.at) }
  })
}

/** Moves the picture by whole centimetres so that its points start near 0 */
export function atOrigin(items: Item[]): Item[] {
  const points = items.flatMap(freePoints)
  const low = (values: number[]) =>
    values.length > 0 ? Math.floor(Math.min(...values) + 0.001) : 0
  return shiftItems(
    items,
    -low(points.map(({ x }) => x)),
    -low(points.map(({ y }) => y))
  )
}

/** What is wrong with a picture, as a part of a translation key, or null */
export function pictureProblem(
  items: Item[]
): 'empty' | 'text' | 'pulley' | null {
  if (items.every(item => item.kind === 'text' && !item.label.trim())) {
    return 'empty'
  }
  if (items.some(item => 'label' in item && isInvalid(item.label)))
    return 'text'
  if (items.some(item => isLink(item) && !linkPath(items, item)))
    return 'pulley'
  return null
}

export const isLabelName = (label: string) => /^[A-Za-z0-9:._-]*$/.test(label)

/** The code of a picture without a problem, with what goes around it */
export const pictureCode = (items: Item[], frame: Frame) =>
  writeCode(atOrigin(items), frame)

export function writeCode(items: Item[], frame: Frame): string {
  const picture = pictureLines(items)
  if (frame.type === 'kept') return picture.join('\n')
  const inside = picture.map(line => INDENT + line)
  if (frame.type === 'center') {
    return ['\\begin{center}', ...inside, '\\end{center}'].join('\n')
  }
  const caption = escapeLabel(frame.caption)
  const label = frame.label.trim()
  return [
    `\\begin{figure}${frame.placement ? `[${frame.placement}]` : ''}`,
    `${INDENT}\\centering`,
    ...inside,
    ...(caption ? [`${INDENT}\\caption{${caption}}`] : []),
    // a label without a caption would show the number of something else
    ...(caption && label ? [`${INDENT}\\label{fig:${label}}`] : []),
    '\\end{figure}',
  ].join('\n')
}
