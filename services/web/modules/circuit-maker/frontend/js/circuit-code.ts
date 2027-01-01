// Writes a circuit as circuitikz, and reads back what it wrote. Reading is
// strict: the circuit that was read must give the same code again, so nothing
// that somebody added by hand is ever lost without a word.
import { escapeLabel } from '../../../insert-plot/frontend/js/plot-code'
import { maskComments } from '../../../page-setup/frontend/js/preamble'
import {
  automaticDots,
  Circuit,
  isDevice,
  isLine,
  junctions,
  LineKind,
  LinePart,
  LINE_SPECS,
  NodeKind,
  NodePart,
  NODE_SPECS,
  Part,
  pinsOf,
  Place,
  PLACES,
  Point,
  Quantity,
  samePoint,
} from './circuit-model'
import { transistorPlace } from './circuit-layout'
import {
  isInvalidText,
  isValue,
  labelTex,
  mathTex,
  textCode,
  typedText,
  valueTex,
} from './circuit-text'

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

const INDENT = '    '
const LINE_WIDTH = 76

const number = (value: number) => String(Math.round(value * 100) / 100 + 0)
const at = ({ x, y }: Point) => `(${number(x)},${number(y)})`

// Braces keep commas and brackets (but not a thin space, \,) from ending it
const option = (key: string, text: string) =>
  `${key}=${/[,=[\]]/.test(text.replace(/\\./g, '')) ? `{${text}}` : text}`

// ~ draws the arrow or the signs without a name
const quantityCode = ({ text }: Quantity) =>
  text.trim() ? textCode(mathTex(text)) : '~'

function lineOptions(part: LinePart) {
  const spec = LINE_SPECS[part.kind]
  const left = part.side === 'left'
  const options = [spec.code]
  const label = labelTex(part.label)
  const value = valueTex(part.value)
  const labelKey = left ? 'l' : 'l_'
  const voltage = spec.voltage ? part.voltage : null
  if (part.kind !== 'wire') {
    if (voltage) {
      const both = [label, value].filter(Boolean).join(' = ')
      if (both) options.push(option(labelKey, textCode(both)))
    } else {
      if (label) options.push(option(labelKey, textCode(label)))
      if (value) options.push(option(left ? 'a' : 'a^', textCode(value)))
    }
  }
  if (voltage) {
    const side = left ? '_' : '^'
    const key = voltage.reversed
      ? `v${side}<`
      : left && !spec.source
        ? 'v'
        : `v${side}`
    options.push(option(key, quantityCode(voltage)))
  }
  if (part.current) {
    // on the side of the label, away from the voltage
    const side = left ? '^' : '_'
    const key = part.current.reversed
      ? `i${side}<`
      : spec.source
        ? `i${side}>`
        : left
          ? 'i'
          : 'i_'
    options.push(option(key, quantityCode(part.current)))
  }
  return options
}

/** The same part drawn from its other end */
const reversed = (part: LinePart): LinePart => ({
  ...part,
  a: part.b,
  b: part.a,
  side: part.side === 'left' ? 'right' : 'left',
})

const canReverse = (part: LinePart) =>
  !LINE_SPECS[part.kind].polar && !part.voltage && !part.current

/**
 * Joins parts that follow each other into paths. Every step takes the first
 * part that fits, so the order in the code gives the same paths again.
 */
export function joinParts(parts: LinePart[]): LinePart[][] {
  const left = [...parts]
  const take = (end: Point, side: 'a' | 'b') => {
    const other = side === 'a' ? 'b' : 'a'
    const index = left.findIndex(
      part =>
        samePoint(part[side], end) ||
        (canReverse(part) && samePoint(part[other], end))
    )
    if (index === -1) return null
    const [part] = left.splice(index, 1)
    return samePoint(part[side], end) ? part : reversed(part)
  }
  const paths: LinePart[][] = []
  while (left.length > 0) {
    const path = [left.shift()!]
    let next: LinePart | null
    while ((next = take(path[path.length - 1].b, 'a'))) path.push(next)
    while ((next = take(path[0].a, 'b'))) path.unshift(next)
    paths.push(path)
  }
  return paths
}

function pathLines(path: LinePart[]) {
  const steps = path.map(part =>
    part.kind === 'wire' && !part.current
      ? `-- ${at(part.b)}`
      : `to[${lineOptions(part).join(', ')}] ${at(part.b)}`
  )
  const lines = [`\\draw ${at(path[0].a)}`]
  for (const step of steps) {
    const last = lines.length - 1
    if (lines[last].length + step.length + 2 <= LINE_WIDTH) {
      lines[last] += ` ${step}`
    } else {
      lines.push(INDENT + step)
    }
  }
  lines[lines.length - 1] += ';'
  return lines
}

function nodeOptions(part: NodePart) {
  const options = [NODE_SPECS[part.kind].code]
  if (part.rotation) options.push(`rotate=${part.rotation}`)
  if (part.flip) {
    options.push(part.kind === 'op-amp' ? 'noinv input up' : 'yscale=-1')
  }
  return options.join(', ')
}

function deviceLines(part: NodePart, name: string) {
  const { pins } = NODE_SPECS[part.kind]
  const lines = [`\\node[${nodeOptions(part)}] (${name}) at ${at(part.at)} {};`]
  const label = labelTex(part.label)
  if (label) {
    const place =
      part.kind === 'op-amp' ? '' : `[${transistorPlace(part.rotation)}]`
    lines.push(`\\node${place} at (${name}) {${textCode(label)}};`)
  }
  const leads = pinsOf(part).map(
    (pin, i) => `(${name}.${pins[i].name}) -- ${at(pin)}`
  )
  lines.push(`\\draw ${leads.join(' ')};`)
  return lines
}

function pointNode(part: NodePart) {
  const label = part.kind === 'ground' ? '' : labelTex(part.label)
  return (
    `${at(part.at)} node[${nodeOptions(part)}]{}` +
    (label ? ` node[${part.place}]{${textCode(label)}}` : '')
  )
}

/** The lines of the circuitikz environment */
function pictureLines(circuit: Circuit) {
  const { parts, style } = circuit
  const lines = joinParts(parts.filter(isLine)).flatMap(pathLines)
  const nodes = parts.filter((part): part is NodePart => !isLine(part))
  const counts: Record<string, number> = {}
  for (const part of nodes.filter(({ kind }) => isDevice(kind))) {
    const { prefix } = NODE_SPECS[part.kind]
    counts[prefix] = (counts[prefix] ?? 0) + 1
    lines.push(...deviceLines(part, prefix + counts[prefix]))
  }
  // the dots and terminals come last, on top of the wires
  const written = (kind: NodeKind) => nodes.filter(part => part.kind === kind)
  const dots = [
    ...automaticDots(circuit).map(point => ({
      point,
      code: `${at(point)} node[circ]{}`,
    })),
    ...written('dot').map(part => ({ point: part.at, code: pointNode(part) })),
  ].sort((p, q) => p.point.x - q.point.x || p.point.y - q.point.y)
  const points = [
    ...written('ground').map(pointNode),
    ...dots.map(({ code }) => code),
    ...written('terminal').map(pointNode),
  ]
  if (points.length > 0) {
    let line = '\\draw'
    for (const point of points) {
      if (line.length + point.length + 2 > LINE_WIDTH) {
        lines.push(line)
        line = INDENT + point
      } else {
        line += ` ${point}`
      }
    }
    lines.push(`${line};`)
  }
  return [
    `\\begin{circuitikz}[${style}]`,
    ...lines.map(line => INDENT + line),
    '\\end{circuitikz}',
  ]
}

/** What is wrong with a circuit, as a part of a translation key, or null */
export function circuitProblem({ parts }: Circuit): 'empty' | 'text' | null {
  if (parts.length === 0) return 'empty'
  const texts = parts.flatMap(part =>
    isLine(part)
      ? [part.label, part.value, part.voltage?.text, part.current?.text]
      : [part.label]
  )
  return texts.some(text => text && isInvalidText(text)) ? 'text' : null
}

/** Moves the circuit so that its lowest and leftmost points are on 0 */
export function atOrigin(parts: Part[]): Part[] {
  const points = parts.flatMap(pinsOf)
  const dx = -Math.floor(Math.min(...points.map(({ x }) => x)) + 0.001)
  const dy = -Math.floor(Math.min(...points.map(({ y }) => y)) + 0.001)
  return shiftParts(parts, dx, dy)
}

export function shiftParts(parts: Part[], dx: number, dy: number): Part[] {
  const move = ({ x, y }: Point) => ({ x: x + dx, y: y + dy })
  return parts.map(part =>
    isLine(part)
      ? { ...part, a: move(part.a), b: move(part.b) }
      : { ...part, at: move(part.at) }
  )
}

export const isLabelName = (label: string) => /^[A-Za-z0-9:._-]*$/.test(label)

/** The code of a circuit without a problem, with what goes around it */
export const circuitCode = (circuit: Circuit, frame: Frame) =>
  writeCode({ ...circuit, parts: atOrigin(circuit.parts) }, frame)

function writeCode(circuit: Circuit, frame: Frame): string {
  const picture = pictureLines(circuit)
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

// ---------------------------------------------------------------- reading

const KIND_BY_CODE = new Map(
  (Object.keys(LINE_SPECS) as LineKind[]).map(kind => [
    LINE_SPECS[kind].code.replaceAll(' ', ''),
    kind,
  ])
)
const NODE_BY_CODE = new Map(
  (Object.keys(NODE_SPECS) as NodeKind[]).map(kind => [
    NODE_SPECS[kind].code.split(',')[0],
    kind,
  ])
)

class Unreadable extends Error {}

/** Reads one picture piece by piece */
class Reader {
  at = 0
  constructor(readonly text: string) {
    this.space()
  }

  space() {
    while (/\s/.test(this.text[this.at] ?? '')) this.at++
  }

  end() {
    return this.at >= this.text.length
  }

  tryTake(expected: string) {
    if (!this.text.startsWith(expected, this.at)) return false
    this.at += expected.length
    this.space()
    return true
  }

  take(expected: string) {
    if (!this.tryTake(expected)) throw new Unreadable()
  }

  /** The text up to the bracket that closes the one just before */
  until(close: string) {
    const start = this.at
    let depth = 0
    for (; this.at < this.text.length; this.at++) {
      const ch = this.text[this.at]
      if (ch === '\\') this.at++
      else if (depth === 0 && ch === close) {
        const inside = this.text.slice(start, this.at)
        this.at++
        this.space()
        return inside.trim()
      } else if (ch === '{') depth++
      else if (ch === '}') depth--
    }
    throw new Unreadable()
  }

  point(): Point {
    this.take('(')
    const numbers = this.until(')').split(',').map(Number)
    if (numbers.length !== 2 || numbers.some(value => !(Math.abs(value) < 200)))
      throw new Unreadable()
    return { x: numbers[0], y: numbers[1] }
  }
}

function splitOptions(options: string) {
  const parts = ['']
  let depth = 0
  for (let i = 0; i < options.length; i++) {
    const ch = options[i]
    if (ch === '\\') {
      parts[parts.length - 1] += options.slice(i, i + 2)
      i++
      continue
    }
    if (ch === '{') depth++
    if (ch === '}') depth--
    if (ch === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += ch
  }
  return parts.map(part => part.trim()).filter(Boolean)
}

/** The math in "$...$", or words without dollar signs as they are */
function readText(code: string) {
  let text = code.trim()
  if (text === '~') return ''
  if (/^\{.*\}$/s.test(text)) text = text.slice(1, -1).trim()
  const math = /^\$(.*)\$$/s.exec(text)
  return typedText(math ? math[1].trim() : text)
}

// The label and the value in "R_1 = 10 k\Omega"
function splitJoined(text: string): { label: string; value: string } {
  let depth = 0
  let equals = -1
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}') depth--
    if (depth === 0 && text.startsWith(' = ', i)) equals = i
  }
  if (equals === -1) {
    return isValue(text)
      ? { label: '', value: text }
      : { label: text, value: '' }
  }
  return {
    label: typedText(text.slice(0, equals)),
    value: typedText(text.slice(equals + 3)),
  }
}

function readLine(code: string, a: Point, b: Point): LinePart {
  const options = splitOptions(code)
  const values = new Map<string, string>()
  const names: string[] = []
  for (const entry of options) {
    const [, key, value] = /^([^=]*?)\s*=\s*(.*)$/s.exec(entry) ?? []
    if (key === undefined || key === 't') names.push(entry.replace(/\s/g, ''))
    else values.set(key, value)
  }
  const kind = KIND_BY_CODE.get(names.join(','))
  if (!kind) throw new Unreadable()
  const get = (...keys: string[]) => {
    const key = keys.find(key => values.has(key))
    return key === undefined ? null : { key, text: readText(values.get(key)!) }
  }
  const label = get('l', 'l_')
  const value = get('a', 'a^')
  const voltage = get('v', 'v_', 'v^', 'v_<', 'v^<')
  const current = get('i', 'i_', 'i^>', 'i_>', 'i^<', 'i_<')
  const right =
    label?.key === 'l_' ||
    value?.key === 'a^' ||
    Boolean(voltage?.key.startsWith('v^')) ||
    Boolean(current?.key.startsWith('i_'))
  const joined = voltage && label ? splitJoined(label.text) : null
  return {
    id: 0,
    kind,
    a,
    b,
    label: joined?.label ?? label?.text ?? '',
    value: joined?.value ?? value?.text ?? '',
    side: right ? 'right' : 'left',
    voltage: voltage && {
      text: voltage.text,
      reversed: voltage.key.endsWith('<'),
    },
    current: current && {
      text: current.text,
      reversed: current.key.endsWith('<'),
    },
  }
}

function readNode(code: string, point: Point): NodePart {
  const options = splitOptions(code)
  const kind = NODE_BY_CODE.get(options[0] ?? '')
  if (!kind) throw new Unreadable()
  const rotate = options.find(entry => entry.startsWith('rotate='))
  const rotation = Number(rotate?.slice(7) ?? 0)
  if (![0, 90, 180, 270].includes(rotation)) throw new Unreadable()
  return {
    id: 0,
    kind,
    at: point,
    rotation,
    flip: options.includes('noinv input up') || options.includes('yscale=-1'),
    label: '',
    place: 'above',
  }
}

function readParts(body: string): Part[] {
  const reader = new Reader(body)
  const lines: LinePart[] = []
  const points: NodePart[] = []
  const devices = new Map<string, NodePart>()
  while (!reader.end()) {
    if (reader.tryTake('\\node')) {
      const options = reader.tryTake('[') ? reader.until(']') : ''
      const name = reader.tryTake('(') ? reader.until(')') : null
      reader.take('at')
      if (name) {
        devices.set(name, readNode(options, reader.point()))
        reader.take('{')
        reader.take('}')
      } else {
        reader.take('(')
        const device = devices.get(reader.until(')'))
        if (!device) throw new Unreadable()
        reader.take('{')
        device.label = readText(reader.until('}'))
      }
      reader.take(';')
      continue
    }
    reader.take('\\draw')
    let here: Point | null = null
    while (!reader.tryTake(';')) {
      if (reader.end()) throw new Unreadable()
      const pin = /^\(([A-Z]\d+)\.[a-zA-Z+-]+\)\s*--\s*/.exec(
        reader.text.slice(reader.at)
      )
      if (pin) {
        // a lead of a device; where it ends is checked by writing it again
        reader.at += pin[0].length
        reader.point()
      } else if (reader.tryTake('--')) {
        if (!here) throw new Unreadable()
        const next = reader.point()
        lines.push(readLine('short', here, next))
        here = next
      } else if (reader.tryTake('to[')) {
        if (!here) throw new Unreadable()
        const options = reader.until(']')
        const next = reader.point()
        lines.push(readLine(options, here, next))
        here = next
      } else if (reader.tryTake('node[')) {
        if (!here) throw new Unreadable()
        const options = reader.until(']')
        reader.take('{')
        const text = reader.until('}')
        if (PLACES.includes(options as Place)) {
          const node = points[points.length - 1]
          if (!node || !samePoint(node.at, here)) throw new Unreadable()
          node.label = readText(text)
          node.place = options as Place
        } else if (text === '') {
          points.push(readNode(options, here))
        } else {
          throw new Unreadable()
        }
      } else {
        here = reader.point()
      }
    }
  }
  return [...lines, ...devices.values(), ...points]
}

const withoutSpace = (code: string) => code.replace(/\s+/g, '')

/** The circuit in the lines of a circuitikz environment, or null */
export function readPicture(code: string): Circuit | null {
  const match =
    /^\\begin\{circuitikz\}\s*\[(american|european)\](.*)\\end\{circuitikz\}$/s.exec(
      code.trim()
    )
  if (!match) return null
  try {
    let parts = readParts(match[2])
    if (parts.length === 0) return null
    // dots at every junction are the automatic ones
    const meeting = junctions(parts)
    const isDot = (part: Part, point: Point) =>
      part.kind === 'dot' && !isLine(part) && samePoint(part.at, point)
    const dots = meeting.every(point => parts.some(part => isDot(part, point)))
    if (dots) {
      parts = parts.filter(
        part =>
          isLine(part) ||
          part.label !== '' ||
          !meeting.some(point => isDot(part, point))
      )
    }
    const circuit: Circuit = {
      parts: parts.map((part, i) => ({ ...part, id: i + 1 })),
      style: match[1] as Circuit['style'],
      dots,
    }
    const again = writeCode(circuit, { type: 'kept' })
    return withoutSpace(again) === withoutSpace(code) ? circuit : null
  } catch (error) {
    if (error instanceof Unreadable) return null
    throw error
  }
}

const TEXT_BY_ESCAPE: [RegExp, string][] = [
  [/\\textasciitilde\{\}/g, '~'],
  [/\\textasciicircum\{\}/g, '^'],
  [/\\textless\{\}/g, '<'],
  [/\\textgreater\{\}/g, '>'],
  [/\\textbar\{\}/g, '|'],
  [/\\([{}&#%_$])/g, '$1'],
]

function unescapeCaptionText(part: string) {
  return part
    .split('\\textbackslash{}')
    .map(piece =>
      TEXT_BY_ESCAPE.reduce((text, [from, to]) => text.replace(from, to), piece)
    )
    .join('\\')
}

function readCaption(code: string) {
  return code
    .split(/(?<!\\)\$/)
    .map((part, i) => (i % 2 === 0 ? unescapeCaptionText(part) : part))
    .join('$')
}

export type FoundCircuit = {
  /** What the new code replaces */
  from: number
  to: number
  original: string
  /** Null when the code is not one that this tool can read */
  circuit: Circuit | null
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

/** The circuitikz picture that the cursor is in, with its figure */
export function findCircuit(doc: string, cursor: number): FoundCircuit | null {
  const visible = maskComments(doc)
  const pictures = /\\begin\{circuitikz\}[^]*?\\end\{circuitikz\}/g
  for (const match of visible.matchAll(pictures)) {
    const from = match.index
    const to = from + match[0].length
    const around = findFrame(visible, from, to)
    const inside = cursor >= from && cursor <= to
    if (!inside && !(around && cursor >= around.from && cursor <= around.to)) {
      continue
    }
    const circuit = readPicture(doc.slice(from, to))
    const found = around && {
      ...around,
      original: doc.slice(around.from, around.to),
      circuit,
    }
    // a caption with commands of its own stays as it is
    if (
      found &&
      (!circuit ||
        withoutSpace(writeCode(circuit, found.frame)) ===
          withoutSpace(found.original))
    ) {
      return found
    }
    return {
      from,
      to,
      original: doc.slice(from, to),
      circuit,
      frame: { type: 'kept' },
    }
  }
  return null
}

/** Where `found` is now, after other people's changes; null when it's gone */
export function findAgain(doc: string, found: FoundCircuit) {
  const { from, original } = found
  const at = doc.startsWith(original, from) ? from : doc.indexOf(original)
  if (at === -1) return null
  if (at !== from && doc.indexOf(original, at + 1) !== -1) return null
  return { from: at, to: at + original.length }
}

/** `code` with every line but the first moved in like the line it goes on */
export function indentLike(doc: string, from: number, code: string) {
  const lineStart = doc.lastIndexOf('\n', from - 1) + 1
  const indent = /^[ \t]*/.exec(doc.slice(lineStart, from))![0]
  return code.replaceAll('\n', `\n${indent}`)
}
