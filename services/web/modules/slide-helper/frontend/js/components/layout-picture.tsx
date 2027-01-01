import type { PreviewTheme } from '../deck'
import type { LayoutId } from '../layouts'

const W = 96
const H = 54

/** Words as grey lines */
const lines = (x: number, y: number, widths: number[], dots = true) =>
  widths.map((width, index) => (
    <g key={index}>
      {dots && (
        <circle cx={x} cy={y + index * 8 + 1.2} r="1.5" data-ink="main" />
      )}
      <rect
        x={x + (dots ? 4 : 0)}
        y={y + index * 8}
        width={width}
        height="2.4"
        rx="1.2"
        data-ink="words"
      />
    </g>
  ))

const middle = (width: number, y: number, height: number, ink: string) => (
  <rect
    x={(W - width) / 2}
    y={y}
    width={width}
    height={height}
    rx={height / 2}
    data-ink={ink}
  />
)

const picture = (x: number, y: number, width: number, height: number) => (
  <g>
    <rect x={x} y={y} width={width} height={height} rx="2" data-ink="sky" />
    <circle cx={x + width * 0.72} cy={y + height * 0.28} r="3" data-ink="sun" />
    <path
      d={`M${x} ${y + height - 1}l${width * 0.33} ${-height * 0.5}l${width * 0.22} ${height * 0.28}l${width * 0.16} ${-height * 0.16}l${width * 0.29} ${height * 0.38}z`}
      data-ink="hill"
    />
  </g>
)

const DRAWINGS: Record<LayoutId, JSX.Element | JSX.Element[]> = {
  points: lines(11, 20, [56, 44, 62, 36]),
  columns: (
    <>
      <rect x="9" y="18" width="20" height="3" rx="1.5" data-ink="main" />
      <rect x="52" y="18" width="20" height="3" rx="1.5" data-ink="main" />
      {lines(11, 26, [26, 20, 24])}
      {lines(54, 26, [24, 28, 18])}
    </>
  ),
  'picture-left': (
    <>
      {picture(8, 17, 38, 30)}
      {lines(54, 22, [28, 22, 30])}
    </>
  ),
  'picture-right': (
    <>
      {lines(11, 22, [28, 22, 30])}
      {picture(50, 17, 38, 30)}
    </>
  ),
  picture: picture(8, 6, 80, 42),
  statement: (
    <>
      {middle(66, 19, 5, 'main')}
      {middle(46, 27, 5, 'main')}
      {middle(28, 38, 2.4, 'words')}
    </>
  ),
  table: (
    <>
      <path d="M12 18h72M12 27h72M12 47h72" data-ink="rule" />
      {[21.5, 31, 38].map((y, row) =>
        [14, 42, 66].map((x, column) => (
          <rect
            key={`${row}-${column}`}
            x={x}
            y={y}
            width={row === 0 && column === 0 ? 0 : 16}
            height="2.4"
            rx="1.2"
            data-ink={row === 0 ? 'main' : 'words'}
          />
        ))
      )}
    </>
  ),
  quote: (
    <>
      <text x="9" y="31" data-ink="main">
        “
      </text>
      {middle(56, 20, 3, 'words')}
      {middle(44, 27, 3, 'words')}
      {middle(22, 38, 2.4, 'main')}
    </>
  ),
  equation: (
    <>
      <text x="48" y="29" textAnchor="middle" data-ink="formula">
        F = ma
      </text>
      {lines(20, 36, [40, 32])}
    </>
  ),
  code: (
    <>
      <rect x="8" y="16" width="80" height="32" rx="2" data-ink="sky" />
      {[
        [12, 20, 26, 'main'],
        [18, 26.5, 34, 'words'],
        [18, 33, 22, 'words'],
        [12, 39.5, 30, 'main'],
      ].map(([x, y, width, ink], index) => (
        <rect
          key={index}
          x={x}
          y={y}
          width={width}
          height="2.6"
          rx="1.3"
          data-ink={ink}
        />
      ))}
    </>
  ),
  steps: (
    <>
      {[1, 2, 3].map((number, index) => (
        <g key={number} opacity={1 - index * 0.33}>
          <circle cx="14" cy={22 + index * 10} r="3.6" data-ink="main" />
          <rect
            x="22"
            y={20.8 + index * 10}
            width={54 - index * 9}
            height="2.4"
            rx="1.2"
            data-ink="words"
          />
        </g>
      ))}
    </>
  ),
  section: (
    <>
      <rect width={W} height={H} data-ink="main" />
      {middle(50, 23, 6, 'paper')}
      {middle(28, 34, 2.4, 'paper')}
    </>
  ),
  thanks: (
    <>
      {middle(48, 17, 6, 'main')}
      {middle(28, 30, 2.4, 'words')}
      {middle(36, 36, 2.4, 'words')}
    </>
  ),
}

const WITHOUT_TITLE: LayoutId[] = [
  'picture',
  'statement',
  'section',
  'thanks',
  'quote',
]

/** A small drawing of the layout for the shelf */
export default function LayoutPicture({
  layout,
  look,
}: {
  layout: LayoutId
  look: PreviewTheme
}) {
  const hasTitle = !WITHOUT_TITLE.includes(layout)
  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" data-look={look}>
      <rect width={W} height={H} data-ink="paper" />
      {hasTitle &&
        (look === 'plain' ? (
          <rect x="6" y="6" width="44" height="4" rx="2" data-ink="main" />
        ) : (
          <>
            <rect width={W} height="12" data-ink="bar" />
            <rect x="6" y="4" width="44" height="4" rx="2" data-ink="paper" />
          </>
        ))}
      {DRAWINGS[layout]}
    </svg>
  )
}
