import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Cursor } from '@phosphor-icons/react'
import { isNodeKind, LINE_SPECS, PartKind, SymbolStyle } from '../circuit-model'
import { lineSymbol, nodeSymbol, opAmpSigns, Shape } from '../circuit-layout'
import { PALETTE, PART_NAMES } from '../part-names'
import type { Tool } from './circuit-canvas'

// The symbol alone, between short wires
function iconOf(
  kind: PartKind,
  style: SymbolStyle
): {
  box: string
  shapes: Shape[]
  leads?: boolean
  dots?: [number, number][]
} {
  if (kind === 'wire') {
    return {
      box: '-0.9 -0.6 1.8 1.2',
      shapes: [{ d: 'M-0.7 -0.35H0.05V0.35H0.7', line: 'part' }],
      dots: [
        [-0.7, -0.35],
        [0.7, 0.35],
      ],
    }
  }
  if (isNodeKind(kind)) {
    const shapes = nodeSymbol(kind)
    if (kind === 'op-amp') {
      const part = {
        id: 0,
        kind,
        at: { x: 0, y: 0 },
        rotation: 0,
        flip: false,
        label: '',
        place: 'above' as const,
      }
      return {
        box: '-1.7 -1.15 3.4 2.3',
        shapes: [...shapes, ...opAmpSigns(part)],
      }
    }
    if (kind === 'ground') return { box: '-0.75 -0.27 1.5 1', shapes }
    if (kind === 'dot' || kind === 'terminal') {
      return { box: '-0.45 -0.3 0.9 0.6', shapes }
    }
    return { box: '-1.95 -1.1 3.3 2.2', shapes }
  }
  return {
    box: '-0.9 -0.6 1.8 1.2',
    shapes: lineSymbol(kind, style),
    leads: true,
  }
}

const Icon = memo(function Icon({
  kind,
  style,
}: {
  kind: PartKind
  style: SymbolStyle
}) {
  const { box, shapes, leads, dots } = iconOf(kind, style)
  return (
    <svg viewBox={box} aria-hidden="true" focusable="false">
      <g transform="scale(1 -1)">
        {shapes.map(({ d, fill, line }, i) => (
          <path
            key={i}
            d={d}
            fill={fill ? 'currentColor' : 'none'}
            stroke="currentColor"
            vectorEffect="non-scaling-stroke"
            strokeWidth={line === 'part' ? 1.5 : fill ? 0 : 1.1}
          />
        ))}
        {leads && !isNodeKind(kind) && <Leads half={LINE_SPECS[kind].half} />}
      </g>
      {dots?.map(([x, y]) => (
        <circle key={x} cx={x} cy={-y} r="0.09" fill="currentColor" />
      ))}
      {(kind === 'ammeter' || kind === 'voltmeter') && (
        <text x="0" y="0.17" textAnchor="middle" fontSize="0.48">
          {kind === 'ammeter' ? 'A' : 'V'}
        </text>
      )}
    </svg>
  )
})

function Leads({ half }: { half: number }) {
  return (
    <path
      d={`M-0.85 0H${-half}M${half} 0H0.85`}
      stroke="currentColor"
      strokeWidth="1.1"
      vectorEffect="non-scaling-stroke"
    />
  )
}

function CircuitPalette({
  tool,
  style,
  onTool,
}: {
  tool: Tool
  style: SymbolStyle
  onTool: (tool: Tool) => void
}) {
  const { t } = useTranslation()
  return (
    <div
      className="circuit-maker-palette"
      role="group"
      aria-label={t('circuit_maker_parts')}
    >
      <button
        type="button"
        className="circuit-maker-tool circuit-maker-select"
        aria-pressed={tool === 'select'}
        onClick={() => onTool('select')}
      >
        <Cursor size={20} />
        <span>{t('circuit_maker_select')}</span>
      </button>
      {PALETTE.map(({ title, kinds }) => (
        <div
          key={title}
          role="group"
          aria-label={t(title)}
          className="circuit-maker-group"
        >
          <div className="circuit-maker-group-title" aria-hidden="true">
            {t(title)}
          </div>
          {kinds.map(kind => (
            <button
              key={kind}
              type="button"
              className="circuit-maker-tool"
              aria-pressed={tool === kind}
              title={t(PART_NAMES[kind])}
              onClick={() => onTool(kind)}
            >
              <Icon kind={kind} style={style} />
              <span>{t(PART_NAMES[kind])}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

export default memo(CircuitPalette)
