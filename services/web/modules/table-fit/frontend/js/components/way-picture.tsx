import { ReactElement } from 'react'
import { Layout } from '../measure-table'
import { PageSize } from '../page-size'

type Props = {
  layout: Layout
  page: PageSize
  /** The width of the line that the table is on */
  line: number
  size: number
  headRows: number
  turned?: boolean
  /** Whether the table may go on on the next page */
  split?: boolean
}

const MOST_ROWS = 45

/** A table on its page, drawn from the real sizes */
export default function WayPicture({
  layout,
  page,
  line,
  size,
  headRows,
  turned = false,
  split = false,
}: Props) {
  const width = turned ? page.paperHeight : page.paperWidth
  const height = turned ? page.paperWidth : page.paperHeight
  const textWidth = turned ? page.textHeight : page.textWidth
  const textHeight = turned ? page.textWidth : page.textHeight
  const left = turned ? (width - textWidth) / 2 : page.left
  const top = (height - textHeight) / 2
  const bottom = top + textHeight
  // small tables are drawn higher than they are, so that they can be seen
  const rowScale = Math.min(
    2.6,
    Math.max(1, (textHeight * 0.3) / Math.max(1, layout.height))
  )
  const textAbove = page.beamer ? 1 : turned ? 0 : 5
  const step = page.beamer ? 22 : 19
  const tableTop = top + textAbove * step + (textAbove > 0 ? 12 : 0)
  const x = layout.width <= line ? left + (line - layout.width) / 2 : left
  const columns = page.twoColumns && !turned ? 2 : 1
  const columnWidth = columns === 2 ? page.columnWidth : textWidth

  const space = layout.extra / (layout.columns.length * 2)
  const edges: number[] = []
  layout.columns.reduce((at, column) => {
    edges.push(at + space)
    return at + column + 2 * space
  }, 0)

  const rows = layout.rows.slice(0, 400)
  const sheets: { from: number; to: number; end: number }[] = []
  let y = tableTop
  let first = 0
  rows.forEach((row, index) => {
    y += row * rowScale
    if (split && y > bottom && sheets.length < 1 && index > first) {
      sheets.push({ from: first, to: index, end: bottom })
      first = index
      y = top + row * rowScale
    }
  })
  sheets.push({ from: first, to: rows.length, end: y })

  const lines = (
    fromX: number,
    lineWidth: number,
    fromY: number,
    toY: number
  ) => {
    const result: ReactElement[] = []
    for (let at = fromY, index = 0; at < toY; at += step, index++) {
      result.push(
        <rect
          key={`${fromX}-${at}`}
          className="table-fit-text"
          x={fromX}
          y={at}
          width={lineWidth * (index % 5 === 4 ? 0.6 : 1)}
          height={7}
        />
      )
    }
    return result
  }

  const sheet = (index: number) => {
    const { from, to } = sheets[index]
    const start = index === 0 ? tableTop : top
    let at = start
    const shown: ReactElement[] = []
    const repeated = index > 0 ? rows.slice(0, headRows) : []
    const all = [
      ...repeated.map((row, i) => ({ row, head: true, key: `r${i}` })),
      ...rows
        .slice(from, Math.min(to, from + MOST_ROWS * 2))
        .map((row, i) => ({ row, head: from + i < headRows, key: String(i) })),
    ]
    for (const { row, head, key } of all) {
      const rowHeight = row * rowScale
      const many = Math.max(1, Math.round(row / (size * 1.25)))
      for (let i = 0; i < Math.min(many, 6); i++) {
        layout.columns.forEach((column, c) => {
          const lineHeight = rowHeight / many
          const cellX = x + edges[c]
          const part = i > 0 && i === many - 1 ? 0.55 : many > 1 ? 0.95 : 0.8
          if (i > 0 && column < 40) return
          const right = Math.min(cellX + column * part, width)
          if (right <= cellX) return
          shown.push(
            <rect
              key={`${key}-${i}-${c}`}
              className={head ? 'table-fit-head' : 'table-fit-cell'}
              x={cellX}
              y={at + lineHeight * i + lineHeight * 0.28}
              width={right - cellX}
              height={Math.max(3, Math.min(lineHeight * 0.45, size * 1.1))}
            />
          )
        })
      }
      at += rowHeight
      if (at > height) break
    }
    const end = Math.min(at, height)
    const wide = Math.min(x + layout.width, width)
    const inside = Math.min(wide, left + line)
    return (
      <>
        {index === 0 &&
          Array.from({ length: columns }, (_, c) => (
            <g key={c}>
              {lines(
                left + c * (textWidth - columnWidth),
                columnWidth,
                top,
                c === 0 || line > columnWidth ? tableTop - 12 : bottom
              )}
              {!page.beamer &&
                !turned &&
                (c === 0 || line > columnWidth) &&
                lines(
                  left + c * (textWidth - columnWidth),
                  columnWidth,
                  at + 16,
                  bottom
                )}
            </g>
          ))}
        {index > 0 && lines(left, textWidth, at + 16, bottom)}
        <rect
          className="table-fit-table"
          x={x}
          y={start}
          width={wide - x}
          height={end - start}
        />
        {shown}
        {wide > inside + 1 && (
          <rect
            className="table-fit-over"
            x={inside}
            y={start}
            width={wide - inside}
            height={end - start}
          />
        )}
        {end > bottom + 1 && (
          <rect
            className="table-fit-over"
            x={x}
            y={bottom}
            width={wide - x}
            height={end - bottom}
          />
        )}
      </>
    )
  }

  const offset = sheets.length > 1 ? width * 0.34 : 0
  return (
    <svg
      className="table-fit-picture"
      viewBox={`-6 -6 ${width + offset + 12} ${height + offset * 0.3 + 12}`}
      aria-hidden="true"
      data-testid="table-fit-picture"
    >
      {sheets.length > 1 && (
        <g transform={`translate(${offset} ${offset * 0.3})`}>
          <rect className="table-fit-paper" width={width} height={height} />
          {sheet(1)}
        </g>
      )}
      <rect className="table-fit-paper" width={width} height={height} />
      {sheet(0)}
    </svg>
  )
}
