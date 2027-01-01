import { memo, ReactNode, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { labelParts } from '../../../../line-fit/frontend/js/label-parts'
import { superscript } from '../../../../line-fit/frontend/js/lab-numbers'
import { Axis, placeOn, tickText } from '../axis'
import {
  legendRows,
  legendTop,
  MARK_SIZE,
  markEvery,
  numberRadius,
  shareText,
  Texts,
  titleShift,
} from '../chart-code'
import { cssColour, Fill, Pattern } from '../colours'
import type {
  BarPlan,
  BoxPlan,
  CurveLook,
  CurvesPlan,
  HistogramPlan,
  Line,
  Mark,
  PiePlan,
  Plan,
} from '../plan'
import { textWidth } from '../text-size'

/** Units of the drawing in one centimetre of the printed figure */
const CM = 50

const NAMES: Record<Plan['kind'], string> = {
  bar: 'chart_picture_bar',
  histogram: 'chart_picture_histogram',
  box: 'chart_picture_box',
  pie: 'chart_picture_pie',
  curves: 'chart_picture_curves',
}
const PT = CM / 28.45
const FONT = 10 * PT
const LINE = 12 * PT

function Text({
  children: text,
  ...props
}: { children: string } & React.SVGProps<SVGTextElement>) {
  let back = 0
  const readable = text
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\lfloor ?/g, '⌊')
    .replace(/ ?\\rfloor/g, '⌋')
    .replace(/\\lceil ?/g, '⌈')
    .replace(/ ?\\rceil/g, '⌉')
  return (
    <text {...props}>
      {labelParts(readable).map(({ text, shift }, i) => {
        const dy = shift === 'up' ? -6 : shift === 'down' ? 4 : 0
        const move = dy - back
        back = dy
        return (
          <tspan key={i} dy={move} fontSize={shift ? '72%' : undefined}>
            {text}
          </tspan>
        )
      })}
    </text>
  )
}

const TILE = 3 * PT
const PATTERN_PATHS: Record<Pattern, string> = {
  'north east lines': `M-1 ${TILE + 1}L${TILE + 1} -1M-1 1L1 -1M${TILE - 1} ${TILE + 1}L${TILE + 1} ${TILE - 1}`,
  'north west lines': `M-1 -1L${TILE + 1} ${TILE + 1}M-1 ${TILE - 1}L1 ${TILE + 1}M${TILE - 1} -1L${TILE + 1} 1`,
  'horizontal lines': `M0 ${TILE / 2}H${TILE}`,
  'vertical lines': `M${TILE / 2} 0V${TILE}`,
  grid: `M0 ${TILE / 2}H${TILE}M${TILE / 2} 0V${TILE}`,
  crosshatch: `M-1 ${TILE + 1}L${TILE + 1} -1M-1 -1L${TILE + 1} ${TILE + 1}`,
  dots: '',
  'crosshatch dots': '',
}

const patternId = (id: string, { pattern, colour }: Fill) =>
  `${id}-${pattern?.replace(/ /g, '-')}-${colour}`

/** The patterns that the fills need */
function Patterns({ id, fills }: { id: string; fills: Fill[] }) {
  const needed = new Map(
    fills.filter(fill => fill.pattern).map(fill => [patternId(id, fill), fill])
  )
  return (
    <defs>
      {[...needed].map(([key, { pattern, colour }]) => {
        const path = PATTERN_PATHS[pattern!]
        const ink = cssColour(colour)
        return (
          <pattern
            key={key}
            id={key}
            width={TILE}
            height={TILE}
            patternUnits="userSpaceOnUse"
          >
            {path ? (
              <path d={path} stroke={ink} strokeWidth={0.4 * PT} fill="none" />
            ) : (
              <>
                <circle cx={TILE / 4} cy={TILE / 4} r={0.5 * PT} fill={ink} />
                {pattern === 'crosshatch dots' && (
                  <circle
                    cx={(3 * TILE) / 4}
                    cy={(3 * TILE) / 4}
                    r={0.5 * PT}
                    fill={ink}
                  />
                )}
              </>
            )}
          </pattern>
        )
      })}
    </defs>
  )
}

/** A shape with its colour and, above it, its pattern */
function Filled({
  id,
  fill,
  d,
  outline = cssColour('black', 70),
  weight = 0.4,
  title,
}: {
  id: string
  fill: Fill
  d: string
  outline?: string
  weight?: number
  title?: string
}) {
  return (
    <g>
      {title && <title>{title}</title>}
      <path
        d={d}
        fill={cssColour(fill.colour, fill.strength)}
        stroke={outline}
        strokeWidth={weight * PT}
      />
      {fill.pattern && (
        <path d={d} fill={`url(#${patternId(id, fill)})`} stroke="none" />
      )}
    </g>
  )
}

const box = (x: number, y: number, width: number, height: number) =>
  `M${x} ${y}h${width}v${height}h${-width}z`

const DASHES: Record<Line, string | undefined> = {
  solid: undefined,
  none: undefined,
  dashed: `${3 * PT} ${3 * PT}`,
  dotted: `${0.8 * PT} ${2 * PT}`,
  'dash dot': `${3 * PT} ${2 * PT} ${0.8 * PT} ${2 * PT}`,
}

function MarkAt({
  mark,
  x,
  y,
  ink,
}: {
  mark: Mark
  x: number
  y: number
  ink: string
}) {
  const r = MARK_SIZE * PT
  const isOpen = mark === 'o' || mark === 'square' || mark === 'x'
  const look = {
    fill: isOpen ? 'none' : ink,
    stroke: ink,
    strokeWidth: 0.4 * PT,
  }
  switch (mark) {
    case 'none':
      return null
    case '*':
    case 'o':
      return <circle cx={x} cy={y} r={r} {...look} />
    case 'square*':
    case 'square':
      return <path d={box(x - r, y - r, 2 * r, 2 * r)} {...look} />
    case 'triangle*':
      return (
        <path
          d={`M${x} ${y - r}L${x + 0.87 * r} ${y + r / 2}H${x - 0.87 * r}z`}
          {...look}
        />
      )
    case 'diamond*':
      return (
        <path
          d={`M${x} ${y - r}L${x + 0.75 * r} ${y}L${x} ${y + r}L${x - 0.75 * r} ${y}z`}
          {...look}
        />
      )
    case 'x': {
      const s = 0.71 * r
      return (
        <path
          d={`M${x - s} ${y - s}l${2 * s} ${2 * s}M${x - s} ${y + s}l${2 * s} ${-2 * s}`}
          {...look}
        />
      )
    }
  }
}

type Key = { name: string; fill?: Fill; look?: CurveLook }

const KEY = 0.6 * CM

function LegendKey({ id, fill, look, y }: Key & { id: string; y: number }) {
  if (fill) {
    return <Filled id={id} fill={fill} d={box(0, y - 5, KEY, 10)} />
  }
  if (!look) return null
  const ink = cssColour(look.colour)
  return (
    <>
      {look.line !== 'none' && (
        <path
          d={`M0 ${y}h${KEY}`}
          stroke={ink}
          strokeWidth={0.8 * PT}
          strokeDasharray={DASHES[look.line]}
        />
      )}
      <MarkAt mark={look.mark} x={KEY / 2} y={y} ink={ink} />
    </>
  )
}

/** The names of the series above the plot or in one of its corners */
function Legend({
  id,
  plan,
  keys,
}: {
  id: string
  plan: Exclude<Plan, PiePlan>
  keys: Key[]
}) {
  const { legend } = plan
  if (!legend) return null
  const [width, height] = [plan.width * CM, plan.height * CM]
  const rows = Math.ceil(keys.length / legend.columns)
  const row = 0.45 * CM
  const isAbove = legend.place === 'above'
  const gap = isAbove ? 9 : 3
  const widths = Array.from({ length: legend.columns }, (_, column) =>
    Math.max(
      ...keys
        .filter((_, i) => i % legend.columns === column)
        .map(({ name }) => KEY + 2 * gap + textWidth(name) * CM + gap)
    )
  )
  const whole = widths.reduce((sum, width) => sum + width, 0)
  const [boxWidth, boxHeight] = [whole + 10, rows * row + 8]
  const x = isAbove
    ? (width - whole) / 2
    : legend.place.endsWith('west')
      ? 0.03 * width + 5
      : 0.97 * width - whole - 5
  const y = isAbove
    ? -0.03 * height - rows * row - 4
    : legend.place.startsWith('north')
      ? 0.03 * height + 4
      : 0.97 * height - boxHeight + 4
  return (
    <g transform={`translate(${x} ${y})`}>
      {!isAbove && (
        <path
          d={box(-5, -4, boxWidth, boxHeight)}
          className="chart-legend-box"
        />
      )}
      {keys.map(({ name, fill, look }, i) => {
        const column = i % legend.columns
        const left = widths
          .slice(0, column)
          .reduce((sum, width) => sum + width, 0)
        const middle = (Math.floor(i / legend.columns) + 0.5) * row
        return (
          <g key={i} transform={`translate(${left} 0)`}>
            <LegendKey id={id} name={name} fill={fill} look={look} y={middle} />
            <Text x={KEY + gap} y={middle + FONT * 0.33}>
              {name}
            </Text>
          </g>
        )
      })}
    </g>
  )
}

/** Marks between the powers of ten */
const betweenPowers = ({ min, max }: Axis) => {
  const marks: number[] = []
  for (let power = min; power < max && marks.length < 200; power *= 10) {
    for (let n = 2; n < 10; n++) marks.push(n * power)
  }
  return marks
}

type Side = { axis: Axis } | { names: { lines: string[][]; turned: boolean } }

/** The frame, numbers, names and labels around a plot */
function Frame({
  plan,
  texts,
  below,
  beside,
  keys,
  id,
  children,
}: {
  plan: Exclude<Plan, PiePlan>
  texts: Texts
  below: Side
  beside: Side
  keys: Key[]
  id: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const [width, height] = [plan.width * CM, plan.height * CM]
  const isBox = plan.kind === 'curves'
  const TICK = 0.15 * CM

  const gridX = plan.grid && (isBox || (plan.kind === 'bar' && plan.horizontal))
  const gridY = plan.grid && !(plan.kind === 'bar' && plan.horizontal)

  // ---- below ----
  let underNames = FONT + 9
  let leftOfNames = 0
  let rightOfNames = 0
  if ('names' in below) {
    const { lines, turned } = below.names
    if (turned) {
      const slot = width / lines.length
      const widths = lines.map(([name]) => textWidth(name) * CM)
      underNames = (Math.max(...widths) + FONT) * Math.SQRT1_2 + 8
      leftOfNames = Math.max(
        0,
        ...widths.map((w, i) => (w + FONT) * Math.SQRT1_2 - (i + 0.5) * slot)
      )
    } else {
      underNames = Math.max(...lines.map(l => l.length)) * LINE + 7
    }
  } else {
    rightOfNames = 12
  }

  // ---- beside ----
  const besideWidth =
    'names' in beside
      ? Math.max(
          ...beside.names.lines.flatMap(lines =>
            lines.map(line => textWidth(line) * CM)
          )
        )
      : Math.max(
          ...beside.axis.ticks.map(
            tick => textWidth(tickText(beside.axis, tick)) * CM
          )
        )
  const ylabelX = -besideWidth - 12 - 0.45 * FONT
  const left =
    Math.max(
      besideWidth + 12 + (texts.ylabel.trim() ? 1.3 * FONT : 0),
      leftOfNames
    ) + 4

  const shift = (titleShift(plan.legend) / 10) * CM
  const hasExponent = 'axis' in beside && beside.axis.exponent !== 0
  const legendWidth = plan.legend
    ? Math.max(0, (rowWidth(plan.legend) * CM - width) / 2)
    : 0
  const top =
    (texts.title.trim()
      ? shift + 0.33 * CM + FONT
      : plan.legend?.place === 'above'
        ? legendRows(plan.legend) * 0.45 * CM + 0.03 * height + 4
        : hasExponent
          ? FONT + 8
          : 10) + 4
  const bottom = underNames + (texts.xlabel.trim() ? LINE + 10 : 4)
  const sideRoom = Math.max(rightOfNames, legendWidth, 8)
  const full = Math.max(left, legendWidth)

  const at = (axis: Axis, value: number) => placeOn(axis, value)
  const shownAxis = (side: Side) => ('axis' in side ? side.axis : null)
  const xAxis = shownAxis(below)
  const yAxis = shownAxis(beside)

  return (
    <svg
      className="chart-picture"
      viewBox={`${-full} ${-top} ${full + width + sideRoom} ${top + height + bottom}`}
      style={{ maxWidth: `${(full + width + sideRoom) * 1.12}px` }}
      fontSize={FONT}
      role="img"
      aria-label={t(NAMES[plan.kind])}
      data-testid="chart-picture"
    >
      <defs>
        <clipPath id={`${id}-inside`}>
          <rect width={width} height={height} />
        </clipPath>
      </defs>
      {xAxis?.ticks.map(tick => {
        const x = width * at(xAxis, tick)
        return (
          <g key={`x${tick}`}>
            {gridX && <path className="chart-grid" d={`M${x} 0V${height}`} />}
            <path
              className="chart-tick"
              d={
                isBox
                  ? `M${x} ${height}v${-TICK}M${x} 0v${TICK}`
                  : `M${x} ${height}v${-TICK}`
              }
            />
            <text x={x} y={height + FONT + 4} textAnchor="middle">
              {tickText(xAxis, tick)}
            </text>
          </g>
        )
      })}
      {yAxis?.ticks.map(tick => {
        const y = height - height * at(yAxis, tick)
        return (
          <g key={`y${tick}`}>
            {gridY && <path className="chart-grid" d={`M0 ${y}H${width}`} />}
            <path
              className="chart-tick"
              d={
                isBox
                  ? `M0 ${y}h${TICK}M${width} ${y}h${-TICK}`
                  : `M0 ${y}h${TICK}`
              }
            />
            <text x={-7} y={y + FONT * 0.34} textAnchor="end">
              {tickText(yAxis, tick)}
            </text>
          </g>
        )
      })}
      {xAxis?.isLog &&
        betweenPowers(xAxis).map(value => {
          const x = width * at(xAxis, value)
          return (
            <path
              key={value}
              className="chart-tick"
              d={`M${x} ${height}v-5M${x} 0v5`}
            />
          )
        })}
      {yAxis?.isLog &&
        betweenPowers(yAxis).map(value => {
          const y = height - height * at(yAxis, value)
          return (
            <path
              key={value}
              className="chart-tick"
              d={`M0 ${y}h5M${width} ${y}h-5`}
            />
          )
        })}
      {children}
      <path
        className="chart-frame"
        d={isBox ? box(0, 0, width, height) : `M0 0V${height}H${width}`}
      />
      {'names' in below &&
        below.names.lines.map((lines, i) => {
          const x = ((i + 0.5) * width) / below.names.lines.length
          return below.names.turned ? (
            <Text
              key={i}
              transform={`translate(${x + 3} ${height + FONT * 0.8 + 3}) rotate(-45)`}
              textAnchor="end"
            >
              {lines[0]}
            </Text>
          ) : (
            <g key={i}>
              {lines.map((line, n) => (
                <Text
                  key={n}
                  x={x}
                  y={height + FONT + 3 + n * LINE}
                  textAnchor="middle"
                >
                  {line}
                </Text>
              ))}
            </g>
          )
        })}
      {'names' in beside &&
        beside.names.lines.map((lines, i) => {
          const y = ((i + 0.5) * height) / beside.names.lines.length
          return lines.map((line, n) => (
            <Text
              key={`${i}-${n}`}
              x={-7}
              y={y + FONT * 0.34 + (n - (lines.length - 1) / 2) * LINE}
              textAnchor="end"
            >
              {line}
            </Text>
          ))
        })}
      {yAxis && yAxis.exponent !== 0 && (
        <text x={0} y={-7}>{`·10${superscript(yAxis.exponent)}`}</text>
      )}
      {xAxis && xAxis.exponent !== 0 && (
        <text
          x={width}
          y={height + underNames + LINE - 4}
          textAnchor="end"
        >{`·10${superscript(xAxis.exponent)}`}</text>
      )}
      {texts.title.trim() && (
        <Text x={width / 2} y={-shift - 0.25 * CM} textAnchor="middle">
          {texts.title}
        </Text>
      )}
      {texts.xlabel.trim() && (
        <Text
          x={width / 2}
          y={height + underNames + FONT + 1}
          textAnchor="middle"
        >
          {texts.xlabel}
        </Text>
      )}
      {texts.ylabel.trim() && (
        <Text
          transform={`translate(${ylabelX} ${height / 2}) rotate(-90)`}
          textAnchor="middle"
        >
          {texts.ylabel}
        </Text>
      )}
      <Legend id={id} plan={plan} keys={keys} />
    </svg>
  )
}

function rowWidth(legend: NonNullable<CurvesPlan['legend']>) {
  if (legend.place !== 'above') return 0
  const widths = Array.from({ length: legend.columns }, (_, column) =>
    Math.max(
      ...legend.entries
        .filter((_, i) => i % legend.columns === column)
        .map(name => textWidth(name) + 1.15)
    )
  )
  return widths.reduce((sum, width) => sum + width, 0)
}

const numberText = (value: number, decimals: number, inPowers = false) => {
  const [digits, exponent] = (
    inPowers ? value.toExponential(decimals) : value.toFixed(decimals)
  ).split('e')
  const short = digits.includes('.') ? digits.replace(/\.?0+$/, '') : digits
  const text = (short === '-0' ? '0' : short).replace('-', '−')
  return exponent ? `${text}·10${superscript(Number(exponent))}` : text
}

function Bars({
  plan,
  texts,
  id,
}: {
  plan: BarPlan
  texts: Texts
  id: string
}) {
  const { names, axis, horizontal, stacked, series, decimals } = plan
  const [width, height] = [plan.width * CM, plan.height * CM]
  const along = (horizontal ? height : width) / names.lines.length
  const across = horizontal ? width : height
  const size = (plan.barWidth / 10) * CM
  const reach = (value: number) => across * placeOn(axis, value)
  const sums = names.lines.map(() => 0)
  const isOnPattern = stacked && series[0].fill.pattern !== null
  const SMALL = 8 * PT
  return (
    <Frame
      plan={plan}
      texts={texts}
      id={id}
      below={horizontal ? { axis } : { names }}
      beside={horizontal ? { names } : { axis }}
      keys={series.map(({ name, fill }) => ({ name, fill }))}
    >
      <Patterns id={id} fills={series.map(({ fill }) => fill)} />
      {series.map(({ name, values, fill }, s) => (
        <g key={s}>
          {values.map((text, i) => {
            if (text === null) return null
            const value = Number(text)
            const from = stacked ? sums[i] : 0
            const to = from + value
            if (stacked) sums[i] = to
            const middle =
              (i + 0.5) * along +
              (stacked ? 0 : (s - (series.length - 1) / 2) * size)
            const [low, high] = [
              reach(Math.min(from, to)),
              reach(Math.max(from, to)),
            ]
            const d = horizontal
              ? box(low, middle - size / 2, high - low, size)
              : box(middle - size / 2, height - high, size, high - low)
            const shown = numberText(value, decimals ?? 4, plan.inPowers)
            const [x, y] = horizontal
              ? [
                  stacked ? (low + high) / 2 : value < 0 ? low - 5 : high + 5,
                  middle,
                ]
              : [
                  middle,
                  height -
                    (stacked
                      ? (low + high) / 2
                      : value < 0
                        ? low - 11
                        : high + 11),
                ]
            const wide = textWidth(shown) * 0.8 * CM + 2
            return (
              <g key={i}>
                <Filled
                  id={id}
                  fill={fill}
                  d={d}
                  title={[names.lines[i].join(' '), name, shown]
                    .filter(Boolean)
                    .join(', ')}
                />
                {decimals !== null && (
                  <>
                    {isOnPattern && (
                      <rect
                        className="chart-behind"
                        x={x - wide / 2}
                        y={y - 8}
                        width={wide}
                        height={16}
                      />
                    )}
                    <text
                      x={x}
                      y={y + SMALL * 0.34}
                      fontSize={SMALL}
                      textAnchor={
                        horizontal && !stacked
                          ? value < 0
                            ? 'end'
                            : 'start'
                          : 'middle'
                      }
                    >
                      {shown}
                    </text>
                  </>
                )}
              </g>
            )
          })}
        </g>
      ))}
      {axis.min < 0 && (
        <path
          className="chart-frame"
          d={
            horizontal
              ? `M${reach(0)} 0V${height}`
              : `M0 ${height - reach(0)}H${width}`
          }
        />
      )}
    </Frame>
  )
}

function Histogram({
  plan,
  texts,
  id,
}: {
  plan: HistogramPlan
  texts: Texts
  id: string
}) {
  const { x, y, classes, heights, fill, curve } = plan
  const [width, height] = [plan.width * CM, plan.height * CM]
  const step = width / heights.length
  const points =
    curve &&
    Array.from({ length: 61 }, (_, i) => {
      const at = x.min + ((x.max - x.min) * i) / 60
      const value =
        curve.top *
        Math.exp(-((at - curve.mean) ** 2) / (2 * curve.spread ** 2))
      return `${width * placeOn(x, at)} ${height - height * placeOn(y, value)}`
    })
  return (
    <Frame
      plan={plan}
      texts={texts}
      id={id}
      below={{ axis: x }}
      beside={{ axis: y }}
      keys={[]}
    >
      <Patterns id={id} fills={[fill]} />
      {heights.map((value, i) => {
        const top = height * placeOn(y, value)
        return (
          <Filled
            key={i}
            id={id}
            fill={fill}
            d={box(i * step, height - top, step, top)}
            title={`${numberText(classes.start + i * classes.width, 10)} – ${numberText(
              classes.start + (i + 1) * classes.width,
              10
            )}: ${classes.counts[i]}`}
          />
        )
      })}
      {points && (
        <path
          className="chart-line"
          clipPath={`url(#${id}-inside)`}
          d={`M${points.join('L')}`}
        />
      )}
    </Frame>
  )
}

function Boxes({
  plan,
  texts,
  id,
}: {
  plan: BoxPlan
  texts: Texts
  id: string
}) {
  const { names, axis, boxes } = plan
  const [width, height] = [plan.width * CM, plan.height * CM]
  const slot = width / boxes.length
  const half = slot * 0.25
  const y = (value: number) => height - height * placeOn(axis, value)
  const ink = cssColour('black')
  return (
    <Frame
      plan={plan}
      texts={texts}
      id={id}
      below={{ names }}
      beside={{ axis }}
      keys={[]}
    >
      <Patterns id={id} fills={boxes.map(({ fill }) => fill)} />
      {boxes.map((one, i) => {
        const x = (i + 0.5) * slot
        // pgfplots makes the ends of the whiskers a little shorter
        const end = half * 0.8
        return (
          <g key={i}>
            <title>
              {[one.low, one.q1, one.median, one.q3, one.high]
                .map(value => numberText(value, 6))
                .join(' | ')}
            </title>
            <path
              className="chart-frame"
              d={`M${x - end} ${y(one.high)}h${2 * end}M${x} ${y(one.high)}V${y(one.q3)}M${x} ${y(one.q1)}V${y(one.low)}M${x - end} ${y(one.low)}h${2 * end}`}
            />
            <Filled
              id={id}
              fill={one.fill}
              outline={ink}
              d={box(x - half, y(one.q3), 2 * half, y(one.q1) - y(one.q3))}
            />
            <path
              className="chart-frame"
              d={`M${x - half} ${y(one.median)}h${2 * half}`}
            />
            {one.far.map(value => (
              <MarkAt key={value} mark="o" x={x} y={y(value)} ink={ink} />
            ))}
          </g>
        )
      })}
    </Frame>
  )
}

/** Divides the points of a curve where pgfplots leaves some out */
function partsOf(plan: CurvesPlan, drawn: [number, number][], isData: boolean) {
  const parts: [number, number][][] = [[]]
  for (const point of drawn) {
    const [, y] = point
    const isThere =
      Number.isFinite(y) &&
      (!plan.y.isLog || y > 0) &&
      (!plan.cut || (y >= plan.cut[0] && y <= plan.cut[1]))
    if (isThere) parts[parts.length - 1].push(point)
    else if (!isData) parts.push([])
  }
  return parts.filter(part => part.length > 0)
}

function Curves({
  plan,
  texts,
  id,
}: {
  plan: CurvesPlan
  texts: Texts
  id: string
}) {
  const { x, y, curves, samples } = plan
  const [width, height] = [plan.width * CM, plan.height * CM]
  const px = (value: number) => width * placeOn(x, value)
  const py = (value: number) => height - height * placeOn(y, value)
  const isInside = ([a, b]: [number, number]) =>
    a >= x.min - 1e-9 && a <= x.max + 1e-9 && b >= y.min && b <= y.max
  return (
    <Frame
      plan={plan}
      texts={texts}
      id={id}
      below={{ axis: x }}
      beside={{ axis: y }}
      keys={curves.map(curve => ({ name: curve.name, look: curve }))}
    >
      {curves.map((curve, i) => {
        const ink = cssColour(curve.colour)
        const isData = curve.kind === 'data'
        const every = isData ? 1 : markEvery(samples)
        return (
          <g key={i}>
            {curve.line !== 'none' && (
              <path
                clipPath={`url(#${id}-inside)`}
                fill="none"
                stroke={ink}
                strokeWidth={0.8 * PT}
                strokeDasharray={DASHES[curve.line]}
                strokeLinejoin="round"
                d={partsOf(plan, curve.drawn, isData)
                  .map(
                    part =>
                      `M${part.map(([a, b]) => `${px(a).toFixed(1)} ${py(b).toFixed(1)}`).join('L')}`
                  )
                  .join('')}
              />
            )}
            {curve.mark !== 'none' &&
              curve.drawn
                .filter((point, i) => i % every === 0 && isInside(point))
                .map(([a, b], i) => (
                  <MarkAt
                    key={i}
                    mark={curve.mark}
                    x={px(a)}
                    y={py(b)}
                    ink={ink}
                  />
                ))}
          </g>
        )
      })}
    </Frame>
  )
}

function Pie({
  plan,
  title,
  id,
}: {
  plan: PiePlan
  title: string
  id: string
}) {
  const { t } = useTranslation()
  const { slices, decimals, sharesInLegend, legend } = plan
  const r = plan.radius * CM
  const names = slices.map(
    ({ name, share }) =>
      name + (sharesInLegend ? ` (${shareText(share, decimals)} %)` : '')
  )
  const nameWidth = legend
    ? Math.max(...names.map(name => textWidth(name) * CM)) + 0.8 * CM + 30
    : 10
  const keysHeight = legend ? (slices.length * 0.5 * CM) / 2 : 0
  const top = Math.max(r + (title.trim() ? 0.85 * CM : 8), keysHeight)
  const bottom = Math.max(r + 8, keysHeight)
  const hasPatterns = slices.some(({ fill }) => fill.pattern)
  const keyLeft = r + 0.7 * CM
  let angle = -90
  const point = (degrees: number, radius: number) => {
    const turn = (degrees * Math.PI) / 180
    return `${(radius * Math.cos(turn)).toFixed(2)} ${(radius * Math.sin(turn)).toFixed(2)}`
  }
  const left = Math.max(r + 8, (textWidth(title) * CM) / 2 + 4)
  const whole = left + r + 8 + nameWidth
  const weight = hasPatterns ? 0.4 : 0.8
  return (
    <svg
      className="chart-picture"
      viewBox={`${-left} ${-top} ${whole} ${top + bottom}`}
      style={{ maxWidth: `${whole * 1.12}px` }}
      fontSize={FONT}
      role="img"
      aria-label={t(NAMES.pie)}
      data-testid="chart-picture"
    >
      <Patterns id={id} fills={slices.map(({ fill }) => fill)} />
      {slices.map(({ name, share, fill }, i) => {
        const from = angle
        angle += share * 3.6
        const middle = (from + angle) / 2
        const isWhole = slices.length === 1
        const [tx, ty] = isWhole
          ? [0, 0]
          : point(middle, numberRadius(share, r)).split(' ').map(Number)
        const text = `${shareText(share, decimals)}%`
        const wide = textWidth(text) * CM + 8
        return (
          <g key={i}>
            <Filled
              id={id}
              fill={fill}
              outline={cssColour('black')}
              weight={weight}
              d={
                isWhole
                  ? `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
                  : `M0 0L${point(from, r)}A${r} ${r} 0 ${share > 50 ? 1 : 0} 1 ${point(angle, r)}z`
              }
              title={`${name}: ${text}`}
            />
            {!sharesInLegend && (
              <>
                {fill.pattern && (
                  <rect
                    className="chart-behind"
                    x={tx - wide / 2}
                    y={ty - 11}
                    width={wide}
                    height={22}
                    rx={4}
                  />
                )}
                <text x={tx} y={ty + FONT * 0.34} textAnchor="middle">
                  {text}
                </text>
              </>
            )}
          </g>
        )
      })}
      {legend &&
        names.map((name, i) => {
          const y = -(legendTop(slices.length) + 0.3 - i * 0.5) * CM
          return (
            <g key={i}>
              <Filled
                id={id}
                fill={slices[i].fill}
                outline={cssColour('black')}
                weight={weight}
                d={box(keyLeft, y, 0.3 * CM, 0.3 * CM)}
              />
              <Text x={keyLeft + 0.45 * CM} y={y + 0.15 * CM + FONT * 0.34}>
                {name}
              </Text>
            </g>
          )
        })}
      {title.trim() && (
        <Text x={0} y={-r - 0.4 * CM} textAnchor="middle">
          {title}
        </Text>
      )}
    </svg>
  )
}

/** The chart as it will be printed */
function ChartPicture({ plan, texts }: { plan: Plan; texts: Texts }) {
  const id = useId()
  switch (plan.kind) {
    case 'bar':
      return <Bars plan={plan} texts={texts} id={id} />
    case 'histogram':
      return <Histogram plan={plan} texts={texts} id={id} />
    case 'box':
      return <Boxes plan={plan} texts={texts} id={id} />
    case 'pie':
      return <Pie plan={plan} title={texts.title} id={id} />
    case 'curves':
      return <Curves plan={plan} texts={texts} id={id} />
  }
}

export default memo(ChartPicture)
