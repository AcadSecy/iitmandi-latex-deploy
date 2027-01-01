import { memo, useEffect, useRef } from 'react'
import { loadMathJax } from '@/features/mathjax/load-mathjax'
import {
  arrowLabelBox,
  Chart,
  chartBox,
  Kind,
  Point,
  Route,
  routeArrows,
  Shape,
  shapeSize,
  Size,
  TEXT_WIDTHS,
} from '../chart'
import { labelLines, Piece, wrapLabel } from '../label'
import { PAPER_COLOURS } from '../tikz-code'

/** Pixels per centimetre at a zoom of 100% */
export const PX = 40

function Formula({ latex }: { latex: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let cancelled = false
    loadMathJax()
      .then(async MathJax => {
        MathJax.texReset([0])
        const math = await MathJax.tex2svgPromise(latex, {
          display: false,
          em: 13,
          ex: 6,
        })
        if (!cancelled) ref.current?.replaceChildren(math)
      })
      // the label is then shown as it was typed
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [latex])
  // the key gives React a new element after MathJax has filled the old one
  return (
    <span key={latex} ref={ref}>
      {latex}
    </span>
  )
}

const Lines = memo(function Lines({ lines }: { lines: Piece[][] }) {
  return (
    <>
      {lines.map((pieces, index) => (
        <div key={index}>
          {pieces.map((piece, index) =>
            piece.math ? (
              <Formula key={index} latex={piece.text} />
            ) : (
              <span key={index}>{piece.text}</span>
            )
          )}
        </div>
      ))}
    </>
  )
})

/** The outline of a shape around 0,0 in pixels */
export function outline(kind: Kind, size: Size) {
  const x = size.halfWidth * PX
  const y = size.halfHeight * PX
  const lean = size.lean * PX
  if (kind === 'decision') return `M0,${-y}L${x},0L0,${y}L${-x},0Z`
  if (kind === 'state')
    return `M${-x},0a${x},${x} 0 1,0 ${2 * x},0a${x},${x} 0 1,0 ${-2 * x},0Z`
  if (kind === 'data') {
    return `M${-x + lean},${-y}L${x + lean},${-y}L${x - lean},${y}L${-x - lean},${y}Z`
  }
  const r = kind === 'start' ? 0.5 * PX : 0
  if (r === 0) return `M${-x},${-y}H${x}V${y}H${-x}Z`
  return (
    `M${-x + r},${-y}H${x - r}a${r},${r} 0 0 1 ${r},${r}V${y - r}` +
    `a${r},${r} 0 0 1 ${-r},${r}H${-x + r}a${r},${r} 0 0 1 ${-r},${-r}` +
    `V${-y + r}a${r},${r} 0 0 1 ${r},${-r}Z`
  )
}

export function ShapeBody({ shape }: { shape: Shape }) {
  const { line, fill } = PAPER_COLOURS[shape.colour]
  return (
    <path
      d={outline(shape.kind, shapeSize(shape))}
      className="flowchart-body"
      stroke={shape.kind === 'note' ? 'none' : line}
      fill={shape.kind === 'note' ? 'transparent' : fill}
      strokeWidth={1.1}
    />
  )
}

const TIP = 8

/** The line of an arrow with its tip */
export function ArrowBody({
  points,
  dashed,
}: {
  points: Point[]
  dashed: boolean
}) {
  const last = points[points.length - 1]
  const before = points[points.length - 2]
  const length = Math.hypot(last.x - before.x, last.y - before.y)
  const angle =
    (Math.atan2(last.y - before.y, last.x - before.x) * 180) / Math.PI
  const x = last.x * PX
  const y = last.y * PX
  // the line ends inside the tip
  const cut = length > 0 ? Math.min(1, TIP / 2 / (length * PX)) : 0
  const path = points
    .map((point, index) => {
      const end = index === points.length - 1
      const px = end ? x - (last.x - before.x) * PX * cut : point.x * PX
      const py = end ? y - (last.y - before.y) * PX * cut : point.y * PX
      return `${index === 0 ? 'M' : 'L'}${px},${py}`
    })
    .join('')
  return (
    <>
      <path
        d={path}
        className="flowchart-line"
        strokeDasharray={dashed ? '4.5 4.5' : undefined}
      />
      <path
        d={`M0,0L${-TIP},-3.6L${-TIP * 0.65},0L${-TIP},3.6Z`}
        className="flowchart-tip"
        transform={`translate(${x},${y}) rotate(${angle})`}
      />
    </>
  )
}

/** The labels, in a layer of text over the drawing */
export function Labels({
  chart,
  routes,
  hidden = null,
}: {
  chart: Chart
  routes: Map<string, Route>
  /** The shape or arrow whose label is being typed */
  hidden?: string | null
}) {
  return (
    <>
      {chart.shapes.map(shape =>
        shape.id === hidden ? null : (
          <div
            key={shape.id}
            className={
              shape.kind === 'note'
                ? 'flowchart-label flowchart-label-outside'
                : 'flowchart-label'
            }
            style={{ left: shape.x * PX, top: shape.y * PX }}
          >
            <Lines
              lines={wrapLabel(
                shape.label,
                TEXT_WIDTHS[shape.kind][shape.width]
              )}
            />
          </div>
        )
      )}
      {chart.arrows.map(arrow => {
        const route = routes.get(arrow.id)
        const box = route && arrowLabelBox(arrow.label, route)
        if (!box || arrow.id === hidden) return null
        return (
          <div
            key={arrow.id}
            className="flowchart-label flowchart-label-outside"
            style={{
              left: ((box.left + box.right) / 2) * PX,
              top: ((box.top + box.bottom) / 2) * PX,
            }}
          >
            <Lines
              lines={
                labelLines(arrow.label) ?? [
                  [{ math: false, text: arrow.label }],
                ]
              }
            />
          </div>
        )
      })}
    </>
  )
}

/** A small picture of a whole chart */
export function ChartPicture({
  chart,
  width,
  height,
}: {
  chart: Chart
  width: number
  height: number
}) {
  const routes = routeArrows(chart)
  const box = chartBox(chart, routes)
  if (!box) return null
  const scale = Math.min(
    width / ((box.right - box.left) * PX + 4),
    height / ((box.bottom - box.top) * PX + 4)
  )
  const x = width / 2 - ((box.left + box.right) / 2) * PX * scale
  const y = height / 2 - ((box.top + box.bottom) / 2) * PX * scale
  return (
    <div className="flowchart-picture" style={{ width, height }} aria-hidden>
      <svg width={width} height={height}>
        <g transform={`translate(${x},${y}) scale(${scale})`}>
          {chart.arrows.map(arrow => (
            <ArrowBody
              key={arrow.id}
              points={routes.get(arrow.id)!.points}
              dashed={arrow.dashed}
            />
          ))}
          {chart.shapes.map(shape => (
            <g
              key={shape.id}
              transform={`translate(${shape.x * PX},${shape.y * PX})`}
            >
              <ShapeBody shape={shape} />
            </g>
          ))}
        </g>
      </svg>
      <div
        className="flowchart-labels"
        style={{ transform: `translate(${x}px,${y}px) scale(${scale})` }}
      >
        <Labels chart={chart} routes={routes} />
      </div>
    </div>
  )
}
