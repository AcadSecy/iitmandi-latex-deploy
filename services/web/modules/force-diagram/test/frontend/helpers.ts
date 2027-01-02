import { Body, Force, Incline, Item, Link, Spot } from '../../frontend/js/model'

export const block = (more: Partial<Body> = {}): Body => ({
  id: 1,
  kind: 'block',
  at: { x: 3, y: 3 },
  width: 2,
  height: 1,
  angle: 0,
  label: 'm',
  place: 'auto',
  fill: 'grey',
  ...more,
})
export const pulley = (more: Partial<Body> = {}): Body =>
  block({ id: 5, kind: 'pulley', width: 1, height: 1, label: '', ...more })
export const slope = (more: Partial<Incline> = {}): Incline => ({
  id: 2,
  kind: 'incline',
  at: { x: 0, y: 0 },
  base: 6,
  angle: 30,
  flip: false,
  label: '\\theta',
  ...more,
})
export const link = (a: Spot, b: Spot, more: Partial<Link> = {}): Link => ({
  id: 3,
  kind: 'rope',
  a,
  b,
  over: null,
  coils: 10,
  label: '',
  side: 'left',
  ...more,
})
export const force = (more: Partial<Force> = {}): Force => ({
  id: 4,
  kind: 'force',
  at: { of: 1, anchor: 'center' },
  angle: 270,
  length: 2,
  into: false,
  label: 'mg',
  place: 'auto',
  ink: 'red',
  dashed: false,
  ...more,
})
export const byId = <T extends Item>(items: Item[], id: number) =>
  items.find(item => item.id === id) as T
