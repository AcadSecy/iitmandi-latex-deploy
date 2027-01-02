// Pictures to start from
import { Body, Force, Incline, Item, Link, Spot } from './model'
import { AREA, quickForce, QuickForce, rest } from './edit'
import { pictureBox } from './layout'
import { shiftItems } from './tikz-code'

export type Starter = {
  /** Translation key */
  name: string
  items: Item[]
}

const LOOK = { ink: 'red' } as const
type Nameless<T> = T extends Item ? Omit<T, 'id'> : never

class Picture {
  items: Item[] = []

  add<T extends Item>(item: Nameless<T>): T {
    const added = { ...item, id: this.items.length + 1 } as unknown as T
    this.items.push(added)
    return added
  }

  surface(
    kind: 'floor' | 'ceiling' | 'wall',
    x: number,
    y: number,
    length: number
  ) {
    return this.add({ kind, at: { x, y }, length, solid: 'left' })
  }

  block(x: number, y: number, label: string, width = 1, height = 0.9) {
    const body: Body = {
      id: 0,
      kind: 'block',
      at: { x, y },
      width,
      height,
      angle: 0,
      label,
      place: 'auto',
      fill: 'grey',
    }
    // what hangs stays exactly below its rope
    const onSlope = this.items.some(({ kind }) => kind === 'incline')
    return this.add<Body>(
      onSlope && x < 6 ? rest(body, body.at, this.items) : body
    )
  }

  pulley(x: number, y: number, width: number) {
    return this.add<Body>({
      kind: 'pulley',
      at: { x, y },
      width,
      height: width,
      angle: 0,
      label: '',
      place: 'auto',
      fill: 'grey',
    })
  }

  link(kind: Link['kind'], a: Spot, b: Spot, more: Partial<Link> = {}) {
    return this.add<Link>({
      kind,
      a,
      b,
      over: null,
      coils: 10,
      label: '',
      side: 'left',
      ...more,
    })
  }

  force(at: Spot, angle: number, label: string, more: Partial<Force> = {}) {
    return this.add<Force>({
      kind: 'force',
      at,
      angle,
      length: 1.5,
      into: false,
      label,
      place: 'auto',
      dashed: false,
      ...LOOK,
      ...more,
    })
  }

  usual(body: Body, ...names: QuickForce[]) {
    for (const name of names) {
      this.items.push(...quickForce(name, body, this.items, LOOK))
    }
  }

  angle(x: number, y: number, start: number, end: number, label: string) {
    return this.add({
      kind: 'angle',
      at: { x, y },
      start,
      end,
      radius: 0.9,
      arrow: false,
      label,
    })
  }
}

const on = (
  body: Body,
  anchor: 'auto' | 'center' | 'north' | 'south' | 'east'
) => ({
  of: body.id,
  anchor,
})
const slope = (picture: Picture, base: number) =>
  picture.add<Incline>({
    kind: 'incline',
    at: { x: 0, y: 0 },
    base,
    angle: 30,
    flip: false,
    label: '\\theta',
  })

function blockOnSlope() {
  const picture = new Picture()
  slope(picture, 6)
  const block = picture.block(2.8, 2.3, 'm', 1.4, 1)
  picture.usual(block, 'weight', 'normal', 'friction')
  return picture.items
}

function slopeAndPulley() {
  const picture = new Picture()
  slope(picture, 6)
  const block = picture.block(2.6, 2, 'm_1', 1.2, 1)
  const pulley = picture.pulley(6.43, 3.83, 0.8)
  const mass = picture.block(6.83, 1.5, 'm_2')
  picture.link('rod', { x: 6, y: 3.46 }, on(pulley, 'center'))
  picture.link('rope', on(block, 'east'), on(mass, 'north'), {
    over: pulley.id,
    label: 'T',
  })
  return picture.items
}

function pulleyWithMasses() {
  const picture = new Picture()
  picture.surface('ceiling', 1, 6, 4)
  const pulley = picture.pulley(3, 4.75, 1.5)
  picture.link('rod', { x: 3, y: 6 }, on(pulley, 'center'))
  const left = picture.block(2.25, 2.5, 'm_1')
  const right = picture.block(3.75, 2, 'm_2', 1, 1.2)
  picture.link('rope', on(left, 'north'), on(right, 'north'), {
    over: pulley.id,
  })
  picture.force(on(left, 'north'), 90, 'T', { length: 1, place: 'left' })
  picture.force(on(right, 'north'), 90, 'T', { length: 1, place: 'right' })
  picture.force(on(left, 'south'), 270, 'm_1 g', { length: 1 })
  picture.force(on(right, 'south'), 270, 'm_2 g', { length: 1.3 })
  return picture.items
}

function massOnRopes() {
  const picture = new Picture()
  picture.surface('ceiling', 0, 5, 7)
  const knot = { x: 3, y: 3 }
  const mass = picture.block(3, 1.2, 'm')
  picture.link('rope', { x: 1, y: 5 }, knot, { label: 'T_1', side: 'right' })
  picture.link('rope', knot, { x: 6.5, y: 5 }, { label: 'T_2', side: 'right' })
  picture.link('rope', knot, on(mass, 'north'))
  picture.angle(1, 5, 315, 360, '\\alpha')
  picture.angle(6.5, 5, 180, 209.7, '\\beta')
  picture.add({ kind: 'dot', at: knot, label: '', place: 'above' })
  picture.force(on(mass, 'south'), 270, 'mg', { length: 1.2 })
  return picture.items
}

function ladder() {
  const picture = new Picture()
  const top = { x: 0, y: 5 }
  const foot = { x: 4, y: 0 }
  picture.surface('wall', 0, 0, 6)
  picture.surface('floor', 0, 0, 5.5)
  picture.link('rod', top, foot)
  // the steepness is 5 up on 4 across
  picture.angle(4, 0, 128.7, 180, '\\theta')
  picture.force({ x: 2, y: 2.5 }, 270, 'mg', { length: 1.4 })
  picture.force(top, 0, 'N_1')
  picture.force(foot, 90, 'N_2', { length: 1.4 })
  picture.force(foot, 180, 'f', { length: 1.2, place: 'below' })
  return picture.items
}

function massOnSpring() {
  const picture = new Picture()
  picture.surface('ceiling', 0, 5, 3)
  const mass = picture.block(1.5, 1.5, 'm', 1.2, 1)
  picture.link('spring', { x: 1.5, y: 5 }, on(mass, 'north'), {
    label: 'k',
    side: 'right',
  })
  picture.link('dashes', { x: 2, y: 3 }, { x: 3.5, y: 3 })
  picture.link('dashes', { x: 2.1, y: 2 }, { x: 3.5, y: 2 })
  picture.link('dimension', { x: 3, y: 3 }, { x: 3, y: 2 }, { label: 'x' })
  picture.force(on(mass, 'south'), 270, 'mg', { length: 1.2 })
  return picture.items
}

function beam() {
  const picture = new Picture()
  const at = (x: number, y = 2) => ({ x, y })
  picture.add({ kind: 'pin', at: at(0), angle: 0 })
  picture.add({ kind: 'roller', at: at(8), angle: 0 })
  picture.link('rod', at(0), at(8))
  picture.force(at(0), 90, 'R_A', { ink: 'blue', length: 1.2 })
  picture.force(at(8), 90, 'R_B', { ink: 'blue', length: 1.2 })
  picture.force(at(2.5), 270, 'P_1', { into: true, length: 1.3 })
  picture.force(at(5.5), 270, 'P_2', { into: true, length: 1.3 })
  picture.link('dimension', at(0, 0.8), at(2.5, 0.8), {
    label: 'a',
    side: 'right',
  })
  picture.link('dimension', at(2.5, 0.8), at(5.5, 0.8), {
    label: 'b',
    side: 'right',
  })
  picture.link('dimension', at(5.5, 0.8), at(8, 0.8), {
    label: 'c',
    side: 'right',
  })
  return picture.items
}

export const STARTERS: Starter[] = [
  { name: 'force_diagram_starter_slope', items: blockOnSlope() },
  { name: 'force_diagram_starter_pulley', items: pulleyWithMasses() },
  { name: 'force_diagram_starter_ropes', items: massOnRopes() },
  { name: 'force_diagram_starter_ladder', items: ladder() },
  { name: 'force_diagram_starter_spring', items: massOnSpring() },
  { name: 'force_diagram_starter_beam', items: beam() },
  { name: 'force_diagram_starter_slope_pulley', items: slopeAndPulley() },
]

/** In the middle of the drawing area, by whole centimetres */
export function centred(items: Item[]): Item[] {
  const box = pictureBox(items)
  if (!box) return items
  return shiftItems(
    items,
    Math.round((AREA.width - box.left - box.right) / 2),
    Math.round((AREA.height - box.top - box.bottom) / 2)
  )
}
