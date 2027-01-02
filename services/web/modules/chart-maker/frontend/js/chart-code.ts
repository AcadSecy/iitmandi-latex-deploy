// Writes the LaTeX of a chart from its plan

import { PGFPLOTS_COMPAT } from '../../../insert-plot/frontend/js/plot-code'
import { codeNumber } from '../../../line-fit/frontend/js/lab-numbers'
import {
  codeNeeds,
  labelLatex as withUnit,
  labelName,
} from '../../../line-fit/frontend/js/figure-code'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { Axis, axisOptions, numberOptions } from './axis'
import { Colour, COLOURS, colourCode, Fill, fillCode } from './colours'
import { hasAngles, pgfCode } from './expression'
import type {
  BarPlan,
  BoxPlan,
  CurvePlan,
  CurvesPlan,
  HistogramPlan,
  LegendPlan,
  Names,
  PiePlan,
  Plan,
} from './plan'

const IN = '    '
const LONGEST = 92

export type Texts = {
  title: string
  xlabel: string
  ylabel: string
  caption: string
  label: string
}

/** A percent sign needs no math */
const labelLatex = (text: string) =>
  withUnit(text).replace('$\\mathrm{\\%}$', '\\%')

const number = (value: number) => codeNumber(value, 6)

/** Parts on as few lines as they have room on */
function filledLines(parts: string[], indent: string, separator = ' ') {
  const lines: string[] = []
  for (const part of parts) {
    const last = lines.length - 1
    if (last >= 0 && (lines[last] + separator + part).length <= LONGEST - 12) {
      lines[last] += separator + part
    } else lines.push(indent + part)
  }
  return lines
}

/** \addplot with its points, which go on in the next lines when there are many */
function addplot(options: string[], points: string[], end = ';') {
  const first = `\\addplot[${options.join(', ')}]`
  const all = `coordinates {${points.join(' ')}}${end}`
  if (`${first} ${all}`.length <= LONGEST - 12) return [`${first} ${all}`]
  const start =
    first.length <= LONGEST - 12
      ? [first]
      : ['\\addplot[', ...filledLines(options, IN, ', '), ']'].map(
          (line, i, lines) =>
            i > 0 && i < lines.length - 2 ? `${line},` : line
        )
  if (all.length <= LONGEST - 16) return [...start, `${IN}${all}`]
  return [
    ...start,
    `${IN}coordinates {`,
    ...filledLines(points, IN.repeat(2)),
    `${IN}}${end}`,
  ]
}

const point = (x: number | string, y: number | string) => `(${x}, ${y})`

const coloursOf = (fills: Fill[]) => fills.map(({ colour }) => colour)

function colourLines(used: Colour[]) {
  return [...new Set(used)]
    .filter(colour => colour !== 'black')
    .map(
      colour =>
        `${IN}\\definecolor{${colour}}{RGB}{${COLOURS[colour].join(', ')}}`
    )
}

/** Names for a list of pgfplots: lines are divided by \\ */
const nameList = ({ lines }: Names) =>
  lines.map(lines => `{${lines.map(labelLatex).join('\\\\')}}`)

const places = (count: number) =>
  count > 3
    ? `{1,...,${count}}`
    : `{${Array.from({ length: count }, (_, i) => i + 1).join(', ')}}`

function nameOptions(axis: 'x' | 'y', names: Names) {
  const list = nameList(names)
  const key = `${axis}ticklabels={`
  const isShort = `${key}${list.join(', ')}}`.length <= LONGEST - 12
  const isInLines = names.lines.some(lines => lines.length > 1)
  return [
    `${axis}tick=${places(names.lines.length)}, ${axis}tick style={draw=none}`,
    isShort
      ? `${key}${list.join(', ')}}`
      : [key, ...filledLines(list, IN, ', '), '}']
          .map((line, i, all) =>
            i > 0 && i < all.length - 2 ? `${line},` : line
          )
          .join('\n'),
    ...(names.turned
      ? [`${axis}ticklabel style={rotate=45, anchor=north east}`]
      : isInLines
        ? [
            `${axis}ticklabel style={align=${axis === 'x' ? 'center' : 'right'}}`,
          ]
        : []),
  ]
}

/** How many rows of names stand above the plot */
export const legendRows = (legend: LegendPlan | null) =>
  legend?.place === 'above'
    ? Math.ceil(legend.entries.length / legend.columns)
    : 0

function legendOptions(legend: LegendPlan | null, isArea: boolean) {
  if (!legend) return []
  return [
    ...(legend.place === 'above'
      ? [
          `legend style={at={(0.5, 1.03)}, anchor=south, draw=none, column sep=1mm}`,
          `legend columns=${legend.columns}, legend cell align=left`,
        ]
      : [`legend pos=${legend.place}, legend cell align=left`]),
    ...(isArea ? ['area legend'] : []),
  ]
}

/** The distance of the title from the plot, above the legend, in millimetres */
export const titleShift = (legend: LegendPlan | null) =>
  legendRows(legend) * 5 + (legend?.place === 'above' ? 1 : 0)

const labelOption = (key: string, text: string) => {
  const latex = labelLatex(text)
  return latex ? [`${key}={${latex}}`] : []
}

/** The axis around the plots, with the options that all charts share */
function axisCode(
  plan: Exclude<Plan, PiePlan>,
  texts: Texts,
  axes: [name: 'x' | 'y', axis: Axis][],
  own: string[],
  plots: string[]
) {
  const shift = titleShift(plan.legend)
  const title = labelOption('title', texts.title)
  const options = [
    `width=${number(plan.width)}cm, height=${number(plan.height)}cm, scale only axis`,
    ...(plan.kind === 'curves'
      ? []
      : ['axis x line*=bottom, axis y line*=left']),
    ...title,
    ...(title.length > 0 && shift > 0
      ? [`title style={yshift=${shift}mm}`]
      : []),
    ...labelOption('xlabel', texts.xlabel),
    ...labelOption('ylabel', texts.ylabel),
    ...own,
    ...axes.flatMap(([name, axis]) => axisOptions(name, axis)),
    ...numberOptions(axes),
    ...(plan.grid
      ? [
          plan.kind === 'curves'
            ? 'grid=major, grid style={gray!30}'
            : `${plan.kind === 'bar' && plan.horizontal ? 'x' : 'y'}majorgrids, grid style={gray!30}`,
        ]
      : []),
    ...legendOptions(plan.legend, plan.kind !== 'curves'),
  ]
  return [
    `${IN}\\begin{tikzpicture}`,
    `${IN.repeat(2)}\\begin{axis}[`,
    ...options.flatMap(option =>
      `${option},`.split('\n').map(line => IN.repeat(3) + line)
    ),
    `${IN.repeat(2)}]`,
    ...plots.map(line => IN.repeat(3) + line),
    `${IN.repeat(2)}\\end{axis}`,
    `${IN}\\end{tikzpicture}`,
  ]
}

const OUTLINE = 'draw=black!70'

function bars(plan: BarPlan, texts: Texts) {
  const { horizontal, stacked, names, axis, barWidth, series, decimals } = plan
  const look = plan.inPowers ? 'sci' : 'fixed'
  const [along, across] = horizontal
    ? (['y', 'x'] as const)
    : (['x', 'y'] as const)
  const count = names.lines.length
  const own = [
    `${across}bar${stacked ? ' stacked' : '=0pt'}, bar width=${number(barWidth)}mm`,
    `${along}min=0.5, ${along}max=${count + 0.5}${horizontal ? ', y dir=reverse' : ''}`,
    ...nameOptions(along, names),
    ...(decimals === null
      ? []
      : [
          'nodes near coords',
          // the numbers stay readable on a pattern
          `every node near coord/.append style={font=\\footnotesize,${stacked && series[0].fill.pattern ? ' fill=white, inner sep=1.5pt,' : ''}\n${IN}/pgf/number format/.cd, ${look}, precision=${decimals}, 1000 sep={}}`,
        ]),
  ]
  const plots = series.flatMap(({ name, values, fill }, i) => {
    // the first one on top, as in the legend
    const shift = ((series.length - 1) / 2 - i) * barWidth
    const points = values.flatMap((value, at) => {
      // pgfplots stacks by the place in the list, so that no place may miss
      const shown = value ?? (stacked ? '0' : null)
      if (shown === null) return []
      return [horizontal ? point(shown, at + 1) : point(at + 1, shown)]
    })
    return [
      ...addplot(
        [
          fillCode(fill),
          OUTLINE,
          ...(horizontal && !stacked && series.length > 1
            ? [`bar shift=${number(shift)}mm`]
            : []),
        ],
        points
      ),
      ...(plan.legend ? [`\\addlegendentry{${labelLatex(name)}}`] : []),
    ]
  })
  if (axis.min < 0) {
    plots.push(
      horizontal
        ? `\\draw (axis cs:0, 0.5) -- (axis cs:0, ${count + 0.5});`
        : `\\draw (axis cs:0.5, 0) -- (axis cs:${count + 0.5}, 0);`
    )
  }
  return axisCode(plan, texts, [[across, axis]], own, plots)
}

function histogram(plan: HistogramPlan, texts: Texts) {
  const { classes, heights, curve, x, y, fill } = plan
  const { start, width, counts } = classes
  const edge = (i: number) => codeNumber(start + i * width, 10)
  const marks = [
    `xmin=${edge(0)}, xmax=${edge(counts.length)}`,
    `xtick={${x.ticks.map(tick => codeNumber(tick, 10)).join(', ')}}`,
  ]
  return axisCode(
    plan,
    texts,
    [['y', y]],
    [...marks, ...numberOptions([['x', x]])],
    [
      `% each point: where a class begins, and its height (the last one ends the plot)`,
      ...addplot(
        ['ybar interval', fillCode(fill), OUTLINE],
        [
          ...heights.map((height, i) => point(edge(i), number(height))),
          point(edge(counts.length), 0),
        ]
      ),
      ...(curve
        ? [
            `% the normal curve with the same mean and standard deviation`,
            `\\addplot[black, thick, domain=${edge(0)}:${edge(counts.length)}, samples=61]`,
            `${IN}{${number(curve.top)}*exp(-(x - ${bracketed(curve.mean)})^2/(2*${number(curve.spread)}^2))};`,
          ]
        : []),
    ]
  )
}

const bracketed = (value: number) =>
  value < 0 ? `(${number(value)})` : number(value)

const METHODS = {
  inclusive: 'Quartiles as QUARTILE.INC in Excel works them out',
  halves: 'Quartiles are the medians of the lower and the upper half',
}

function boxes(plan: BoxPlan, texts: Texts) {
  const { names, axis, boxes, method, toEnds } = plan
  const count = boxes.length
  const precise = (value: number) => codeNumber(value, 8)
  return axisCode(
    plan,
    texts,
    [['y', axis]],
    [
      'boxplot/draw direction=y, boxplot/box extend=0.5',
      `xmin=0.5, xmax=${count + 0.5}`,
      ...nameOptions('x', names),
    ],
    [
      `% ${METHODS[method]}.`,
      toEnds
        ? '% The whiskers reach the smallest and the largest reading.'
        : '% The whiskers reach the last reading within 1.5 box heights.',
      ...boxes.flatMap((box, i) => [
        `\\addplot[${fillCode({ ...box.fill, pattern: null })}, draw=black, mark=o,`,
        ...(box.fill.pattern
          ? [
              `${IN}boxplot/every box/.append style={postaction={`,
              `${IN.repeat(2)}pattern=${box.fill.pattern}, pattern color=${box.fill.colour}}},`,
            ]
          : []),
        `${IN}boxplot prepared={draw position=${i + 1},`,
        `${IN.repeat(2)}lower whisker=${precise(box.low)}, lower quartile=${precise(box.q1)}, median=${precise(box.median)},`,
        `${IN.repeat(2)}upper quartile=${precise(box.q3)}, upper whisker=${precise(box.high)}}]`,
        ...addplotEnd(box.far.map(value => point(i + 1, precise(value)))),
      ]),
    ]
  )
}

const addplotEnd = (points: string[]) =>
  points.length === 0
    ? [`${IN}coordinates {};`]
    : [
        `${IN}coordinates {${points[0]}`,
        ...filledLines(points.slice(1), IN.repeat(2)),
      ].map((line, i, all) => (i === all.length - 1 ? `${line}};` : line))

/** Every how many points of a function a mark stands */
export const markEvery = (samples: number) => (samples - 1) / 10

export const MARK_SIZE = 2

function curveOptions(curve: CurvePlan, samples: number) {
  const { colour, line, mark, kind } = curve
  const marks =
    mark === 'none'
      ? []
      : [
          `mark=${mark}`,
          ...(line === 'solid' || line === 'none'
            ? []
            : ['mark options={solid}']),
          ...(kind === 'function' ? [`mark repeat=${markEvery(samples)}`] : []),
        ]
  return [
    colour,
    ...(line === 'none'
      ? ['only marks']
      : ['thick', ...(line === 'solid' ? [] : [line])]),
    ...marks,
  ]
}

function curves(plan: CurvesPlan, texts: Texts) {
  const { x, y, curves, samples, cut, legend } = plan
  const functions = curves.filter(({ kind }) => kind === 'function')
  const angles = curves.some(
    curve => curve.kind === 'function' && hasAngles(curve.expression)
  )
  return axisCode(
    plan,
    texts,
    [
      ['x', x],
      ['y', y],
    ],
    [
      ...(angles ? ['trig format plots=rad'] : []),
      ...(cut && functions.length > 0
        ? [
            `restrict y to domain=${number(cut[0])}:${number(cut[1])}, unbounded coords=jump`,
          ]
        : []),
    ],
    curves.flatMap(curve => {
      const options = curveOptions(curve, samples)
      const entry = legend
        ? [`\\addlegendentry{${labelLatex(curve.name)}}`]
        : []
      if (curve.kind === 'data') {
        return [
          ...addplot(
            options,
            curve.points.map(([x, y]) => point(x, y))
          ),
          ...entry,
        ]
      }
      const domain = `domain=${curve.ends.join(':')}, samples=${samples}`
      const look = options.join(', ')
      const body = `{${pgfCode(curve.expression)}};`
      const whole = `\\addplot[${look}, ${domain}] ${body}`
      if (whole.length <= LONGEST - 12) return [whole, ...entry]
      return [`\\addplot[${look},`, `${IN}${domain}]`, `${IN}${body}`, ...entry]
    })
  )
}

/** The percent of a slice as it is written */
export const shareText = (share: number, decimals: number) =>
  share.toFixed(decimals)

/** How far from the middle pgf-pie writes the number of a slice */
export function numberRadius(share: number, radius: number) {
  const angle = share * 3.6
  return (
    (Math.max(Math.min(((angle - 10) / 110) * -0.3, 0), -0.5) + 0.8) * radius
  )
}

function pie(plan: PiePlan, { title }: Texts) {
  const { slices, radius, decimals, sharesInLegend, legend } = plan
  const hasPatterns = slices.some(({ fill }) => fill.pattern)
  const text = (name: string, share: number) =>
    labelLatex(name) +
    (sharesInLegend ? ` (${shareText(share, decimals)}\\,\\%)` : '')
  const heading = labelLatex(title)
  const head = heading
    ? [`${IN.repeat(2)}\\node at (0, ${number(radius + 0.5)}) {${heading}};`]
    : []
  if (!hasPatterns) {
    return [
      `${IN}\\begin{tikzpicture}`,
      `${IN.repeat(2)}\\pie[radius=${number(radius)}, rotate=90, change direction, text=legend,${sharesInLegend ? ' hide number,' : ''}${legend ? '' : ' hide label,'}`,
      ...`color={${slices.map(({ fill }) => colourCode(fill.colour, fill.strength)).join(', ')}}]{`
        .split(/(?<=,) (?=chartgreen|chartpurple)/)
        .map(line => IN.repeat(3) + line),
      ...slices.map(
        ({ name, share }, i) =>
          `${IN.repeat(3)}${shareText(share, decimals)}/{${text(name, share)}}${i < slices.length - 1 ? ',' : ''}`
      ),
      `${IN.repeat(2)}}`,
      ...head,
      `${IN}\\end{tikzpicture}`,
    ]
  }
  let angle = 90
  const r = number(radius)
  const lines = slices.flatMap(({ share, fill }) => {
    const from = angle
    angle -= share * 3.6
    const middle = (from + angle) / 2
    const shape =
      slices.length === 1
        ? `(0, 0) circle[radius=${r}]`
        : `(0, 0) -- (${number(from)}:${r}) arc[start angle=${number(from)}, end angle=${number(angle)}, radius=${r}] -- cycle`
    return [
      `\\draw[${fillCode(fill)}]`,
      `${IN}${shape};`,
      ...(sharesInLegend
        ? []
        : [
            `\\node[share] at (${number(slices.length === 1 ? 0 : middle)}:${number(slices.length === 1 ? 0 : numberRadius(share, radius))}) {${shareText(share, decimals)}\\%};`,
          ]),
    ]
  })
  const keys = legend
    ? slices.flatMap(({ name, share, fill }, i) => [
        `\\draw[${fillCode(fill)}] (${number(radius + 0.7)}, ${number(legendTop(slices.length) - i * 0.5)})`,
        `${IN}rectangle +(0.3, 0.3) node[right, yshift=-1.5mm] {${text(name, share)}};`,
      ])
    : []
  return [
    `${IN}\\begin{tikzpicture}[share/.style={fill=white, rounded corners, inner sep=2pt}]`,
    ...[...lines, ...keys].map(line => IN.repeat(2) + line),
    ...head,
    `${IN}\\end{tikzpicture}`,
  ]
}

/** Where the first key of the legend beside a pie begins */
export const legendTop = (count: number) => (count - 1) * 0.25 - 0.15

const usedColours = (plan: Plan): Colour[] => {
  switch (plan.kind) {
    case 'bar':
      return coloursOf(plan.series.map(({ fill }) => fill))
    case 'histogram':
      return [plan.fill.colour]
    case 'box':
      return coloursOf(plan.boxes.map(({ fill }) => fill))
    case 'pie':
      return coloursOf(plan.slices.map(({ fill }) => fill))
    case 'curves':
      return plan.curves.map(({ colour }) => colour)
  }
}

export function chartCode(plan: Plan, texts: Texts, setsVersion: boolean) {
  const picture = {
    bar: () => bars(plan as BarPlan, texts),
    histogram: () => histogram(plan as HistogramPlan, texts),
    box: () => boxes(plan as BoxPlan, texts),
    pie: () => pie(plan as PiePlan, texts),
    curves: () => curves(plan as CurvesPlan, texts),
  }[plan.kind]()
  const caption = labelLatex(texts.caption)
  const name = labelName(texts.label)
  return [
    '\\begin{figure}[htbp]',
    `${IN}\\centering`,
    ...(setsVersion && plan.kind !== 'pie'
      ? [`${IN}\\pgfplotsset{compat=${PGFPLOTS_COMPAT}}`]
      : []),
    ...colourLines(usedColours(plan)),
    ...picture,
    ...(caption ? [`${IN}\\caption{${caption}}`] : []),
    // a label needs the number that the caption makes
    ...(caption && name ? [`${IN}\\label{${name}}`] : []),
    '\\end{figure}',
  ].join('\n')
}

/** What the finished code needs in the preamble */
export function chartNeeds(code: string): PreambleNeeds {
  const libraries = [
    ...(code.includes('pattern=') ? ['patterns'] : []),
    ...(code.includes('boxplot') ? ['pgfplots.statistics'] : []),
  ]
  // the math in a label can need more
  const packages = (codeNeeds(code).packages ?? []).filter(
    ({ name }) => code.includes('\\begin{axis}') || !name.includes('pgfplots')
  )
  if (code.includes('\\pie[')) packages.push({ name: 'pgf-pie' })
  return {
    packages:
      code.includes('\\begin{axis}') || code.includes('\\pie[')
        ? packages
        : [
            ...packages,
            { name: 'tikz', alternatives: ['pgfplots', 'pgf-pie'] },
          ],
    ...(libraries.length > 0 ? { tikzLibraries: libraries } : {}),
  }
}

/** The lines that a main file needs, to show them */
export function preambleLines({ packages = [], tikzLibraries }: PreambleNeeds) {
  return [
    ...packages.map(({ name }) => `\\usepackage{${name}}`),
    ...(tikzLibraries ? [`\\usetikzlibrary{${tikzLibraries.join(', ')}}`] : []),
  ].join('\n')
}
