import type { Kind } from './model'

/** Translation keys */
export const KIND_NAMES: Record<Kind, string> = {
  block: 'force_diagram_kind_block',
  ball: 'force_diagram_kind_ball',
  pulley: 'force_diagram_kind_pulley',
  rod: 'force_diagram_kind_rod',
  incline: 'force_diagram_kind_incline',
  floor: 'force_diagram_kind_floor',
  wall: 'force_diagram_kind_wall',
  ceiling: 'force_diagram_kind_ceiling',
  rope: 'force_diagram_kind_rope',
  spring: 'force_diagram_kind_spring',
  pin: 'force_diagram_kind_pin',
  roller: 'force_diagram_kind_roller',
  dot: 'force_diagram_kind_dot',
  force: 'force_diagram_kind_force',
  angle: 'force_diagram_kind_angle',
  dimension: 'force_diagram_kind_dimension',
  dashes: 'force_diagram_kind_dashes',
  text: 'force_diagram_kind_text',
}

export const PALETTE: { title: string; kinds: Kind[] }[] = [
  {
    title: 'force_diagram_group_bodies',
    kinds: ['block', 'ball', 'rod', 'pulley'],
  },
  {
    title: 'force_diagram_group_surfaces',
    kinds: ['incline', 'floor', 'wall', 'ceiling'],
  },
  {
    title: 'force_diagram_group_links',
    kinds: ['rope', 'spring', 'pin', 'roller'],
  },
  {
    title: 'force_diagram_group_marks',
    kinds: ['angle', 'dimension', 'dashes', 'dot', 'text'],
  },
]

export const HINTS: Record<Kind, string> = {
  block: 'force_diagram_hint_body',
  ball: 'force_diagram_hint_body',
  pulley: 'force_diagram_hint_point',
  rod: 'force_diagram_hint_line',
  incline: 'force_diagram_hint_incline',
  floor: 'force_diagram_hint_line',
  wall: 'force_diagram_hint_line',
  ceiling: 'force_diagram_hint_line',
  rope: 'force_diagram_hint_rope',
  spring: 'force_diagram_hint_line',
  pin: 'force_diagram_hint_support',
  roller: 'force_diagram_hint_support',
  dot: 'force_diagram_hint_point',
  force: 'force_diagram_hint_force',
  angle: 'force_diagram_hint_angle',
  dimension: 'force_diagram_hint_line',
  dashes: 'force_diagram_hint_line',
  text: 'force_diagram_hint_point',
}
