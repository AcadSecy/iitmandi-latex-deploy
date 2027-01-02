import { useId } from 'react'
import { Paper, paperFor, Layout } from '../handout'

/** One page of the handout, drawn to scale */
export function PagePicture({
  paper,
  titles,
  page,
  grey,
  numbers,
  frames,
}: {
  paper: Paper
  /** of the slides of this page */
  titles: string[]
  page: number
  grey: boolean
  numbers: boolean
  frames: boolean
}) {
  const id = useId()
  return (
    <svg
      className="slides-handout-page"
      viewBox={`0 0 ${paper.width} ${paper.height}`}
      data-grey={grey || undefined}
      data-wide={paper.width > paper.height || undefined}
      aria-hidden
    >
      {paper.slides.map(({ x, y, width, height }, i) => {
        if (titles[i] === undefined) return null
        const unit = height / 50
        const notes = paper.notes[i]
        return (
          <g key={i}>
            <clipPath id={`${id}-${i}`}>
              <rect x={x} y={y} width={width - 2 * unit} height={height} />
            </clipPath>
            <rect
              className="slide"
              x={x}
              y={y}
              width={width}
              height={height}
              data-frame={frames || undefined}
            />
            {titles[i] ? (
              <>
                <rect
                  className="bar"
                  x={x}
                  y={y}
                  width={width}
                  height={9 * unit}
                />
                <text
                  x={x + 3 * unit}
                  y={y + 6.2 * unit}
                  fontSize={4.6 * unit}
                  clipPath={`url(#${id}-${i})`}
                >
                  {titles[i]}
                </text>
                {[0.62, 0.48, 0.7, 0.36].map((share, n) => (
                  <g key={n} className="line">
                    <circle
                      cx={x + 6 * unit}
                      cy={y + (17 + n * 7) * unit}
                      r={0.9 * unit}
                    />
                    <rect
                      x={x + 9 * unit}
                      y={y + (16.2 + n * 7) * unit}
                      width={share * width}
                      height={1.6 * unit}
                      rx={0.8 * unit}
                    />
                  </g>
                ))}
              </>
            ) : (
              <g className="line">
                <rect
                  className="bar"
                  x={x + 0.14 * width}
                  y={y + 16 * unit}
                  width={0.72 * width}
                  height={9 * unit}
                  rx={1.5 * unit}
                />
                <rect
                  x={x + 0.36 * width}
                  y={y + 31 * unit}
                  width={0.28 * width}
                  height={1.6 * unit}
                />
              </g>
            )}
            {notes?.ys.map(at => (
              <line key={at} x1={notes.from} x2={notes.to} y1={at} y2={at} />
            ))}
          </g>
        )
      })}
      {numbers && (
        <text
          className="number"
          x={paper.number.x}
          y={paper.number.y + 1.5}
          fontSize={4.6}
          textAnchor="middle"
        >
          {page}
        </text>
      )}
    </svg>
  )
}

/** A small picture for the choice of a layout */
export function LayoutIcon({
  layout,
  ratio,
}: {
  layout: Layout
  ratio: number
}) {
  const paper = paperFor(layout, ratio)
  return (
    <svg
      viewBox={`-2 -2 ${paper.width + 4} ${paper.height + 4}`}
      className="slides-handout-icon"
      aria-hidden
    >
      <rect
        className="sheet"
        width={paper.width}
        height={paper.height}
        rx={6}
      />
      {paper.slides.map(({ x, y, width, height }, i) => (
        <rect
          key={i}
          className="slide"
          x={x}
          y={y}
          width={width}
          height={height}
          rx={4}
        />
      ))}
      {paper.notes.flatMap(({ from, to, ys }, i) =>
        ys
          .filter((_, n) => n % 3 === 0)
          .map(y => <line key={`${i}-${y}`} x1={from} x2={to} y1={y} y2={y} />)
      )}
    </svg>
  )
}
