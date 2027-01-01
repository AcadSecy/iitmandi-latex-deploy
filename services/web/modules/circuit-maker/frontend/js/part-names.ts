import type { PartKind } from './circuit-model'

/** Translation keys */
export const PART_NAMES: Record<PartKind, string> = {
  wire: 'circuit_maker_part_wire',
  resistor: 'circuit_maker_part_resistor',
  'variable-resistor': 'circuit_maker_part_variable_resistor',
  capacitor: 'circuit_maker_part_capacitor',
  'polar-capacitor': 'circuit_maker_part_polar_capacitor',
  inductor: 'circuit_maker_part_inductor',
  battery: 'circuit_maker_part_battery',
  'voltage-source': 'circuit_maker_part_voltage_source',
  'ac-source': 'circuit_maker_part_ac_source',
  'current-source': 'circuit_maker_part_current_source',
  'controlled-voltage': 'circuit_maker_part_controlled_voltage',
  'controlled-current': 'circuit_maker_part_controlled_current',
  diode: 'circuit_maker_part_diode',
  zener: 'circuit_maker_part_zener',
  led: 'circuit_maker_part_led',
  switch: 'circuit_maker_part_switch',
  lamp: 'circuit_maker_part_lamp',
  fuse: 'circuit_maker_part_fuse',
  ammeter: 'circuit_maker_part_ammeter',
  voltmeter: 'circuit_maker_part_voltmeter',
  ground: 'circuit_maker_part_ground',
  dot: 'circuit_maker_part_dot',
  terminal: 'circuit_maker_part_terminal',
  'op-amp': 'circuit_maker_part_op_amp',
  npn: 'circuit_maker_part_npn',
  pnp: 'circuit_maker_part_pnp',
  nmos: 'circuit_maker_part_nmos',
}

export const PALETTE: { title: string; kinds: PartKind[] }[] = [
  {
    title: 'circuit_maker_group_basic',
    kinds: [
      'wire',
      'resistor',
      'capacitor',
      'inductor',
      'ground',
      'dot',
      'terminal',
      'variable-resistor',
    ],
  },
  {
    title: 'circuit_maker_group_sources',
    kinds: [
      'battery',
      'voltage-source',
      'ac-source',
      'current-source',
      'controlled-voltage',
      'controlled-current',
    ],
  },
  {
    title: 'circuit_maker_group_semiconductors',
    kinds: ['diode', 'led', 'zener', 'op-amp', 'npn', 'pnp', 'nmos'],
  },
  {
    title: 'circuit_maker_group_other',
    kinds: [
      'switch',
      'lamp',
      'fuse',
      'polar-capacitor',
      'ammeter',
      'voltmeter',
    ],
  },
]
