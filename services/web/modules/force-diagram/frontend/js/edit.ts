// Everything the canvas does to a picture, without React
import {
  Anchor,
  anchorPoint,
  angleOf,
  apart,
  Body,
  clamp,
  cos,
  distance,
  findBody,
  Force,
  forceEnds,
  Incline,
  inclineCorners,
  isBody,
  isLink,
  isNote,
  isOn,
  isSupport,
  isSurface,
  Item,
  Kind,
  LIMITS,
  Link,
  linkPath,
  LinkKind,
  minus,
  plus,
  Point,
  polar,
  round,
  roundPoint,
  samePoint,
  SIDES,
  sin,
  slopeLength,
  slopeTurn,
  Spot,
  spotPoint,
  surfaceEnd,
  surfaceNormal,
  turn,
  upSlope,
} from './model'
import { itemBox, itemText } from './layout'

/** The drawing area, in centimetres */
export const AREA = { width: 24, height: 16 }
/** Free points keep to this grid */
export const GRID = 0.25
/** What the arrow keys move by */
export const STEP = 0.5

const limited = ({ x, y }: Point): Point => ({
  x: clamp(x, [0, AREA.width]),
  y: clamp(y, [0, AREA.height]),
})
const onGrid = (point: Point) => limited(roundPoint(point, GRID))

type Segment = { a: Point; b: Point }

/** The lines of an item that other things can stand on or hang from */
function linesOf(items: Item[], item: Item): Segment[] {
  if (isSurface(item)) return [{ a: item.at, b: surfaceEnd(item) }]
  if (item.kind === 'incline') {
    const [sharp, top, end] = inclineCorners(item)
    return [
      { a: sharp, b: top },
      { a: sharp, b: end },
      { a: top, b: end },
    ]
  }
  if (item.kind === 'rod') {
    const path = linkPath(items, item)
    return path ? [{ a: path.a, b: path.b }] : []
  }
  return []
}

/** The nearest place on a line, and how far along it is */
function onSegment(point: Point, { a, b }: Segment) {
  const length = distance(a, b)
  const way = { x: (b.x - a.x) / (length || 1), y: (b.y - a.y) / (length || 1) }
  const along = clamp((point.x - a.x) * way.x + (point.y - a.y) * way.y, [
    0,
    length,
  ])
  const at = plus(a, { x: way.x * along, y: way.y * along })
  return { at, along, gap: distance(at, point), length, way }
}

const isOnSegment = (point: Point, segment: Segment) =>
  onSegment(point, segment).gap < 0.02

/** Points that attract the end of a line: tips, corners and ends */
function cornersOf(item: Item): Point[] {
  if (isSurface(item)) return [item.at, surfaceEnd(item)]
  if (item.kind === 'incline') return inclineCorners(item)
  if (isSupport(item) || item.kind === 'dot') return [item.at]
  if (isLink(item)) {
    return [item.a, item.b].filter((spot): spot is Point => !isOn(spot))
  }
  return []
}

/** A point beside everything that is near, or on the grid */
export function snapPoint(point: Point, items: Item[], reach = 0.25): Point {
  let best: { at: Point; gap: number } | null = null
  for (const corner of items.flatMap(cornersOf)) {
    const gap = distance(corner, point)
    if (gap < reach && (!best || gap < best.gap)) best = { at: corner, gap }
  }
  if (best) return best.at
  const grid = onGrid(point)
  for (const segment of items.flatMap(item => linesOf(items, item))) {
    const near = onSegment(point, segment)
    if (near.gap >= reach || (best && near.gap >= best.gap)) continue
    const step = clamp(round(near.along, GRID), [0, near.length])
    best = {
      gap: near.gap,
      at:
        onSegment(grid, segment).gap < 0.005
          ? grid
          : roundPoint(
              plus(segment.a, { x: near.way.x * step, y: near.way.y * step })
            ),
    }
  }
  return best ? best.at : grid
}

/** Where a body could be held or pushed, near a point */
function bodySpot(
  point: Point,
  items: Item[],
  reach: number,
  forLine: boolean,
  forRope: boolean
): Spot | null {
  const bodies = items.filter(isBody).filter(body => {
    // a rope goes over a pulley and doesn't end there
    if (forRope && body.kind === 'pulley') return false
    const way = minus(point, body.at)
    if (body.kind !== 'block') {
      return Math.hypot(way.x, way.y) < body.width / 2 + reach
    }
    const along = Math.abs(way.x * cos(body.angle) + way.y * sin(body.angle))
    const across = Math.abs(way.y * cos(body.angle) - way.x * sin(body.angle))
    return along < body.width / 2 + reach && across < body.height / 2 + reach
  })
  if (bodies.length === 0) return null
  // the one drawn last is on top
  const body = bodies.reduce((a, b) =>
    distance(b.at, point) <= distance(a.at, point) ? b : a
  )
  const middle: Anchor = forLine && body.kind !== 'pulley' ? 'auto' : 'center'
  const sides = SIDES.map(anchor => ({
    anchor: anchor as Anchor,
    gap: distance(anchorPoint(body, anchor), point),
  }))
  const nearest = sides.reduce((a, b) => (b.gap < a.gap ? b : a))
  const toMiddle = distance(body.at, point)
  return {
    of: body.id,
    anchor: toMiddle <= nearest.gap * 1.1 ? middle : nearest.anchor,
  }
}

/** Where a line or an arrow starts or ends for a pointer that is here */
export function snapSpot(
  point: Point,
  items: Item[],
  kind: Kind,
  reach = 0.25
): Spot {
  if (kind !== 'floor' && kind !== 'ceiling' && kind !== 'wall') {
    if (kind !== 'dimension') {
      const spot = bodySpot(
        point,
        items,
        Math.min(reach, 0.3),
        kind !== 'force',
        kind === 'rope'
      )
      if (spot) return spot
    } else {
      // measures reach the corners of a block
      for (const body of items.filter(isBody)) {
        for (const anchor of [
          ...SIDES,
          'center',
          'north east',
          'north west',
          'south east',
          'south west',
        ] as const) {
          const at = anchorPoint(body, anchor)
          if (distance(at, point) < reach) return roundPoint(at)
        }
      }
    }
  }
  return snapPoint(point, items, reach)
}

/**
 * Puts a block or a ball on the floor, slope or block that it is near, turned
 * like it. On the grid when there is none.
 */
export function rest(
  body: Body,
  point: Point,
  items: Item[],
  reach = 0.5
): Body {
  const free = {
    ...body,
    at: onGrid(point),
    angle: body.kind === 'block' ? body.angle : 0,
  }
  if (body.kind === 'pulley') return free
  const half = body.height / 2
  type Place = { segment: Segment; normal: number; tilt: number }
  const places: Place[] = items.flatMap((item): Place[] => {
    if (item.id === body.id) return []
    if (item.kind === 'floor') {
      return [
        {
          segment: { a: item.at, b: surfaceEnd(item) },
          normal: 90,
          tilt: 0,
        },
      ]
    }
    if (item.kind === 'incline') {
      const [sharp, top] = inclineCorners(item)
      return [
        {
          segment: { a: sharp, b: top },
          normal: upSlope(item) + (item.flip ? -90 : 90),
          tilt: slopeTurn(item),
        },
      ]
    }
    if (item.kind === 'block' && !liesOn(items, item, body.id)) {
      return [
        {
          segment: {
            a: anchorPoint(item, 'north west'),
            b: anchorPoint(item, 'north east'),
          },
          normal: item.angle + 90,
          tilt: item.angle,
        },
      ]
    }
    return []
  })
  let best: { body: Body; gap: number } | null = null
  for (const { segment, normal, tilt } of places) {
    const { at, along, gap, way, length } = onSegment(point, segment)
    // from just under the surface to a bit above where it would lie
    const up = polar(normal, 1)
    const height = (point.x - at.x) * up.x + (point.y - at.y) * up.y
    if (
      gap > half + reach ||
      height < -0.3 ||
      // beside the end of a floor is not on it
      Math.abs(gap - Math.abs(height)) > 0.05 ||
      (best && Math.abs(height - half) >= best.gap)
    ) {
      continue
    }
    const step = clamp(round(along, 0.1), [0, length])
    const foot = plus(segment.a, { x: way.x * step, y: way.y * step })
    best = {
      gap: Math.abs(height - half),
      body: {
        ...body,
        at: roundPoint(plus(foot, polar(normal, half))),
        angle: body.kind === 'block' ? round(tilt, 0.1) : 0,
      },
    }
  }
  if (best) return best.body
  // lifted from a slope it is straight again
  const was = supportUnder(items, body)
  return was && was.tilt ? { ...free, angle: 0 } : free
}

/** What a body lies on now, and how far along it is */
function supportUnder(items: Item[], body: Body) {
  if (body.kind === 'pulley') return null
  for (const item of items) {
    if (item.id === body.id) continue
    let a: Point
    let b: Point
    let tilt: number
    if (item.kind === 'floor') {
      ;[a, b, tilt] = [item.at, surfaceEnd(item), 0]
    } else if (item.kind === 'incline') {
      const corners = inclineCorners(item)
      ;[a, b, tilt] = [corners[0], corners[1], slopeTurn(item)]
    } else if (item.kind === 'block') {
      ;[a, b] = [
        anchorPoint(item, 'north west'),
        anchorPoint(item, 'north east'),
      ]
      tilt = item.angle
    } else continue
    if (body.kind === 'block' && apart(body.angle, tilt) > 0.2) continue
    const foot = plus(body.at, polar(tilt - 90, body.height / 2))
    const near = onSegment(foot, { a, b })
    if (near.gap < 0.03) return { item, along: near.along, tilt }
  }
  return null
}

/** Whether a body lies on another one, or on one that lies on it */
function liesOn(items: Item[], body: Body, id: number): boolean {
  for (let now: Body = body, i = 0; i < items.length; i++) {
    const under = supportUnder(items, now)
    if (!under || !isBody(under.item)) return false
    if (under.item.id === id) return true
    now = under.item
  }
  return false
}

/** The bodies that hang on a body or pulley by an upright line */
function hangingFrom(items: Item[], id: number): Body[] {
  return items.filter(isLink).flatMap(link => {
    if (link.kind === 'dimension' || link.kind === 'dashes') return []
    const path = linkPath(items, link)
    if (!path) return []
    const result: Body[] = []
    for (const [spot, other, end, from] of [
      [
        link.b,
        link.a,
        path.b,
        path.arc
          ? plus(path.arc.centre, polar(path.arc.end, path.arc.radius))
          : path.a,
      ],
      [
        link.a,
        link.b,
        path.a,
        path.arc
          ? plus(path.arc.centre, polar(path.arc.start, path.arc.radius))
          : path.b,
      ],
    ] as const) {
      const holder = link.over ?? (isOn(other) ? other.of : null)
      if (holder !== id || !isOn(spot)) continue
      const body = findBody(items, spot.of)
      if (body && Math.abs(end.x - from.x) < 0.03 && end.y < from.y) {
        result.push(body)
      }
    }
    return result
  })
}

/** Where the lines at a body leave it: the ropes of `tension` and others */
function waysFrom(items: Item[], id: number) {
  return items.filter(isLink).flatMap(link => {
    const path = linkPath(items, link)
    if (!path || link.kind === 'dimension' || link.kind === 'dashes') return []
    const touch = (angle: number) =>
      plus(path.arc!.centre, polar(angle, path.arc!.radius))
    return [
      {
        link,
        end: 'a' as const,
        from: path.a,
        to: path.arc ? touch(path.arc.start) : path.b,
      },
      {
        link,
        end: 'b' as const,
        from: path.b,
        to: path.arc ? touch(path.arc.end) : path.a,
      },
    ]
      .filter(({ link, end }) => {
        const spot = link[end]
        return isOn(spot) && spot.of === id
      })
      .map(({ link, end, from, to }) => ({
        link,
        end,
        gap: distance(from, to),
        way: turn(round(angleOf(minus(to, from)), 0.1)),
      }))
  })
}

/** Keeps the arrows that were drawn along a rope on it after a change */
function alongRopes(before: Item[], after: Item[]): Item[] {
  if (before === after) return after
  return after.map(item => {
    if (item.kind !== 'force' || !isOn(item.at)) return item
    const was = before.find(({ id }) => id === item.id)
    if (was?.kind !== 'force' || !isOn(was.at) || was.at.of !== item.at.of) {
      return item
    }
    const rope = waysFrom(before, item.at.of).find(
      ({ way }) => apart(way, was.angle) < 0.3
    )
    const now =
      rope &&
      waysFrom(after, item.at.of).find(
        ({ link, end }) => link.id === rope.link.id && end === rope.end
      )
    return now ? { ...item, angle: now.way } : item
  })
}

/**
 * Moves an item and everything that stands on it, hangs from it or ends on it.
 */
export const moveItem = (items: Item[], id: number, dx: number, dy: number) =>
  alongRopes(items, moveWith(items, id, dx, dy))

function moveWith(items: Item[], id: number, dx: number, dy: number): Item[] {
  if (dx === 0 && dy === 0) return items
  const moved = new Map<number, Item>()
  const by = ({ x, y }: Point) => ({ x: round(x + dx), y: round(y + dy) })
  const now = (item: Item) => moved.get(item.id) ?? item
  const visit = (item: Item, whole: boolean) => {
    if (whole) {
      if (moved.has(item.id) && !isLink(item)) return
      moved.set(item.id, movedBy(item, by))
    }
    // points that lie on it go along
    const lines = linesOf(items, item)
    // a support slides along its beam and does not pull it
    const points = isSupport(item) ? [] : cornersOf(item)
    const touches = (spot: Spot) =>
      !isOn(spot) &&
      (points.some(point => samePoint(point, spot)) ||
        lines.some(line => isOnSegment(spot, line)))
    for (const other of items) {
      // of the lines only a beam carries something
      if (other.id === item.id || (isLink(item) && item.kind !== 'rod'))
        continue
      if (isLink(other)) {
        const link = now(other) as Link
        moved.set(other.id, {
          ...link,
          a: touches(other.a) ? by(other.a as Point) : link.a,
          b: touches(other.b) ? by(other.b as Point) : link.b,
        })
      } else if (other.kind === 'force') {
        if (touches(other.at) && !moved.has(other.id)) {
          moved.set(other.id, { ...other, at: by(other.at as Point) })
        }
      } else if (isBody(other)) {
        if (supportUnder(items, other)?.item.id === item.id) visit(other, true)
      } else if (!moved.has(other.id) && touches(other.at)) {
        // a floor does not go along with what stands on it
        if (
          !isSurface(other) &&
          (isSurface(item) || other.kind !== 'incline')
        ) {
          visit(other, true)
        }
      }
    }
    if (isBody(item)) {
      for (const body of hangingFrom(items, item.id)) visit(body, true)
    }
  }
  const item = items.find(item => item.id === id)
  if (!item) return items
  visit(item, true)
  return items.map(now)
}

function movedBy(item: Item, by: (point: Point) => Point): Item {
  if (isLink(item)) {
    return {
      ...item,
      a: isOn(item.a) ? item.a : by(item.a),
      b: isOn(item.b) ? item.b : by(item.b),
    }
  }
  if (item.kind === 'force') {
    return isOn(item.at) ? item : { ...item, at: by(item.at) }
  }
  return { ...item, at: by(item.at) }
}

/** The point that a drag moves, or null for what hangs on other items only */
export function grip(item: Item): Point | null {
  if (isLink(item)) {
    if (!isOn(item.a)) return item.a
    return isOn(item.b) ? null : item.b
  }
  if (item.kind === 'force') return isOn(item.at) ? null : item.at
  return item.at
}

/** Moves an item so that its grip comes to a point, where it finds its place */
export const dragItem = (items: Item[], id: number, to: Point) =>
  alongRopes(items, dragTo(items, id, to))

function dragTo(items: Item[], id: number, to: Point): Item[] {
  const item = items.find(item => item.id === id)
  const from = item && grip(item)
  if (!item || !from) return items
  const others = items.filter(other => other.id !== id)
  if (isBody(item)) {
    const placed = rest(item, to, items)
    const moved = moveWith(
      items,
      id,
      placed.at.x - item.at.x,
      placed.at.y - item.at.y
    )
    return turnWith(moved, id, placed.angle - item.angle)
  }
  const isLong = isLink(item) || isSurface(item)
  // the ends of an item that lie on it would hold it where it is
  const free = isLong || item.kind === 'incline' ? [] : others
  const at =
    item.kind === 'incline'
      ? snapPoint(
          to,
          others.filter(other => isSurface(other))
        )
      : item.kind === 'text'
        ? limited(roundPoint(to, 0.1))
        : snapPoint(to, free)
  return moveWith(items, id, at.x - from.x, at.y - from.y)
}

/** Turns a block, and the arrows on it that go along or across its sides */
function turnWith(items: Item[], id: number, by: number): Item[] {
  const body = findBody(items, id)
  if (!body || body.kind !== 'block' || Math.abs(by) < 0.05) return items
  const angle = round(body.angle + by, 0.1)
  const isStraight = (force: Force) => {
    const off = turn(force.angle - body.angle) % 90
    return off < 0.1 || off > 89.9
  }
  const weight = items.find(
    (item): item is Force =>
      item.kind === 'force' &&
      isOn(item.at) &&
      item.at.of === id &&
      item.angle === 270
  )
  return items.map(item => {
    if (item.id === id) return { ...body, angle }
    if (
      item.kind !== 'force' ||
      !isOn(item.at) ||
      item.at.of !== id ||
      // weight stays weight
      item.angle === 270 ||
      !isStraight(item)
    ) {
      return item
    }
    const way = turn(round(item.angle + by, 0.1))
    // a part of the weight, and what balances it, keeps its true length
    const share = (direction: number) =>
      weight ? Math.abs(weight.length * cos(direction - 270)) : NaN
    const follows = Math.abs(share(item.angle) - item.length) < 0.06
    return {
      ...item,
      angle: way,
      length: follows ? clamp(round(share(way)), LIMITS.length) : item.length,
    }
  })
}

/** Gives an incline another shape, and takes along what stands on it */
export function changeIncline(items: Item[], next: Incline): Item[] {
  const before = items.find(item => item.id === next.id)
  if (before?.kind !== 'incline') return items
  const from = inclineCorners(before)
  const to = inclineCorners(next)
  const way = (corners: Point[]) => angleOf(minus(corners[1], corners[0]))
  const [oldWay, newWay] = [way(from), way(to)]
  const by = newWay - oldWay
  const longest = slopeLength(next)
  // a place on the slope stays as far from the corner as it was
  const map = (point: Point): Point => {
    if (samePoint(point, from[2])) return roundPoint(to[2])
    if (samePoint(point, from[1])) return roundPoint(to[1])
    if (isOnSegment(point, { a: from[0], b: from[1] })) {
      const along = Math.min(distance(point, from[0]), longest)
      return roundPoint(plus(next.at, polar(newWay, along)))
    }
    return point
  }
  let result = items.map((item): Item => {
    if (item.id === next.id) return next
    if (isLink(item)) {
      return {
        ...item,
        a: isOn(item.a) ? item.a : map(item.a),
        b: isOn(item.b) ? item.b : map(item.b),
      }
    }
    if (item.kind === 'force') {
      return isOn(item.at) ? item : { ...item, at: map(item.at) }
    }
    if (isSupport(item) || isNote(item)) return { ...item, at: map(item.at) }
    return item
  })
  const tilt = slopeTurn(next) - slopeTurn(before)
  const normal = newWay + (next.flip ? -90 : 90)
  for (const body of items.filter(isBody)) {
    const under = supportUnder(items, body)
    if (under?.item.id === next.id) {
      const at = roundPoint(
        plus(
          plus(next.at, polar(newWay, Math.min(under.along, longest))),
          polar(normal, body.height / 2)
        )
      )
      const now = findBody(result, body.id)!
      result = moveWith(result, body.id, at.x - now.at.x, at.y - now.at.y)
      result =
        next.flip === before.flip
          ? turnWith(result, body.id, tilt)
          : mirrored(result, body.id, slopeTurn(next))
    } else if (body.kind === 'pulley' && isHeldAt(items, body, from[1])) {
      // the pulley at the top turns with the slope
      const off = minus(body.at, from[1])
      const angle = angleOf(off)
      const at = roundPoint(
        plus(
          to[1],
          polar(
            next.flip === before.flip ? angle + by : 180 - angle,
            Math.hypot(off.x, off.y)
          )
        )
      )
      result = moveWith(result, body.id, at.x - body.at.x, at.y - body.at.y)
    }
  }
  return result
}

const isHeldAt = (items: Item[], body: Body, point: Point) =>
  items.some(
    item =>
      isLink(item) &&
      item.kind !== 'rope' &&
      [
        [item.a, item.b],
        [item.b, item.a],
      ].some(
        ([near, far]) =>
          isOn(near) &&
          near.of === body.id &&
          !isOn(far) &&
          samePoint(far, point)
      )
  )

const MIRRORED: Partial<Record<Anchor, Anchor>> = {
  east: 'west',
  west: 'east',
  'north east': 'north west',
  'north west': 'north east',
  'south east': 'south west',
  'south west': 'south east',
}
/** A body on a slope that now rises the other way, with its arrows */
function mirrored(items: Item[], id: number, angle: number): Item[] {
  const spot = <S extends Spot>(spot: S): S =>
    isOn(spot) && spot.of === id
      ? { ...spot, anchor: MIRRORED[spot.anchor] ?? spot.anchor }
      : spot
  return items.map(item => {
    if (item.id === id) return { ...item, angle } as Item
    if (isLink(item)) return { ...item, a: spot(item.a), b: spot(item.b) }
    if (item.kind === 'force' && isOn(item.at) && item.at.of === id) {
      return { ...item, at: spot(item.at), angle: turn(180 - item.angle) }
    }
    return item
  })
}

/** Changes a body; one that lies on something keeps its bottom there */
export function changeBody(items: Item[], next: Body): Item[] {
  const before = findBody(items, next.id)
  if (!before) return items
  if (next.kind !== 'block') next = { ...next, height: next.width }
  const under = supportUnder(items, before)
  const changed = items.map(item =>
    item.id === next.id ? { ...next, angle: before.angle } : item
  )
  if (under && next.height !== before.height) {
    const up = polar(under.tilt + 90, (next.height - before.height) / 2)
    const at = roundPoint(plus(before.at, up))
    // what stands on a block that grows goes up with it
    const top = polar(under.tilt + 90, next.height - before.height)
    const risen = items
      .filter(isBody)
      .filter(body => supportUnder(items, body)?.item.id === next.id)
      .reduce((all, body) => moveWith(all, body.id, top.x, top.y), changed)
    return risen.map(item =>
      item.id === next.id ? ({ ...item, at } as Item) : item
    )
  }
  return turnWith(changed, next.id, next.angle - before.angle)
}

/** Puts in a new item, or a changed one in place of the old */
export function putItem(items: Item[], item: Item): Item[] {
  const before = items.find(({ id }) => id === item.id)
  if (!before) return [...items, item]
  if (item.kind === 'incline') {
    return alongRopes(items, changeIncline(items, item))
  }
  if (isBody(item)) return alongRopes(items, changeBody(items, item))
  const after = items.map(other => (other.id === item.id ? item : other))
  // an arrow that is turned by hand is not on its rope any more
  return item.kind === 'force' ? after : alongRopes(items, after)
}

/** Takes out an item, with the lines and arrows that only it held */
export function removeItem(items: Item[], id: number): Item[] {
  return items.flatMap((item): Item[] => {
    if (item.id === id) return []
    if (isLink(item)) {
      if ([item.a, item.b].some(spot => isOn(spot) && spot.of === id)) return []
      return [item.over === id ? { ...item, over: null } : item]
    }
    if (item.kind === 'force' && isOn(item.at) && item.at.of === id) return []
    return [item]
  })
}

export const nextId = (items: Item[]) =>
  Math.max(0, ...items.map(({ id }) => id)) + 1

function nextMass(items: Item[]) {
  const labels = items.map(item => ('label' in item ? item.label : ''))
  if (!items.some(item => isBody(item) && item.kind !== 'pulley')) return 'm'
  let n = 2
  while (labels.includes(`m_${n}`)) n++
  return `m_${n}`
}

/** A new item at a point */
export function newItem(kind: Kind, point: Point, items: Item[]): Item {
  const id = nextId(items)
  const at = snapPoint(point, items)
  switch (kind) {
    case 'block':
      return rest(
        {
          id,
          kind,
          at,
          width: 1.4,
          height: 1,
          angle: 0,
          label: nextMass(items),
          place: 'auto',
          fill: 'grey',
        },
        point,
        items
      )
    case 'ball':
    case 'pulley':
      return rest(
        {
          id,
          kind,
          at,
          width: kind === 'ball' ? 0.9 : 1,
          height: kind === 'ball' ? 0.9 : 1,
          angle: 0,
          label: kind === 'ball' ? nextMass(items) : '',
          place: 'auto',
          fill: 'grey',
        },
        point,
        items
      )
    case 'incline':
      return {
        id,
        kind,
        at: snapPoint(
          { x: Math.min(point.x, AREA.width - 6), y: point.y },
          items.filter(isSurface)
        ),
        base: 6,
        angle: 30,
        flip: false,
        label: '\\theta',
      }
    case 'pin':
    case 'roller':
      return { id, kind, at, angle: 0 }
    case 'angle':
      return {
        id,
        kind,
        at,
        ...angleHere(at, items),
        radius: 1,
        arrow: false,
        label: '\\theta',
      }
    case 'dot':
      return { id, kind, at, label: '', place: 'above' }
    default:
      return {
        id,
        kind: 'text',
        at: limited(roundPoint(point, 0.1)),
        label: 'A',
        place: 'above',
      }
  }
}

/** The smallest angle between two lines that meet at a point */
function angleHere(at: Point, items: Item[]) {
  const ways: number[] = []
  const add = (way: number) => {
    if (!ways.some(other => apart(way, other) < 0.5)) ways.push(way)
  }
  for (const item of items) {
    const segments = isLink(item)
      ? [linkPath(items, item)].flatMap(path =>
          path && !path.arc && item.kind !== 'dimension' ? [path] : []
        )
      : linesOf(items, item)
    for (const { a, b } of segments) {
      if (!isOnSegment(at, { a, b })) continue
      if (!samePoint(at, b)) add(angleOf(minus(b, at)))
      if (!samePoint(at, a)) add(angleOf(minus(a, at)))
    }
  }
  let best = { start: 0, end: 45 }
  let smallest = 360
  for (const from of ways) {
    for (const to of ways) {
      const sweep = turn(to - from)
      if (sweep > 0.5 && sweep < smallest - 0.01 && sweep <= 180) {
        smallest = sweep
        const start = round(from, 0.1)
        best = { start, end: round(start + sweep, 0.1) }
      }
    }
  }
  return best
}

/** Directions that an arrow snaps to: every 15 degrees, and its body's sides */
export function snapWay(way: number, spot: Spot, items: Item[]) {
  const body = isOn(spot) ? findBody(items, spot.of) : undefined
  if (body?.angle) {
    const own = [0, 90, 180, 270].map(angle => turn(body.angle + angle))
    const near = own.find(angle => apart(angle, way) < 5)
    if (near !== undefined) return round(near, 0.1)
  }
  // the line that it starts on
  const point = spotPoint(items, spot)
  for (const item of items) {
    for (const segment of linesOf(items, item)) {
      if (isBody(item) || !isOnSegment(point, segment)) continue
      const along = angleOf(minus(segment.b, segment.a))
      const near = [0, 90, 180, 270]
        .map(angle => turn(along + angle))
        .find(angle => apart(angle, way) < 5)
      if (near !== undefined) return round(near, 0.1)
    }
  }
  const coarse = turn(round(way, 15))
  return apart(coarse, way) < 4 ? coarse : turn(round(way, 1))
}

export type ForceLook = Pick<Force, 'ink'>

const nextForce = (items: Item[]) => {
  const labels = items.map(item => ('label' in item ? item.label : ''))
  if (!labels.includes('F')) return 'F'
  let n = 2
  while (labels.includes(`F_${n}`)) n++
  return `F_${n}`
}

/** A new arrow, drawn from a spot towards a point; null when it's too short */
export function newForce(
  from: Spot,
  to: Point,
  items: Item[],
  look: ForceLook,
  id = nextId(items)
): Force | null {
  const start = spotPoint(items, from)
  const length = distance(start, to)
  if (length < 0.25) return null
  return {
    id,
    kind: 'force',
    at: from,
    angle: snapWay(angleOf(minus(to, start)), from, items),
    length: clamp(round(length, 0.1), LIMITS.length),
    into: false,
    label: nextForce(items),
    place: 'auto',
    dashed: false,
    ...look,
  }
}

const sameSpot = (a: Spot, b: Spot) =>
  isOn(a) ? isOn(b) && a.of === b.of : !isOn(b) && samePoint(a, b)

/** The pulley at a point, for a rope that goes over it */
export const pulleyAt = (point: Point, items: Item[]) =>
  items
    .filter(isBody)
    .find(
      body =>
        body.kind === 'pulley' &&
        distance(body.at, point) < body.width / 2 + 0.1
    ) ?? null

/** A new line or surface; null when it would have no length */
export function newLine(
  kind: LinkKind | 'floor' | 'ceiling' | 'wall',
  from: Spot,
  to: Spot,
  items: Item[],
  over: number | null = null
): Item | null {
  const id = nextId(items)
  if (kind === 'floor' || kind === 'ceiling' || kind === 'wall') {
    if (isOn(from) || isOn(to)) return null
    const isWall = kind === 'wall'
    const [low, high] = isWall ? [from.y, to.y] : [from.x, to.x]
    const length = round(Math.abs(high - low))
    if (length < LIMITS.length[0]) return null
    return {
      id,
      kind,
      at: isWall
        ? { x: from.x, y: Math.min(low, high) }
        : { x: Math.min(low, high), y: from.y },
      length,
      solid: 'left',
    }
  }
  if (sameSpot(from, to)) return null
  const link: Link = {
    id,
    kind,
    a: from,
    b: to,
    over: kind === 'rope' ? over : null,
    coils: 10,
    label: kind === 'spring' ? 'k' : kind === 'dimension' ? 'L' : '',
    side: 'left',
  }
  return linkPath(items, link) ? link : { ...link, over: null }
}

// ------------------------------------------------------------ whole forces

export const QUICK_FORCES = [
  'weight',
  'normal',
  'friction',
  'tension',
  'push',
] as const
export type QuickForce = (typeof QUICK_FORCES)[number]

const WEIGHT = 1.8

const forcesOn = (items: Item[], body: Body) =>
  items.filter(
    (item): item is Force =>
      item.kind === 'force' && isOn(item.at) && item.at.of === body.id
  )

/** The usual forces on a body, where they belong */
export function quickForce(
  name: QuickForce,
  body: Body,
  items: Item[],
  look: ForceLook
): Force[] {
  const weight = forcesOn(items, body).find(({ angle }) => angle === 270)
  const size = weight?.length ?? WEIGHT
  const base = {
    kind: 'force' as const,
    into: false,
    place: 'auto' as const,
    dashed: false,
    ...look,
  }
  const at = (anchor: Anchor): Spot => ({ of: body.id, anchor })
  const first = nextId(items)
  const under = supportUnder(items, body)
  const tilt = under?.tilt ?? body.angle
  const mass = /^[mM](_(?:\w|\{[^{}]*\}))?$/.test(body.label.trim())
    ? body.label.trim()
    : 'm'
  switch (name) {
    case 'weight':
      return [
        {
          ...base,
          id: first,
          at: at('center'),
          angle: 270,
          length: WEIGHT,
          label: `${mass}g`.replace(/^(m_\w)g$/i, '$1 g'),
        },
      ]
    case 'normal':
      return [
        {
          ...base,
          id: first,
          at: at('center'),
          angle: turn(round(tilt + 90, 0.1)),
          length: clamp(round(size * cos(tilt)), LIMITS.length),
          label: 'N',
        },
      ]
    case 'friction': {
      // against sliding down, or against a push to the right
      const way = tilt < 0 ? 180 + tilt : tilt > 0 ? tilt : 180
      return [
        {
          ...base,
          id: first,
          // along what it lies on, from the corner in front
          at: at(
            body.kind !== 'block'
              ? 'south'
              : apart(way, body.angle) < 90
                ? 'south east'
                : 'south west'
          ),
          angle: turn(round(way, 0.1)),
          length: clamp(
            round(size * Math.abs(sin(tilt))) || 1.2,
            LIMITS.length
          ),
          label: 'f',
          // beside the slope, not on it
          place: tilt ? 'above' : 'auto',
        },
      ]
    }
    case 'tension': {
      const ropes = waysFrom(items, body.id).filter(
        ({ link }) => link.kind === 'rope'
      )
      if (ropes.length === 0) {
        return [
          {
            ...base,
            id: first,
            at: at('north'),
            angle: 90,
            length: 1.6,
            label: 'T',
          },
        ]
      }
      return ropes.map(({ link, end, gap, way }, i) => {
        const spot = link[end]
        return {
          ...base,
          id: first + i,
          // from the edge where the rope is, or along it from the centre
          at: isOn(spot) && spot.anchor !== 'auto' ? spot : at('center'),
          angle: way,
          length: clamp(round(Math.min(1.6, gap * 0.7), 0.1), LIMITS.length),
          label: link.label || (ropes.length > 1 ? `T_${i + 1}` : 'T'),
        }
      })
    }
    case 'push':
      return [
        {
          ...base,
          id: first,
          at: at('west'),
          angle: turn(round(tilt, 0.1)),
          length: 1.5,
          into: true,
          label: nextForce(items),
        },
      ]
  }
}

/** Adds arrows, but none that is there already */
export function addForces(items: Item[], forces: Force[]): Item[] {
  const isThere = (force: Force) =>
    items.some(
      item =>
        item.kind === 'force' &&
        sameSpot(item.at, force.at) &&
        item.angle === force.angle &&
        item.into === force.into
    )
  const added = forces.filter(force => !isThere(force))
  return added.length > 0 ? [...items, ...added] : items
}

const withSubscript = (label: string, letter: string) => {
  const plain = label
    .trim()
    .replace(
      /^\\(?:vec|mathbf|boldsymbol)\s*(\{([^{}]*)\}|\w)$/,
      (_, all, inside) => inside ?? all
    )
  const match = /^(.*?)_(?:\{([^{}]*)\}|(\w))$/.exec(plain)
  return match
    ? `${match[1]}_{${match[2] ?? match[3]}${letter}}`
    : `${plain}_${letter}`
}

/**
 * The two parts of a force: along and across its body when that is tilted, or
 * else level and upright. Empty when the force has only one part.
 */
export function components(force: Force, items: Item[]): Force[] {
  const body = isOn(force.at) ? findBody(items, force.at.of) : undefined
  const under = body && supportUnder(items, body)
  const tilt = under?.tilt ?? body?.angle ?? 0
  const slope = under?.item.kind === 'incline' ? under.item : null
  const along = force.length * cos(force.angle - tilt)
  const across = force.length * sin(force.angle - tilt)
  if (Math.abs(along) < 0.1 || Math.abs(across) < 0.1) return []
  const id = nextId(items)
  const named = slope?.label.trim() && force.angle === 270
  const name = (isAlong: boolean) => {
    const label = force.label.trim()
    if (!label) return ''
    if (named) {
      return `${label}${isAlong ? '\\sin' : '\\cos'}${/^\\/.test(slope!.label.trim()) ? '' : ' '}${slope!.label.trim()}`
    }
    if (tilt)
      return withSubscript(label, isAlong ? '\\parallel' : '\\perp').replace(
        /_\\/,
        '_\\'
      )
    return withSubscript(label, isAlong ? 'x' : 'y')
  }
  return [along, across].map((length, i) => ({
    ...force,
    id: id + i,
    angle: turn(round(tilt + (i ? 90 : 0) + (length < 0 ? 180 : 0), 0.1)),
    length: clamp(round(Math.abs(length)), LIMITS.length),
    label: name(i === 0),
    place: 'auto',
    dashed: true,
    into: false,
  }))
}

// ------------------------------------------------------- handles and presses

export type Handle = { name: string; at: Point }

/** The points of a selected item that can be dragged */
export function handlesOf(items: Item[], item: Item): Handle[] {
  if (isLink(item)) {
    const path = linkPath(items, item)
    const a = path?.a ?? spotPoint(items, item.a)
    const b = path?.b ?? spotPoint(items, item.b)
    return [
      { name: 'b', at: b },
      { name: 'a', at: a },
    ]
  }
  if (item.kind === 'force') {
    const [start, end] = forceEnds(items, item)
    return [
      { name: item.into ? 'at' : 'end', at: end },
      { name: item.into ? 'end' : 'at', at: start },
    ]
  }
  if (isSurface(item)) {
    return [
      { name: 'b', at: surfaceEnd(item) },
      { name: 'a', at: item.at },
    ]
  }
  if (item.kind === 'incline') {
    const [, top, end] = inclineCorners(item)
    return [
      { name: 'top', at: top },
      { name: 'end', at: end },
    ]
  }
  if (isBody(item)) {
    return [
      {
        name: 'size',
        at: anchorPoint(item, 'north east'),
      },
    ]
  }
  if (item.kind === 'angle') {
    return [
      { name: 'start', at: plus(item.at, polar(item.start, item.radius)) },
      { name: 'stop', at: plus(item.at, polar(item.end, item.radius)) },
    ]
  }
  return []
}

/** The picture with one handle of an item at another point */
export function dragHandle(
  items: Item[],
  item: Item,
  name: string,
  point: Point,
  reach = 0.25
): Item[] {
  const others = items.filter(({ id }) => id !== item.id)
  const put = (next: Item | null) => (next ? putItem(items, next) : items)
  if (isLink(item)) {
    const end = name as 'a' | 'b'
    const spot = snapSpot(point, others, item.kind, reach)
    if (sameSpot(spot, item[end === 'a' ? 'b' : 'a'])) return items
    if (isOn(spot) && spot.of === item.over) return items
    return put({ ...item, [end]: spot })
  }
  if (item.kind === 'force') {
    if (name === 'at') {
      return put({ ...item, at: snapSpot(point, others, 'force', reach) })
    }
    const spot = spotPoint(items, item.at)
    const length = distance(spot, point)
    if (length < 0.2) return items
    const way = snapWay(
      angleOf(item.into ? minus(spot, point) : minus(point, spot)),
      item.at,
      others
    )
    return put({
      ...item,
      angle: way,
      length: clamp(round(length, 0.1), LIMITS.length),
    })
  }
  if (isSurface(item)) {
    const at = onGrid(point)
    const end = surfaceEnd(item)
    const isWall = item.kind === 'wall'
    const [low, high] = isWall ? [item.at.y, end.y] : [item.at.x, end.x]
    const value = isWall ? at.y : at.x
    const length = round(name === 'a' ? high - value : value - low)
    if (length < LIMITS.length[0]) return items
    return put({
      ...item,
      length,
      at:
        name === 'b'
          ? item.at
          : isWall
            ? { x: item.at.x, y: value }
            : { x: value, y: item.at.y },
    })
  }
  if (item.kind === 'incline') {
    if (name === 'end') {
      const base = round(Math.abs(onGrid(point).x - item.at.x))
      return base < 1
        ? items
        : put({ ...item, base: clamp(base, LIMITS.length) })
    }
    const across = item.flip ? item.at.x - point.x : point.x - item.at.x
    const angle = angleOf({ x: Math.max(0.01, across), y: point.y - item.at.y })
    const near = round(angle, 5)
    return put({
      ...item,
      angle: clamp(
        angle > 180 ? 0 : Math.abs(near - angle) < 1.5 ? near : round(angle, 1),
        LIMITS.incline
      ),
    })
  }
  if (isBody(item)) {
    if (item.kind !== 'block') {
      return put({
        ...item,
        width: clamp(round(2 * distance(item.at, point), 0.1), LIMITS.size),
      })
    }
    // its bottom stays where it is
    const foot = anchorPoint(item, 'south')
    const way = minus(point, foot)
    const width =
      2 * Math.abs(way.x * cos(item.angle) + way.y * sin(item.angle))
    const height = way.y * cos(item.angle) - way.x * sin(item.angle)
    const next = {
      ...item,
      width: clamp(round(width, 0.1), LIMITS.size),
      height: clamp(round(height, 0.1), LIMITS.size),
    }
    if (supportUnder(items, item)) return put(next)
    return put(next).map(other =>
      other.id === item.id
        ? {
            ...next,
            at: roundPoint(plus(foot, polar(item.angle + 90, next.height / 2))),
          }
        : other
    )
  }
  if (item.kind === 'angle') {
    const way = angleOf(minus(point, item.at))
    const exact = snapWay(way, item.at, others)
    const isStart = name === 'start'
    const start = isStart ? exact : turn(item.start)
    const sweep = turn((isStart ? item.end : exact) - start) || 360
    return put({
      ...item,
      start,
      end: round(start + sweep, 0.1),
      radius: clamp(round(distance(item.at, point), 0.1), LIMITS.radius),
    })
  }
  return items
}

const inPolygon = (point: Point, corners: Point[]) => {
  let inside = false
  corners.forEach((p, i) => {
    const q = corners[(i + corners.length - 1) % corners.length]
    if (
      p.y > point.y !== q.y > point.y &&
      point.x < ((q.x - p.x) * (point.y - p.y)) / (q.y - p.y) + p.x
    ) {
      inside = !inside
    }
  })
  return inside
}

/** How far a point is from an item; 0 on it */
function gapTo(point: Point, items: Item[], item: Item): number {
  const text = itemText(items, item)
  if (item.kind === 'text') {
    const box = itemBox(items, item)
    return Math.hypot(
      Math.max(box.left - point.x, 0, point.x - box.right),
      Math.max(box.bottom - point.y, 0, point.y - box.top)
    )
  }
  const toText = text && !isBody(item) ? distance(point, text) - 0.25 : 1e9
  const near = (segment: Segment) => onSegment(point, segment).gap
  let gap = 1e9
  if (isSurface(item)) {
    const away = polar(surfaceNormal(item), -0.12)
    gap =
      near({ a: plus(item.at, away), b: plus(surfaceEnd(item), away) }) - 0.13
  } else if (item.kind === 'incline') {
    const corners = inclineCorners(item)
    gap = inPolygon(point, corners)
      ? 0
      : Math.min(...linesOf(items, item).map(near))
  } else if (isBody(item)) {
    if (item.kind === 'block') {
      const way = minus(point, item.at)
      const along = Math.abs(way.x * cos(item.angle) + way.y * sin(item.angle))
      const across = Math.abs(way.y * cos(item.angle) - way.x * sin(item.angle))
      gap = Math.hypot(
        Math.max(0, along - item.width / 2),
        Math.max(0, across - item.height / 2)
      )
    } else gap = distance(point, item.at) - item.width / 2
  } else if (isSupport(item)) {
    const below = polar(item.angle + 90, -0.3)
    gap = distance(point, plus(item.at, below)) - 0.35
  } else if (isLink(item)) {
    const path = linkPath(items, item)
    if (path?.arc) {
      const { centre, radius, start, end } = path.arc
      const way = angleOf(minus(point, centre))
      const [low, sweep] =
        end < start ? [end, start - end] : [start, end - start]
      gap = Math.min(
        near({ a: path.a, b: plus(centre, polar(start, radius)) }),
        near({ a: path.b, b: plus(centre, polar(end, radius)) }),
        turn(way - low) <= sweep
          ? Math.abs(distance(point, centre) - radius)
          : 1e9
      )
    } else if (path) gap = near(path)
    if (item.kind === 'spring') gap -= 0.2
  } else if (item.kind === 'force') {
    const [a, b] = forceEnds(items, item)
    gap = near({ a, b })
  } else if (item.kind === 'angle') {
    gap =
      turn(angleOf(minus(point, item.at)) - item.start) <=
      item.end - item.start + 0.001
        ? Math.abs(distance(point, item.at) - item.radius)
        : 1e9
  } else gap = distance(point, item.at) - 0.1
  return Math.max(0, Math.min(gap, toText))
}

/** What a press selects first when several things are near */
function rank(item: Item) {
  if (item.kind === 'force') return 0
  if (item.kind === 'text' || item.kind === 'dot') return 1
  if (isLink(item) || item.kind === 'angle') return 2
  if (isBody(item)) return 3
  if (isSupport(item)) return 4
  return item.kind === 'incline' ? 6 : 5
}

/** The item under a point, the thin and the small ones first */
export function itemAt(point: Point, items: Item[], reach = 0.2): Item | null {
  const near = items
    .map((item, i) => ({ item, i, gap: gapTo(point, items, item) }))
    .filter(({ gap }) => gap <= reach)
  if (near.length === 0) return null
  return near.reduce((a, b) => {
    const byRank = rank(b.item) - rank(a.item)
    if (byRank !== 0) return byRank < 0 ? b : a
    return b.gap < a.gap - 0.01 || (b.gap <= a.gap + 0.01 && b.i > a.i) ? b : a
  }).item
}

/** The next item for the keyboard, after the one that is selected */
export function nextItem(items: Item[], id: number | null, by: 1 | -1) {
  if (items.length === 0) return null
  const index = items.findIndex(item => item.id === id)
  const next = index === -1 ? (by === 1 ? 0 : items.length - 1) : index + by
  return items[(next + items.length) % items.length]
}

/** Turns an item by 90 degrees, or the other way round */
export function turnItem(item: Item): Item {
  if (item.kind === 'incline') return { ...item, flip: !item.flip }
  if (item.kind === 'wall') {
    return { ...item, solid: item.solid === 'left' ? 'right' : 'left' }
  }
  if (isSupport(item)) return { ...item, angle: (item.angle + 90) % 360 }
  if (item.kind === 'block') return { ...item, angle: turn(item.angle + 90) }
  if (item.kind === 'force') return { ...item, angle: turn(item.angle + 90) }
  if (isLink(item) && item.label) {
    return { ...item, side: item.side === 'left' ? 'right' : 'left' }
  }
  return item
}

export const canTurn = (item: Item) => turnItem(item) !== item
