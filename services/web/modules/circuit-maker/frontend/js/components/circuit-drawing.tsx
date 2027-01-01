import { memo, useMemo } from 'react'
import {
  automaticDots,
  Circuit,
  isLine,
  LinePart,
  LINE_SPECS,
  NodePart,
  Part,
  SymbolStyle,
} from '../circuit-model'
import {
  lineLayout,
  lineSymbol,
  nodeSymbol,
  nodeTexts,
  opAmpSigns,
  Shape,
} from '../circuit-layout'
import MathText from './math-text'

// Drawn with y pointing up inside a flipped group; text is drawn outside it.
// Lines are as thick as in the document: 0.4pt and 0.8pt.
const WIDTHS = { wire: 0.0175, part: 0.03 }

function Shapes({ shapes }: { shapes: Shape[] }) {
  return shapes.map(({ d, line, fill }, i) => (
    <path
      key={i}
      d={d}
      fill={fill ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={fill && line === 'wire' ? 0 : WIDTHS[line]}
      strokeLinejoin="miter"
    />
  ))
}

function LineDrawing({ part, style }: { part: LinePart; style: SymbolStyle }) {
  const { middle, angle, length, texts, marks } = useMemo(
    () => lineLayout(part, style),
    [part, style]
  )
  const { half } = LINE_SPECS[part.kind]
  const end = length / 2
  const leads: Shape = {
    d:
      half === 0
        ? `M${-end} 0L${end} 0`
        : `M${-end} 0L${-half} 0M${half} 0L${end} 0`,
    line: 'wire',
  }
  // the exact angle, because the layout rounds it for the text
  const exact =
    (Math.atan2(part.b.y - part.a.y, part.b.x - part.a.x) * 180) / Math.PI
  return (
    <>
      <g transform="scale(1 -1)">
        <g
          transform={`translate(${middle.x} ${middle.y}) rotate(${exact})`}
          data-angle={angle}
        >
          <Shapes shapes={[leads, ...lineSymbol(part.kind, style)]} />
        </g>
        <Shapes shapes={marks} />
      </g>
      {texts.map((spot, i) => (
        <MathText key={i} spot={spot} />
      ))}
    </>
  )
}

function NodeDrawing({ part }: { part: NodePart }) {
  const { at, rotation, flip, kind } = part
  const texts = useMemo(() => nodeTexts(part), [part])
  return (
    <>
      <g transform={`scale(1 -1) translate(${at.x} ${at.y})`}>
        <g
          transform={`rotate(${rotation})${flip && kind !== 'op-amp' ? ' scale(1 -1)' : ''}`}
          className={kind === 'terminal' ? 'circuit-maker-open' : undefined}
        >
          <Shapes shapes={nodeSymbol(kind)} />
        </g>
        {kind === 'op-amp' && <Shapes shapes={opAmpSigns(part)} />}
      </g>
      {texts.map((spot, i) => (
        <MathText key={i} spot={spot} />
      ))}
    </>
  )
}

export const PartDrawing = memo(function PartDrawing({
  part,
  style,
}: {
  part: Part
  style: SymbolStyle
}) {
  return isLine(part) ? (
    <LineDrawing part={part} style={style} />
  ) : (
    <NodeDrawing part={part} />
  )
})

const isPoint = (part: Part) => part.kind === 'dot' || part.kind === 'terminal'

/** All the parts of a circuit, inside an svg with 1 cm for a unit */
export default function CircuitDrawing({ circuit }: { circuit: Circuit }) {
  const { parts, style } = circuit
  const draw = (part: Part) => (
    <g key={part.id} data-part={part.kind}>
      <PartDrawing part={part} style={style} />
    </g>
  )
  return (
    <>
      {parts.filter(part => !isPoint(part)).map(draw)}
      {automaticDots(circuit).map(({ x, y }) => (
        <circle
          key={`${x},${y}`}
          cx={x}
          cy={-y}
          r={0.056}
          fill="currentColor"
          data-part="automatic-dot"
        />
      ))}
      {parts.filter(isPoint).map(draw)}
    </>
  )
}
