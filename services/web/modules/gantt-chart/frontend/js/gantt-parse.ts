import { inLiteralBlock } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import { maskComments } from '../../../page-setup/frontend/js/preamble'
import {
  GanttChart,
  ganttCode,
  MAX_COLUMNS,
  MAX_ROWS,
  MIN_COLUMNS,
  MONTHS,
  Row,
  Scale,
  STYLES,
} from './gantt-code'

const UNESCAPES: [RegExp, string][] = [
  [/\\text(asciitilde|asciicircum|less|greater|bar)\{\}/g, ''],
  [/\\([{}$&#%_])/g, '$1'],
]
const NAMED: Record<string, string> = {
  asciitilde: '~',
  asciicircum: '^',
  less: '<',
  greater: '>',
  bar: '|',
}

// Text that escapeLabel wrote, back as it was typed
function unescapeText(text: string) {
  return text
    .split('\\textbackslash{}')
    .map(part =>
      part
        .replace(UNESCAPES[0][0], (_, name: string) => NAMED[name])
        .replace(UNESCAPES[1][0], UNESCAPES[1][1])
    )
    .join('\\')
}

export function unescapeLabel(code: string) {
  // odd parts are the math between two dollar signs
  return code
    .split(/(?<!\\)\$/)
    .map((part, i) => (i % 2 === 0 ? unescapeText(part) : part))
    .join('$')
}

/** Reads {...} at `at`; the text inside and where it ends */
function braceGroup(text: string, at: number) {
  if (text[at] !== '{') return null
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) {
      return { inside: text.slice(at + 1, i), end: i + 1 }
    }
  }
  return null
}

const tidyLines = (text: string) =>
  text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)

// The colours and the option list only say how the chart looks
function withoutLook(lines: string[]) {
  const open = lines.indexOf('\\begin{ganttchart}[')
  const close = lines.findIndex((line, i) => i > open && /^\]\{/.test(line))
  if (open === -1 || close === -1) return null
  return {
    look: [
      ...lines.filter(line => line.startsWith('\\definecolor{gantt')),
      ...lines.slice(open + 1, close),
    ].join('\n'),
    body: [...lines.slice(0, open + 1), ...lines.slice(close)].filter(
      line => !line.startsWith('\\definecolor{gantt')
    ),
  }
}

type Header = Pick<GanttChart, 'scale' | 'startYear' | 'startPart'>

function readHeader(top: string, bottom: string, now: Date): Header | null {
  const plain = (scale: Scale): Header => ({
    scale,
    startYear: now.getFullYear(),
    startPart: scale === 'quarters' ? 1 : now.getMonth() + 1,
  })
  if (top.startsWith('\\gantttitle{Week}')) return plain('weeks')
  if (top.startsWith('\\gantttitle{Semester}')) return plain('semesters')

  // years of the same length stand in one list
  const list = /^\\gantttitlelist\{([\d,']+)\}\{(\d+)\}/.exec(top)
  const cells = list
    ? list[1].split(',').map(year => `{${year}}{${list[2]}}`)
    : [top]
  const years = [...cells.join('').matchAll(/\{('?)(\d*)\}\{(\d+)\}/g)]
  const full = years.findIndex(([, short, digits]) => !short && digits !== '')
  const at =
    full !== -1 ? full : years.findIndex(([, , digits]) => digits !== '')
  if (at === -1) return null
  const [, short, digits] = years[at]
  const startYear = Number(digits) + (short ? 2000 : 0) - at
  const first = /\{(\w+)/.exec(bottom)?.[1] ?? ''
  if (/^Q?[1-4]$/.test(first)) {
    const startPart = Number(first.slice(-1))
    return { scale: 'quarters', startYear, startPart }
  }
  const month = MONTHS.indexOf(first)
  // with single letters the first year's length tells the month
  const startPart = month !== -1 ? month + 1 : 13 - Number(years[0][3])
  return { scale: 'months', startYear, startPart }
}

/**
 * Reads back a chart that ganttCode wrote. Null when anything but its look
 * was changed in a way that the dialog cannot show, so that nothing the
 * author wrote gets lost. `lookChanged`: colours or sizes were edited by hand.
 */
export function parseGantt(
  code: string,
  now = new Date()
): { chart: GanttChart; lookChanged: boolean } | null {
  const lines = tidyLines(code)
  const parts = withoutLook(lines)
  if (!parts) return null
  const { body, look } = parts
  const open = /^\\begin\{(center|figure\*?)\}(\[[a-zA-Z!]*\])?$/.exec(body[0])
  if (!open) return null
  const at = body.indexOf('\\begin{ganttchart}[')
  const size = /^\]\{1\}\{(\d{1,2})\}$/.exec(body[at + 1])
  const end = body.indexOf('\\end{ganttchart}')
  if (!size || end < at + 5) return null
  const columns = Number(size[1])
  const header = readHeader(body[at + 2], body[at + 3], now)
  if (
    !header ||
    columns < MIN_COLUMNS ||
    columns > MAX_COLUMNS[header.scale] ||
    header.startPart < 1
  ) {
    return null
  }

  const rows: Row[] = []
  const ids = new Map<string, number>()
  let showProgress = false
  for (const line of body.slice(at + 4, end)) {
    const element = /^\\gantt(bar|group|milestone)(?:\[([^\]]*)\])?/.exec(line)
    if (element) {
      const [start, kind, options = ''] = element
      const name = braceGroup(line, start.length)
      const place =
        name && /^\{(\d+)\}(?:\{(\d+)\})?/.exec(line.slice(name.end))
      if (!name || !place) return null
      const id = rows.length + 1
      const node = /name=(t\d+)/.exec(options)?.[1]
      if (node) ids.set(node, id)
      const progress = /progress=(\d+)/.exec(options)?.[1]
      if (progress !== undefined) showProgress = true
      const from = Number(place[1])
      const to = Number(place[2] ?? place[1])
      if (from < 1 || to < from || to > columns) return null
      rows.push({
        id,
        kind: kind === 'bar' ? 'task' : (kind as Row['kind']),
        name: unescapeLabel(name.inside),
        start: from,
        end: to,
        progress: Math.min(100, Number(progress ?? 0)),
        after: null,
      })
      continue
    }
    const link =
      /^\\ganttlink\{(t\d+)\}\{(t\d+)\}$/.exec(line) ??
      /^\\draw\[\/pgfgantt\/link\] \((t\d+)\.[a-z ]+\) (?:--|\|-) \((t\d+)\.[a-z ]+\);$/.exec(
        line
      )
    const source = link && ids.get(link[1])
    const target = link && rows.find(({ id }) => id === ids.get(link[2]))
    if (!source || !target) return null
    target.after = source
  }
  if (rows.length === 0 || rows.length > MAX_ROWS) return null

  const after = body.slice(end + 1)
  const captionLine = after.find(line => line.startsWith('\\caption{'))
  const caption = captionLine && braceGroup(captionLine, '\\caption'.length)
  const label = after
    .map(line => /^\\label\{([^{}]*)\}$/.exec(line)?.[1])
    .find(Boolean)

  const color = /ganttcolor\}\{HTML\}\{(\w+)\}/.exec(look)?.[1]
  const chart: GanttChart = {
    ...header,
    columns,
    rows,
    style: (STYLES.find(style => style.color === color) ?? STYLES[0]).id,
    showProgress,
    compact: look.includes('y unit title=0.4cm'),
    float: open[1] === 'center' ? null : open[1] + (open[2] ?? ''),
    caption: caption ? unescapeLabel(caption.inside) : '',
    label: label ?? '',
  }
  const again = withoutLook(tidyLines(ganttCode(chart)!))!
  if (again.body.join('\n') !== body.join('\n')) return null
  return { chart, lookChanged: again.look !== look }
}

/** The chart, with what is around it, that holds the cursor */
export function chartAt(doc: string, cursor: number) {
  const text = maskComments(doc)
  const wrappers = /\\begin\{(figure\*?|center|ganttchart)\}/g
  for (const match of text.matchAll(wrappers)) {
    if (match.index > cursor) break
    const close = `\\end{${match[1]}}`
    const found = text.indexOf(close, match.index)
    if (found === -1) continue
    const to = found + close.length
    if (cursor > to) continue
    if (inLiteralBlock(doc, match.index)) continue
    const code = doc.slice(match.index, to)
    if (code.includes('\\begin{ganttchart}')) {
      return { from: match.index, to, code }
    }
  }
  return null
}
