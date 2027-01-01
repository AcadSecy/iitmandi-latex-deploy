import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Cursor } from '@phosphor-icons/react'
import { Force, Item, Kind } from '../model'
import { KIND_NAMES, PALETTE } from '../names'
import type { Tool } from './force-canvas'
import PictureDrawing from './picture-drawing'

const point = (x: number, y: number) => ({ x, y })
const body = (
  kind: 'block' | 'ball' | 'pulley',
  width: number,
  height = width
) =>
  ({
    id: 1,
    kind,
    at: point(0, 0),
    width,
    height,
    angle: 0,
    label: '',
    place: 'middle',
    fill: 'grey',
  }) as Item
const link = (kind: Kind, ax: number, ay: number, bx: number, by: number) =>
  ({
    id: 1,
    kind,
    a: point(ax, ay),
    b: point(bx, by),
    over: null,
    coils: 4,
    label: '',
    side: 'left',
  }) as Item
const surface = (kind: Kind, x: number, y: number, length: number) =>
  ({ id: 1, kind, at: point(x, y), length, solid: 'left' }) as Item
const arrow = (angle: number, length: number, at = point(0, 0)) =>
  ({
    id: 2,
    kind: 'force',
    at,
    angle,
    length,
    into: false,
    label: '',
    place: 'auto',
    ink: 'red',
    dashed: false,
  }) as Force

/** One small picture for each tool, with the middle at 0,0 */
const ICONS: Record<Kind, Item[]> = {
  block: [body('block', 1.3, 0.85)],
  ball: [body('ball', 0.9)],
  pulley: [
    body('pulley', 0.85),
    {
      ...link('rope', 0, 0, 0, 0),
      id: 2,
      a: point(-0.425, -0.5),
      b: point(0.425, -0.5),
      over: 1,
    } as Item,
  ],
  rod: [link('rod', -0.75, -0.25, 0.75, 0.25)],
  incline: [
    {
      id: 1,
      kind: 'incline',
      at: point(-0.85, -0.45),
      base: 1.7,
      angle: 30,
      flip: false,
      label: '',
    },
  ],
  floor: [surface('floor', -0.8, 0.12, 1.6)],
  ceiling: [surface('ceiling', -0.8, -0.12, 1.6)],
  wall: [surface('wall', 0.12, -0.5, 1)],
  rope: [link('rope', -0.75, 0.3, 0.75, -0.3)],
  spring: [link('spring', -0.85, 0, 0.85, 0)],
  pin: [{ id: 1, kind: 'pin', at: point(0, 0.35), angle: 0 }],
  roller: [{ id: 1, kind: 'roller', at: point(0, 0.38), angle: 0 }],
  dot: [{ id: 1, kind: 'dot', at: point(0, 0), label: '', place: 'above' }],
  force: [arrow(25, 1.5, point(-0.68, -0.32))],
  angle: [
    link('rope', -0.6, -0.4, 0.7, -0.4),
    { ...link('rope', -0.6, -0.4, 0.45, 0.45), id: 2 },
    {
      id: 3,
      kind: 'angle',
      at: point(-0.6, -0.4),
      start: 0,
      end: 39,
      radius: 0.75,
      arrow: false,
      label: '',
    },
  ],
  dimension: [link('dimension', -0.8, 0, 0.8, 0)],
  dashes: [link('dashes', -0.75, -0.25, 0.75, 0.25)],
  text: [{ id: 1, kind: 'text', at: point(0, 0), label: 'A', place: 'above' }],
}

const Icon = memo(function Icon({ kind }: { kind: Kind }) {
  // what is small in the drawing is shown larger here
  const half = kind === 'text' || kind === 'dot' ? 0.4 : 1
  return (
    <svg
      viewBox={`${-half} ${-0.62 * half} ${2 * half} ${1.24 * half}`}
      aria-hidden="true"
      focusable="false"
    >
      <PictureDrawing items={ICONS[kind]} />
    </svg>
  )
})

/** The tools beside the drawing */
function ForcePalette({
  tool,
  onTool,
}: {
  tool: Tool
  onTool: (tool: Tool) => void
}) {
  const { t } = useTranslation()
  const button = (kind: Kind, className = 'force-diagram-tool') => (
    <button
      key={kind}
      type="button"
      className={className}
      aria-pressed={tool === kind}
      onClick={() => onTool(kind)}
    >
      <Icon kind={kind} />
      <span>{t(KIND_NAMES[kind])}</span>
    </button>
  )
  return (
    <div
      className="force-diagram-palette"
      role="toolbar"
      aria-label={t('force_diagram_tools')}
    >
      <div className="force-diagram-main-tools">
        <button
          type="button"
          className="force-diagram-tool force-diagram-main"
          aria-pressed={tool === 'select'}
          onClick={() => onTool('select')}
        >
          <Cursor size={20} aria-hidden="true" />
          <span>{t('force_diagram_select')}</span>
        </button>
        {button('force', 'force-diagram-tool force-diagram-main')}
      </div>
      {PALETTE.map(({ title, kinds }) => (
        <div
          key={title}
          className="force-diagram-group"
          role="group"
          aria-label={t(title)}
        >
          <div className="force-diagram-group-title">{t(title)}</div>
          {kinds.map(kind => button(kind))}
        </div>
      ))}
    </div>
  )
}

export default memo(ForcePalette)
