// Writes the LaTeX of a line fit: a pgfplots figure with the readings in a
// table, and a sentence or a table with the results.
import {
  escapeLabel,
  escapeText,
  PGFPLOTS_COMPAT,
} from '../../../insert-plot/frontend/js/plot-code'
import { hasPackage } from '../../../page-setup/frontend/js/preamble'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { Fit, Model, valueAt } from './fit'
import {
  codeNumber,
  Digits,
  labNumber,
  latexNumber,
  plainNumber,
  rSquaredText,
} from './lab-numbers'
import {
  commonExponent,
  fewTicks,
  isHidden,
  linearTicks,
  logTicks,
  roomyLogRange,
  roomyRange,
} from './ticks'
import type { CleanReading } from './table-reading'
import { dividedBy, parseHeading, Unit, unitLatex, unitText } from './units'

const IN = '    '

const GREEK: Record<string, string> = {
  α: 'alpha',
  β: 'beta',
  γ: 'gamma',
  δ: 'delta',
  ε: 'varepsilon',
  ζ: 'zeta',
  η: 'eta',
  θ: 'theta',
  κ: 'kappa',
  λ: 'lambda',
  μ: 'mu',
  µ: 'mu',
  ν: 'nu',
  ξ: 'xi',
  π: 'pi',
  ρ: 'rho',
  σ: 'sigma',
  τ: 'tau',
  φ: 'varphi',
  χ: 'chi',
  ψ: 'psi',
  ω: 'omega',
  Γ: 'Gamma',
  Δ: 'Delta',
  Θ: 'Theta',
  Λ: 'Lambda',
  Π: 'Pi',
  Σ: 'Sigma',
  Φ: 'Phi',
  Ψ: 'Psi',
  Ω: 'Omega',
  '\u2126': 'Omega',
  '°': 'circ',
  '×': 'times',
  '±': 'pm',
  '·': 'cdot',
  '−': '-',
  '√': 'surd',
  '∝': 'propto',
}
const UNUSUAL = new RegExp(
  `\\^\\{?(-?\\w+)\\}?|([⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)|(?<=(?:^|[^\\p{L}])\\p{L})_(\\w)(?!\\w)|([${Object.keys(GREEK).join('')}])`,
  'gu'
)

/** Text with x^2, Ω and the like as math, so that every font has them */
function textWithSigns(text: string) {
  let result = ''
  let end = 0
  for (const match of text.matchAll(UNUSUAL)) {
    const [whole, power, raised, index, sign] = match
    result += escapeText(text.slice(end, match.index))
    if (power) result += `$^{${power.replace(/_/g, '')}}$`
    else if (raised) {
      const digits = raised
        .replace(/⁻/g, '-')
        .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, d => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d)))
      result += `$^{${digits}}$`
    } else if (index) result += `$_{${index}}$`
    else if (sign === '°') result += '$^{\\circ}$'
    else if (sign === '−') result += '$-$'
    else result += `$\\${GREEK[sign]}$`
    end = match.index + whole.length
  }
  return result + escapeText(text.slice(end))
}

/** A label as typed, as LaTeX: $...$ stays math, and a unit is upright */
export function labelLatex(text: string) {
  const plain = text.replace(/\s+/g, ' ').trim()
  const parts = plain.split('$')
  if (parts.length > 1) {
    // an odd number of dollar signs: they are all text
    if (parts.length % 2 === 0) return escapeLabel(plain)
    return parts
      .map((part, i) =>
        i % 2 === 0 ? textWithSigns(part) : escapeLabel(`$${part}$`)
      )
      .join('')
  }
  const { name, unit } = parseHeading(plain)
  if (!unit || unit.length === 0) return textWithSigns(plain)
  const latex = unitLatex(unit)
  const inText = /[\\^]/.test(latex.slice('\\mathrm'.length))
    ? `$${latex}$`
    : unitText(unit)
  return `${textWithSigns(name)}${name ? ' ' : ''}(${inText})`
}

export const labelName = (text: string) =>
  text
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w:.-]/g, '')

export type ResultUnits = { slope: Unit | null; intercept: Unit | null }

/** The units of the results, as far as the headings tell them */
export function resultUnits(
  model: Model,
  xHeading: string,
  yHeading: string
): ResultUnits {
  const x = parseHeading(xHeading).unit
  const y = parseHeading(yHeading).unit
  switch (model) {
    case 'line':
    case 'origin':
      return { slope: x && y && dividedBy(y, x), intercept: y }
    case 'exponential':
      return { slope: x && dividedBy([], x), intercept: y }
    case 'power':
      // the unit of a has the power n in it
      return { slope: null, intercept: null }
  }
}

export type FigureInput = {
  readings: CleanReading[]
  fit: Fit
  xlabel: string
  ylabel: string
  /** Names in the legend; null for none */
  legend: { points: string; line: string } | null
  /** The label of a second plot with the distances from the line */
  residuals: string | null
  logAxes: boolean
  /** Whether the line is drawn as far as x = 0 */
  toZero: boolean
  caption: string
  label: string
  /** Whether the figure says which version of pgfplots it was made for */
  setsVersion: boolean
}

/** Whether the model is a straight line on logarithmic axes */
export const canHaveLogAxes = (model: Model) =>
  model === 'power' || model === 'exponential'

/** The x between which the line is drawn */
export function lineEnds(
  xs: number[],
  model: Model,
  toZero: boolean
): [number, number] {
  const from = Math.min(...xs)
  const to = Math.max(...xs)
  return toZero && model !== 'power'
    ? [Math.min(0, from), Math.max(0, to)]
    : [from, to]
}

const signed = (value: number) => {
  const text = codeNumber(Math.abs(value))
  return value < 0 ? `- ${text}` : `+ ${text}`
}

/** The fitted line for \addplot, with numbers that TeX can work with */
export function lineFormula(fit: Fit, [from, to]: [number, number]) {
  const b = codeNumber(fit.slope)
  const a = codeNumber(fit.intercept)
  const start = Number(codeNumber(from))
  const atStart = valueAt(fit, start)
  // TeX keeps about five digits: a small difference of two large numbers is
  // lost, so that such a line is counted from its first reading
  if (fit.model === 'line') {
    const span = Math.max(
      Math.abs(fit.slope * (to - from)),
      ...fit.residuals.map(Math.abs)
    )
    if (Math.abs(fit.intercept) > 30 * Math.max(span, Math.abs(atStart))) {
      return `${b}*(x ${signed(-start)}) ${signed(atStart)}`
    }
    return fit.intercept === 0 ? `${b}*x` : `${b}*x ${signed(fit.intercept)}`
  }
  if (fit.model === 'origin') return `${b}*x`
  if (fit.model === 'power') return `${a}*x^${fit.slope < 0 ? `(${b})` : b}`
  return Math.max(Math.abs(fit.slope * from), Math.abs(fit.slope * to)) > 20
    ? `${codeNumber(atStart)}*exp(${b}*(x ${signed(-start)}))`
    : `${a}*exp(${b}*x)`
}

/** The same for x and y that are counted from these values */
function movedFormula({ readings, fit }: FigureInput, x0: number, y0: number) {
  const b = codeNumber(fit.slope)
  if (fit.model === 'exponential') {
    return `${codeNumber(valueAt(fit, x0))}*exp(${b}*x)`
  }
  // by way of a reading: the intercept is far away and would cancel
  const [{ x, y }] = readings
  const atStart =
    Number(y) - y0 - fit.residuals[0] - fit.slope * (Number(x) - x0)
  return `${b}*x ${signed(atStart)}`
}

/** The corner that the line leaves free */
export const legendCorner = (fit: Fit) =>
  (fit.model === 'power' || fit.model === 'exponential'
    ? fit.slope * fit.intercept
    : fit.slope) < 0
    ? 'north east'
    : 'north west'

const ERROR_BAR_KEYS = { ex: 'dx', ey: 'dy' } as const

function dataTable(readings: CleanReading[], columns: [string, string[]][]) {
  const widths = columns.map(([name, cells]) =>
    Math.max(name.length, ...cells.map(cell => cell.length))
  )
  const line = (cells: string[]) =>
    `${IN.repeat(2)}${cells.map((cell, i) => cell.padEnd(widths[i])).join('  ')} \\\\`
  return [
    // the line ends are written out: a slide of beamer loses the others
    `${IN}\\pgfplotstableread[row sep=\\\\]{`,
    line(columns.map(([name]) => name)),
    ...readings.map((_, i) => line(columns.map(([, cells]) => cells[i]))),
    `${IN}}\\readings`,
  ]
}

/** The ends of an axis, to a thousandth of its length */
function rangeNumbers([from, to]: [number, number]) {
  const place = Math.floor(Math.log10(to - from)) - 2
  return [from, to].map(value => {
    const steps = Math.round(value / 10 ** place)
    return codeNumber(Number(`${steps}e${place}`), 12)
  })
}

const powerLatex = (value: number) => {
  const { value: digits, exponent } = plainNumber(value)
  return exponent === 0 ? digits : `$${digits}\\cdot10^{${exponent}}$`
}

/** Marks with their numbers, where pgfplots would write 10^{0.4} */
function logTickOptions(name: 'x' | 'y', range: [number, number]) {
  if (range[1] / range[0] >= 1000) return []
  const ticks = logTicks(range)
  return [
    `${name}tick={${ticks.map(tick => codeNumber(tick)).join(', ')}}`,
    `${name}ticklabels={${ticks.map(powerLatex).join(', ')}}`,
  ]
}

/**
 * The look of the numbers beside the axes where pgfplots would write
 * 2\cdot10^{-2} next to 0.1, or the year 2005 as 2,005
 */
function numberStyle(...axes: number[][]) {
  const ticks = axes.map(values => linearTicks(roomyRange(values), 7))
  const plain = ticks.filter(axis => commonExponent(axis) === 0).flat()
  const isSmall = plain.some(tick => tick !== 0 && Math.abs(tick) < 0.1)
  const isLarge = plain.some(tick => Math.abs(tick) >= 1000)
  if (!isSmall && !isLarge) return []
  const styles = [
    ...(isSmall ? ['fixed', 'precision=4'] : []),
    ...(isLarge ? ['1000 sep={}'] : []),
  ]
  // the last key leads back: pgfplots adds keys of its own for a power of ten
  return [
    `tick label style={/pgf/number format/.cd, ${styles.join(', ')}, /tikz/.cd}`,
  ]
}

/**
 * For values that differ little for their size, such as times in seconds since
 * 1970: pgfplots writes the same number beside each mark, and from about five
 * equal digits on TeX misses the points or stops. So the marks get their
 * numbers here, and such values are counted from `start`.
 */
function closeAxis(name: 'x' | 'y', values: number[], room: number[]) {
  const from = Math.min(...values)
  const span = Math.max(...values) - from
  const most = Math.max(...values.map(Math.abs))
  const isFine = most > 5000 * span
  if (span === 0 || !(isFine || isHidden(linearTicks(roomyRange(values), 7)))) {
    return { start: 0, options: [] }
  }
  const unit = 10 ** Math.ceil(Math.log10(span))
  const base = Number((Math.floor(from / unit) * unit).toPrecision(15))
  const start = isFine ? base : 0
  const range = roomyRange(room.map(value => value - base))
  const marks = name === 'x' ? fewTicks(range) : linearTicks(range, 5)
  const number = (value: number) =>
    Math.abs(value) >= 0.001 || value === 0
      ? String(value)
      : `$${latexNumber(plainNumber(value, 12))}$`
  const whole = (mark: number) => Number((base + mark).toPrecision(15))
  return {
    start,
    options: [
      `${name}tick={${marks.map(mark => codeNumber(whole(mark) - start, 12)).join(', ')}}`,
      `${name}ticklabels={${marks.map(mark => number(whole(mark))).join(', ')}}`,
      `scaled ${name} ticks=false`,
    ],
  }
}

export function figureCode(input: FigureInput) {
  const { readings, fit, legend, residuals, toZero } = input
  const xs = readings.map(({ x }) => Number(x))
  const ys = readings.map(({ y }) => Number(y))
  const errors = (['ex', 'ey'] as const).filter(key =>
    readings.some(reading => Number(reading[key]) > 0)
  )
  const isLog = input.logAxes && canHaveLogAxes(fit.model)
  const axis = !isLog
    ? 'axis'
    : fit.model === 'power'
      ? 'loglogaxis'
      : 'semilogyaxis'
  const ends = lineEnds(xs, fit.model, toZero)
  // a power law needs x itself, and logarithmic axes have marks of their own
  const isPower = fit.model === 'power'
  const asRead = { start: 0, options: [] }
  const xAxis = isPower ? asRead : closeAxis('x', [...xs, ...ends], xs)
  const yAxis =
    isPower || fit.model === 'exponential' ? asRead : closeAxis('y', ys, ys)
  const isMoved = xAxis.start !== 0 || yAxis.start !== 0
  const moved = (text: string, start: number) => {
    if (start === 0) return text
    const less = Number(text) - start
    // with the decimals of the reading, without the noise of the subtraction
    const decimals = text.split('.')[1]?.length ?? 0
    return codeNumber(
      /e/.test(text) ? less : Number(less.toFixed(decimals)),
      10
    )
  }
  const domain = `domain=${ends
    .map(end => codeNumber(end - xAxis.start))
    .join(':')}`
  const isStraight = isLog || fit.model === 'line' || fit.model === 'origin'
  const samples = isStraight ? 2 : 60
  const marks = `only marks, mark=*, mark size=${readings.length > 60 ? 1 : 1.6}pt, blue`

  const columns: [string, string[]][] = [
    ['x', readings.map(({ x }) => moved(x, xAxis.start))],
    ['y', readings.map(({ y }) => moved(y, yAxis.start))],
    ...errors.map((key): [string, string[]] => [
      ERROR_BAR_KEYS[key],
      readings.map(reading => reading[key] ?? '0'),
    ]),
  ]
  if (residuals !== null) {
    columns.push(['r', fit.residuals.map(r => codeNumber(r, 4))])
  }

  const plot = (y: 'y' | 'r') => {
    const bars = errors.map(key => `${key[1]} dir=both, ${key[1]} explicit`)
    const named = errors.map(key => `, ${key[1]} error=${ERROR_BAR_KEYS[key]}`)
    return errors.length === 0
      ? [`\\addplot[${marks}]`, `${IN}table[x=x, y=${y}] {\\readings};`]
      : [
          `\\addplot[${marks},`,
          `${IN}error bars/.cd, ${bars.join(', ')}]`,
          `${IN}table[x=x, y=${y}${named.join('')}] {\\readings};`,
        ]
  }
  const axisCode = (name: string, options: string[], body: string[]) => [
    `${IN.repeat(2)}\\begin{${name}}[`,
    ...options.map(option => `${IN.repeat(3)}${option},`),
    `${IN.repeat(2)}]`,
    ...body.map(line => `${IN.repeat(3)}${line}`),
    `${IN.repeat(2)}\\end{${name}}`,
  ]
  const label = (key: string, text: string) => {
    const latex = labelLatex(text)
    return latex ? [`${key}={${latex}}`] : []
  }

  const isLogX = isLog && fit.model === 'power'
  const reach = (values: number[], key: 'ex' | 'ey') =>
    values.flatMap((value, i) => [
      value - Number(readings[i][key] ?? 0),
      value + Number(readings[i][key] ?? 0),
    ])
  const size = (height: string) => {
    if (residuals === null) return []
    const range = rangeNumbers(
      isLogX
        ? roomyLogRange(xs)
        : roomyRange(
            [...reach(xs, 'ex'), ...ends].map(value => value - xAxis.start)
          )
    )
    return [
      `width=7cm, height=${height}, scale only axis`,
      `xmin=${range[0]}, xmax=${range[1]}`,
    ]
  }
  const xTicks = isLogX ? logTickOptions('x', roomyLogRange(xs)) : xAxis.options
  const yTicks = isLog ? logTickOptions('y', roomyLogRange(ys)) : yAxis.options
  const farthest = Math.max(...reach(fit.residuals, 'ey').map(Math.abs))

  const main = axisCode(
    axis,
    [
      ...(residuals === null
        ? [...label('xlabel', input.xlabel), ...xTicks]
        : [
            'name=fit',
            ...size('4cm'),
            ...xTicks.slice(0, 1),
            'xticklabels={}, xtick scale label code/.code={}',
          ]),
      ...label('ylabel', input.ylabel),
      ...yTicks,
      ...numberStyle(
        ...(xTicks.length || isLogX || residuals !== null ? [] : [xs]),
        ...(yTicks.length || isLog ? [] : [ys])
      ),
      ...(legend ? [`legend pos=${legendCorner(fit)}`] : []),
    ],
    [
      ...plot('y'),
      ...(legend ? [`\\addlegendentry{${labelLatex(legend.points)}}`] : []),
      `\\addplot[red, thick, ${domain}, samples=${samples}]`,
      `${IN}{${isMoved ? movedFormula(input, xAxis.start, yAxis.start) : lineFormula(fit, ends)}};`,
      ...(legend ? [`\\addlegendentry{${labelLatex(legend.line)}}`] : []),
    ]
  )
  const second =
    residuals === null
      ? []
      : axisCode(
          isLogX ? 'semilogxaxis' : 'axis',
          [
            // room for a power of ten above the second plot
            `at={(fit.south west)}, anchor=north west, yshift=-${farthest < 0.15 || farthest > 5000 ? 7 : 4}mm`,
            ...size('1.8cm'),
            ...label('xlabel', input.xlabel),
            ...xTicks,
            ...label('ylabel', residuals),
            ...numberStyle(
              ...(xTicks.length || isLogX ? [] : [xs]),
              reach(fit.residuals, 'ey')
            ),
          ],
          [...plot('r'), `\\addplot[red, thick, ${domain}, samples=2] {0};`]
        )
  const caption = labelLatex(input.caption)
  const name = labelName(input.label)
  return [
    '\\begin{figure}[htbp]',
    `${IN}\\centering`,
    ...(input.setsVersion
      ? [`${IN}\\pgfplotsset{compat=${PGFPLOTS_COMPAT}}`]
      : []),
    ...(xAxis.start ? [`${IN}% x - ${xAxis.start}`] : []),
    ...(yAxis.start ? [`${IN}% y - ${yAxis.start}`] : []),
    ...dataTable(readings, columns),
    `${IN}\\begin{tikzpicture}`,
    ...main,
    ...second,
    `${IN}\\end{tikzpicture}`,
    ...(caption ? [`${IN}\\caption{${caption}}`] : []),
    // a label needs the number that the caption makes
    ...(caption && name ? [`${IN}\\label{${name}}`] : []),
    '\\end{figure}',
  ].join('\n')
}

/** The model as math, with the letters that the results use */
export const MODEL_LATEX: Record<Model, string> = {
  line: 'y = a + bx',
  origin: 'y = bx',
  power: 'y = a x^{n}',
  exponential: 'y = a\\,\\mathrm{e}^{bx}',
}

export type Results = {
  /** In math, without the dollar signs */
  slope: string
  intercept: string | null
  rSquared: string | null
  chiSquared: string | null
}

export function resultsLatex(
  fit: Fit,
  units: ResultUnits,
  digits: Digits
): Results {
  const unit = (of: Unit | null) => (of ? unitLatex(of) : '')
  return {
    slope: latexNumber(
      labNumber(fit.slope, fit.slopeError, digits),
      unit(units.slope)
    ),
    intercept:
      fit.model === 'origin'
        ? null
        : latexNumber(
            labNumber(fit.intercept, fit.interceptError, digits),
            unit(units.intercept)
          ),
    rSquared: fit.rSquared === null ? null : rSquaredText(fit.rSquared),
    chiSquared:
      fit.chiSquared === null || fit.freedom < 1
        ? null
        : latexNumber(plainNumber(fit.chiSquared / fit.freedom, 3)),
  }
}

export type TableWords = {
  caption: string
  quantity: string
  value: string
  slope: string
  intercept: string
  chiSquared: string
  readings: string
}

/** A table of the results; the words are text, without LaTeX in them */
export function resultsTable(
  model: Model,
  results: Results,
  count: number,
  words: TableWords,
  label: string
) {
  const rows = [
    [
      `${escapeText(words.slope)} $${model === 'power' ? 'n' : 'b'}$`,
      `$${results.slope}$`,
    ],
    ...(results.intercept === null
      ? []
      : [[`${escapeText(words.intercept)} $a$`, `$${results.intercept}$`]]),
    ...(results.rSquared === null ? [] : [['$R^2$', `$${results.rSquared}$`]]),
    ...(results.chiSquared === null
      ? []
      : [
          [
            `$\\chi^2$ ${escapeText(words.chiSquared)}`,
            `$${results.chiSquared}$`,
          ],
        ]),
    [escapeText(words.readings), `$${count}$`],
  ]
  return [
    '\\begin{table}[htbp]',
    `${IN}\\centering`,
    `${IN}\\caption{${escapeText(words.caption)} $${MODEL_LATEX[model]}$}`,
    ...(labelName(label) ? [`${IN}\\label{${labelName(label)}}`] : []),
    `${IN}\\begin{tabular}{ll}`,
    `${IN.repeat(2)}\\toprule`,
    `${IN.repeat(2)}${escapeText(words.quantity)} & ${escapeText(words.value)} \\\\`,
    `${IN.repeat(2)}\\midrule`,
    ...rows.map(([name, value]) => `${IN.repeat(2)}${name} & ${value} \\\\`),
    `${IN.repeat(2)}\\bottomrule`,
    `${IN}\\end{tabular}`,
    '\\end{table}',
  ].join('\n')
}

const PGFPLOTS = ['pgfplots', 'pgfplotstable']

// The list of packages has no place for the line below the package. Without it
// pgfplots warns in each compile and draws as its first versions did.
const PGFPLOTS_WITH_VERSION = `pgfplots}\n\\pgfplotsset{compat=${PGFPLOTS_COMPAT}`

/** What the finished code needs in the preamble */
export function codeNeeds(code: string): PreambleNeeds {
  return {
    packages: [
      { name: PGFPLOTS_WITH_VERSION, alternatives: PGFPLOTS },
      ...(code.includes('\\toprule') ? [{ name: 'booktabs' }] : []),
      ...(/\\(?:text|dfrac|tfrac|boldsymbol|mathbb)\b/.test(code)
        ? [{ name: 'amsmath', alternatives: ['mathtools'] }]
        : []),
    ],
  }
}

/** A label that the document does not have yet */
export function freeLabel(doc: string, label: string) {
  const taken = new Set(
    [...doc.matchAll(/\\label\s*\{([^}]*)\}/g)].map(match => match[1].trim())
  )
  let free = label
  for (let i = 2; taken.has(free); i++) free = `${label}-${i}`
  return free
}

/**
 * Whether the figure has to set the version of pgfplots: the preamble loads it
 * without one, or is in another file
 */
export const needsVersion = (doc: string, isMainFile: boolean) =>
  !/^(?:[^%\\]|\\.)*\\pgfplotsset\s*\{[^}%]*\bcompat\b/m.test(doc) &&
  (!isMainFile || hasPackage(doc, PGFPLOTS))
