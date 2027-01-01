import { memo, useId, useMemo } from 'react'
import MathText from '../../../../circuit-maker/frontend/js/components/math-text'
import {
  angleOf,
  Arc,
  forceEnds,
  Ink,
  inclineCorners,
  isBody,
  isLink,
  isSupport,
  isSurface,
  Item,
  linkPath,
  minus,
  plus,
  Point,
  polar,
  surfaceEnd,
} from '../model'
import {
  arcPath,
  bodyOutline,
  hatchPath,
  inclineArc,
  itemText,
  line,
  PT,
  springPath,
  supportShapes,
  tipCut,
  tipPath,
} from '../layout'
import { inLayers, isUnderAxles } from '../tikz-code'

// Drawn with y pointing up inside a flipped group; text is drawn outside it.
// Lines are as thick as in the document.
const THIN = 0.4 * PT
const THICK = 0.8 * PT
const VERY_THICK = 1.2 * PT
const DASHES = `${3 * PT} ${3 * PT}`

const inkClass = (ink: Ink) => `force-diagram-ink-${ink}`

function Arrow({
  from,
  to,
  width,
  dashed = false,
  both = false,
}: {
  from: Point
  to: Point
  width: number
  dashed?: boolean
  both?: boolean
}) {
  const way = angleOf(minus(to, from))
  const cut = polar(way, tipCut(width))
  return (
    <>
      <path
        d={line(both ? plus(from, cut) : from, minus(to, cut))}
        strokeWidth={width}
        strokeDasharray={dashed ? DASHES : undefined}
      />
      <path d={tipPath(to, way, width)} fill="currentColor" stroke="none" />
      {both && (
        <path
          d={tipPath(from, way + 180, width)}
          fill="currentColor"
          stroke="none"
        />
      )}
    </>
  )
}

function ArcShape({ arc }: { arc: Arc }) {
  const { at, start, end, radius } = arc
  const tip = plus(at, polar(end, radius))
  // the tip points along the end of the arc, as TikZ bends it
  const cut = (tipCut(THIN) / radius) * (180 / Math.PI)
  return (
    <>
      <path
        d={arcPath(at, radius, start, arc.arrow ? end - cut : end)}
        strokeWidth={THIN}
      />
      {arc.arrow && (
        <path
          d={tipPath(tip, end + 90 - cut / 2, THIN)}
          fill="currentColor"
          stroke="none"
        />
      )}
    </>
  )
}

function Shapes({
  items,
  item,
  hatch,
}: {
  items: Item[]
  item: Item
  hatch: string
}) {
  if (isSurface(item)) {
    return (
      <>
        <path d={hatchPath(item)} fill={hatch} stroke="none" />
        <path d={line(item.at, surfaceEnd(item))} strokeWidth={THICK} />
      </>
    )
  }
  if (isBody(item)) {
    return (
      <path
        d={bodyOutline(item)}
        strokeWidth={THICK}
        className={`force-diagram-fill-${item.fill}`}
      />
    )
  }
  if (isSupport(item)) {
    const shapes = supportShapes(item)
    return (
      <>
        <path d={shapes.hatch} fill={hatch} stroke="none" />
        <path
          d={shapes.body}
          strokeWidth={THICK}
          className="force-diagram-fill-grey"
        />
        {[...shapes.wheels, shapes.ground].map(d => (
          <path key={d} d={d} strokeWidth={THICK} />
        ))}
      </>
    )
  }
  if (isLink(item)) {
    const path = linkPath(items, item)
    if (!path) return null
    if (item.kind === 'spring') {
      return <path d={springPath(path, item.coils)} strokeWidth={THICK} />
    }
    if (item.kind === 'rod') {
      const d = line(path.a, path.b)
      return (
        <>
          <path
            d={d}
            strokeWidth={3 * PT + 2 * THICK}
            strokeLinecap="round"
            className="force-diagram-rod-edge"
          />
          <path
            d={d}
            strokeWidth={3 * PT}
            strokeLinecap="round"
            className="force-diagram-rod"
          />
        </>
      )
    }
    if (item.kind === 'dimension') {
      const across = angleOf(minus(path.b, path.a)) + 90
      // the bars at the ends, with the tips against them
      const bar = polar(across, 0.0882)
      const way = polar(across - 90, THIN)
      return (
        <>
          {[path.a, path.b].map((end, i) => (
            <path
              key={i}
              d={line(plus(end, bar), minus(end, bar))}
              strokeWidth={THIN}
            />
          ))}
          <Arrow
            from={plus(path.a, way)}
            to={minus(path.b, way)}
            width={THIN}
            both
          />
        </>
      )
    }
    if (item.kind === 'dashes') {
      return (
        <path
          d={line(path.a, path.b)}
          strokeWidth={THIN}
          strokeDasharray={DASHES}
        />
      )
    }
    if (!path.arc) return <path d={line(path.a, path.b)} strokeWidth={THICK} />
    const { centre, radius, start, end } = path.arc
    return (
      <path
        d={
          line(path.a, plus(centre, polar(start, radius))) +
          arcPath(centre, radius, start, end).replace('M', 'L') +
          line(path.b).replace('M', 'L')
        }
        strokeWidth={THICK}
      />
    )
  }
  switch (item.kind) {
    case 'incline': {
      const arc = inclineArc(item)
      return (
        <>
          <path
            d={`${line(...inclineCorners(item))}Z`}
            strokeWidth={THICK}
            className="force-diagram-slope"
          />
          {arc && <ArcShape arc={arc} />}
        </>
      )
    }
    case 'angle':
      return <ArcShape arc={item} />
    case 'force': {
      const [from, to] = forceEnds(items, item)
      return (
        <Arrow from={from} to={to} width={VERY_THICK} dashed={item.dashed} />
      )
    }
    case 'dot':
      return (
        <path
          d={`${arcPath(item.at, 0.06, 0, 360)}Z`}
          fill="currentColor"
          stroke="none"
        />
      )
    default:
      return null
  }
}

export const ItemDrawing = memo(function ItemDrawing({
  items,
  item,
  hatch,
  withText = true,
}: {
  items: Item[]
  item: Item
  /** The fill of the solid side of floors */
  hatch: string
  withText?: boolean
}) {
  const text = withText ? itemText(items, item) : null
  return (
    <g
      data-item={item.kind}
      className={item.kind === 'force' ? inkClass(item.ink) : undefined}
    >
      <g transform="scale(1 -1)" fill="none" stroke="currentColor">
        <Shapes items={items} item={item} hatch={hatch} />
      </g>
      {text && <MathText spot={text} />}
    </g>
  )
})

/** The lines of the solid side, 3pt apart as in TikZ */
export function Hatch({ id }: { id: string }) {
  const size = 3 * PT
  return (
    <pattern id={id} width={size} height={size} patternUnits="userSpaceOnUse">
      <path
        className="force-diagram-hatch"
        d={`M${-size} ${-size}L${2 * size} ${2 * size}M${-size} 0L0 ${size}M0 ${-size}L${2 * size} ${size}`}
        stroke="currentColor"
        strokeWidth={THIN}
      />
    </pattern>
  )
}

/** All the items of a picture, inside an svg with 1 cm for a unit */
export default function PictureDrawing({
  items,
  only,
  withText = true,
}: {
  items: Item[]
  /** The one item to draw; the others are where its ends are */
  only?: Item
  withText?: boolean
}) {
  const id = `hatch${useId().replace(/[^\w-]/g, '')}`
  const sorted = useMemo(() => inLayers(only ? [only] : items), [items, only])
  const draw = (item: Item) => (
    <ItemDrawing
      key={item.id}
      items={items}
      item={item}
      hatch={`url(#${id})`}
      withText={withText}
    />
  )
  return (
    <>
      <defs>
        <Hatch id={id} />
      </defs>
      {sorted.filter(isUnderAxles).map(draw)}
      {sorted.map(
        item =>
          item.kind === 'pulley' && (
            <circle
              key={item.id}
              cx={item.at.x}
              cy={-item.at.y}
              r={0.05}
              fill="currentColor"
            />
          )
      )}
      {sorted.filter(item => !isUnderAxles(item)).map(draw)}
    </>
  )
}
