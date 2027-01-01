import { memo, useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Fit, valueAt } from '../fit'
import { canHaveLogAxes, legendCorner, lineEnds } from '../figure-code'
import { superscript } from '../lab-numbers'
import { labelParts } from '../label-parts'
import type { CleanReading } from '../table-reading'
import {
  commonExponent,
  fewTicks,
  isHidden,
  linearTicks,
  logTicks,
  roomyLogRange,
  roomyRange,
  tickText,
} from '../ticks'

// 50 units are one centimetre of the printed figure
const LEFT = 78
const WIDTH = 350
const RIGHT = 18
const TOP = 26
const FONT = 17

type Axis = {
  range: [number, number]
  isLog: boolean
  ticks: number[]
  exponent: number
}

function axisOf(values: number[], isLog: boolean, most: number): Axis {
  const range = isLog ? roomyLogRange(values) : roomyRange(values)
  const ticks = isLog ? logTicks(range) : linearTicks(range, most)
  if (!isLog && isHidden(ticks)) {
    const marks = most > 6 ? fewTicks(range) : ticks
    return { range, isLog, ticks: marks, exponent: 0 }
  }
  return { range, isLog, ticks, exponent: isLog ? 0 : commonExponent(ticks) }
}

/** Where a value lies along the axis, from 0 to 1 */
function part({ range: [from, to], isLog }: Axis, value: number) {
  const place = isLog
    ? Math.log(value / from) / Math.log(to / from)
    : (value - from) / (to - from)
  // far below the plot, for an error bar that reaches 0 on a logarithmic axis
  return Number.isFinite(place) ? Math.min(Math.max(place, -9), 9) : -9
}

function RichText({ text }: { text: string }) {
  let back = 0
  return labelParts(text).map(({ text, shift }, i) => {
    const dy = shift === 'up' ? -6 : shift === 'down' ? 4 : 0
    const move = dy - back
    back = dy
    return (
      <tspan key={i} dy={move} fontSize={shift ? '75%' : undefined}>
        {text}
      </tspan>
    )
  })
}

function tickLabel({ isLog, exponent }: Axis, value: number) {
  if (isLog && (value < 1e-3 || value >= 1e5)) {
    const power = Math.floor(Math.log10(value) + 1e-9)
    const digits = tickText(value, power)
    return `${digits === '1' ? '' : `${digits}·`}10${superscript(power)}`
  }
  return tickText(value, exponent)
}

function Panel({
  top,
  height,
  x,
  y,
  ylabel,
  showsX,
  clip,
  children,
}: {
  top: number
  height: number
  x: Axis
  y: Axis
  ylabel: string
  showsX: boolean
  clip: string
  children: React.ReactNode
}) {
  const bottom = top + height
  return (
    <>
      {x.ticks.map(tick => {
        const at = LEFT + WIDTH * part(x, tick)
        return (
          <g key={`x${tick}`}>
            <path
              className="line-fit-tick"
              d={`M${at} ${bottom}v-6M${at} ${top}v6`}
            />
            {showsX && (
              <text x={at} y={bottom + FONT + 3} textAnchor="middle">
                {tickLabel(x, tick)}
              </text>
            )}
          </g>
        )
      })}
      {y.ticks.map(tick => {
        const at = bottom - height * part(y, tick)
        return (
          <g key={`y${tick}`}>
            <path
              className="line-fit-tick"
              d={`M${LEFT} ${at}h6M${LEFT + WIDTH} ${at}h-6`}
            />
            <text x={LEFT - 7} y={at + FONT / 3} textAnchor="end">
              {tickLabel(y, tick)}
            </text>
          </g>
        )
      })}
      {y.exponent !== 0 && (
        <text x={LEFT} y={top - 7}>{`·10${superscript(y.exponent)}`}</text>
      )}
      <g clipPath={`url(#${clip})`}>{children}</g>
      <rect
        className="line-fit-frame"
        x={LEFT}
        y={top}
        width={WIDTH}
        height={height}
      />
      <text
        transform={`translate(17 ${top + height / 2}) rotate(-90)`}
        textAnchor="middle"
      >
        <RichText text={ylabel} />
      </text>
    </>
  )
}

/** The figure as it will be printed, with the readings that lie far off marked */
function FitPlot({
  readings,
  fit,
  xlabel,
  ylabel,
  legend,
  residuals,
  logAxes,
  toZero,
}: {
  readings: CleanReading[]
  fit: Fit
  xlabel: string
  ylabel: string
  legend: { points: string; line: string } | null
  residuals: string | null
  logAxes: boolean
  toZero: boolean
}) {
  const { t } = useTranslation()
  const id = useId()
  const points = readings.map(({ row, x, y, ex, ey }) => ({
    row,
    x: Number(x),
    y: Number(y),
    ex: Number(ex ?? 0),
    ey: Number(ey ?? 0),
  }))
  const xs = points.map(({ x }) => x)
  const isLog = logAxes && canHaveLogAxes(fit.model)
  const isLogX = isLog && fit.model === 'power'
  const ends = lineEnds(xs, fit.model, toZero)
  const isCurve = canHaveLogAxes(fit.model)
  const line = Array.from({ length: isCurve ? 61 : 2 }, (_, i) => {
    const along = i / (isCurve ? 60 : 1)
    const x = isLogX
      ? ends[0] * (ends[1] / ends[0]) ** along
      : ends[0] + (ends[1] - ends[0]) * along
    return { x, y: valueAt(fit, x) }
  })

  const xAxis = axisOf(
    isLogX ? xs : [...points.flatMap(p => [p.x - p.ex, p.x + p.ex]), ...ends],
    isLogX,
    7
  )
  const yAxis = axisOf(
    [
      ...points.flatMap(p => (isLog ? [p.y] : [p.y - p.ey, p.y + p.ey])),
      ...line.map(({ y }) => y),
    ],
    isLog,
    residuals === null ? 6 : 5
  )
  const height = residuals === null ? 290 : 200
  const middle = TOP + height
  const px = (x: number) => LEFT + WIDTH * part(xAxis, x)
  const py = (y: number) => middle - height * part(yAxis, y)

  const rAxis = axisOf(
    points.flatMap((p, i) => [
      fit.residuals[i] - p.ey,
      fit.residuals[i] + p.ey,
      0,
    ]),
    false,
    4
  )
  const secondTop = middle + (rAxis.exponent === 0 ? 20 : 35)
  const secondHeight = 90
  const ry = (r: number) =>
    secondTop + secondHeight - secondHeight * part(rAxis, r)

  const bottom = residuals === null ? middle : secondTop + secondHeight
  const total = bottom + 2 * FONT + 18
  const far = new Set(fit.far)
  const radius = points.length > 60 ? 2.2 : 3.4

  const marks = (at: (y: number) => number, values: number[]) =>
    points.map((p, i) => {
      const [cx, cy] = [px(p.x), at(values[i])]
      let bars = ''
      if (p.ey > 0) {
        const [high, low] = [at(values[i] + p.ey), at(values[i] - p.ey)]
        bars += `M${cx} ${high}V${low}M${cx - 4} ${high}h8M${cx - 4} ${low}h8`
      }
      if (p.ex > 0) {
        const [left, right] = [px(p.x - p.ex), px(p.x + p.ex)]
        bars += `M${left} ${cy}H${right}M${left} ${cy - 4}v8M${right} ${cy - 4}v8`
      }
      return (
        <g key={i} className="line-fit-point">
          <title>
            {t('line_fit_point', {
              row: p.row + 1,
              x: readings[i].x,
              y: readings[i].y,
            })}
          </title>
          {bars && <path d={bars} />}
          <circle cx={cx} cy={cy} r={radius} />
          {far.has(i) && (
            <circle className="line-fit-ring" cx={cx} cy={cy} r={10} />
          )}
        </g>
      )
    })

  const isRight = legendCorner(fit) === 'north east'
  const legendWidth = legend
    ? 42 + 8.2 * Math.max(legend.points.length, legend.line.length)
    : 0
  const legendLeft = isRight ? LEFT + WIDTH - legendWidth - 8 : LEFT + 8

  return (
    <svg
      className="line-fit-plot"
      viewBox={`0 0 ${LEFT + WIDTH + RIGHT} ${total}`}
      fontSize={FONT}
      role="img"
      aria-label={t('line_fit_plot_of', { count: points.length })}
      data-testid="line-fit-plot"
    >
      <defs>
        <clipPath id={`${id}-first`}>
          <rect x={LEFT} y={TOP} width={WIDTH} height={height} />
        </clipPath>
        <clipPath id={`${id}-second`}>
          <rect x={LEFT} y={secondTop} width={WIDTH} height={secondHeight} />
        </clipPath>
      </defs>
      <Panel
        top={TOP}
        height={height}
        x={xAxis}
        y={yAxis}
        ylabel={ylabel}
        showsX={residuals === null}
        clip={`${id}-first`}
      >
        {marks(
          py,
          points.map(({ y }) => y)
        )}
        <path
          className="line-fit-line"
          d={line
            .map(({ x, y }, i) => `${i ? 'L' : 'M'}${px(x)} ${py(y)}`)
            .join('')}
        />
      </Panel>
      {residuals !== null && (
        <Panel
          top={secondTop}
          height={secondHeight}
          x={xAxis}
          y={rAxis}
          ylabel={residuals}
          showsX
          clip={`${id}-second`}
        >
          {marks(ry, fit.residuals)}
          <path
            className="line-fit-line"
            d={`M${px(ends[0])} ${ry(0)}H${px(ends[1])}`}
          />
        </Panel>
      )}
      {xAxis.exponent !== 0 && (
        <text x={LEFT + WIDTH} y={bottom + 2 * FONT + 8} textAnchor="end">
          {`·10${superscript(xAxis.exponent)}`}
        </text>
      )}
      <text x={LEFT + WIDTH / 2} y={bottom + 2 * FONT + 8} textAnchor="middle">
        <RichText text={xlabel} />
      </text>
      {legend && (
        <g transform={`translate(${legendLeft} ${TOP + 8})`}>
          <rect
            className="line-fit-legend"
            width={legendWidth}
            height={2 * FONT + 14}
          />
          <g className="line-fit-point">
            <circle cx={18} cy={15} r={3.4} />
          </g>
          <path className="line-fit-line" d={`M5 ${FONT + 18}h26`} />
          <text x={38} y={20}>
            <RichText text={legend.points} />
          </text>
          <text x={38} y={FONT + 23}>
            <RichText text={legend.line} />
          </text>
        </g>
      )}
    </svg>
  )
}

export default memo(FitPlot)
