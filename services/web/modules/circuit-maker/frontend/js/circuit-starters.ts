// Circuits to start from
import {
  Circuit,
  LineKind,
  LinePart,
  NodeKind,
  NodePart,
  Part,
} from './circuit-model'
import { shiftParts } from './circuit-code'
import { AREA } from './circuit-edit'
import { boundingBox } from './circuit-layout'

export type Starter = {
  /** Translation key */
  name: string
  parts: Part[]
}

type Ends = [number, number, number, number]
type LineDetails = Partial<
  Pick<LinePart, 'label' | 'value' | 'side' | 'voltage' | 'current'>
>

const line = (
  kind: LineKind,
  [ax, ay, bx, by]: Ends,
  details: LineDetails = {}
): LinePart => ({
  id: 0,
  kind,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  label: '',
  value: '',
  side: 'left',
  voltage: null,
  current: null,
  ...details,
})
const wire = (...ends: Ends) => line('wire', ends)
const node = (
  kind: NodeKind,
  x: number,
  y: number,
  details: Partial<NodePart> = {}
): NodePart => ({
  id: 0,
  kind,
  at: { x, y },
  rotation: 0,
  flip: false,
  label: '',
  place: 'above',
  ...details,
})

const numbered = (parts: Part[]) =>
  parts.map((part, i) => ({ ...part, id: i + 1 }))

export const STARTERS: Starter[] = [
  {
    name: 'circuit_maker_starter_rc',
    parts: [
      line('voltage-source', [0, 3, 0, 0], {
        label: 'V_s',
        value: '5 V',
        side: 'right',
      }),
      line('resistor', [0, 3, 3, 3], {
        label: 'R',
        value: '10 k\\Omega',
        current: { text: 'i', reversed: false },
      }),
      line('capacitor', [3, 3, 3, 0], { label: 'C', value: '100 nF' }),
      wire(3, 0, 0, 0),
    ],
  },
  {
    name: 'circuit_maker_starter_divider',
    parts: [
      line('voltage-source', [0, 4, 0, 0], {
        label: 'V_{in}',
        side: 'right',
      }),
      wire(0, 4, 3, 4),
      line('resistor', [3, 4, 3, 2], { label: 'R_1' }),
      line('resistor', [3, 2, 3, 0], { label: 'R_2' }),
      wire(3, 0, 0, 0),
      wire(3, 2, 5, 2),
      wire(3, 0, 5, 0),
      node('ground', 3, 0),
      node('terminal', 5, 2, { label: 'V_{out}', place: 'right' }),
      node('terminal', 5, 0),
    ],
  },
  {
    name: 'circuit_maker_starter_rlc',
    parts: [
      line('ac-source', [0, 0, 0, 3], { label: 'v(t)' }),
      line('resistor', [0, 3, 2, 3], { label: 'R' }),
      line('inductor', [2, 3, 5, 3], { label: 'L' }),
      line('capacitor', [5, 3, 5, 0], { label: 'C' }),
      wire(5, 0, 0, 0),
    ],
  },
  {
    name: 'circuit_maker_starter_rectifier',
    parts: [
      line('diode', [0, 2, 2, 4], { label: 'D_1' }),
      line('diode', [4, 2, 2, 4], { label: 'D_2', side: 'right' }),
      line('diode', [2, 0, 0, 2], { label: 'D_3' }),
      line('diode', [2, 0, 4, 2], { label: 'D_4', side: 'right' }),
      line('ac-source', [0, 2, 4, 2], { label: 'v_s' }),
      wire(2, 4, 6, 4),
      line('resistor', [6, 4, 6, 0], {
        label: 'R_L',
        voltage: { text: 'v_o', reversed: false },
      }),
      wire(6, 0, 2, 0),
    ],
  },
  {
    name: 'circuit_maker_starter_bridge',
    parts: [
      line('resistor', [0, 2, 2, 4], { label: 'R_1' }),
      line('resistor', [2, 4, 4, 2], { label: 'R_2' }),
      line('resistor', [2, 0, 0, 2], { label: 'R_3' }),
      line('resistor', [4, 2, 2, 0], { label: 'R_x' }),
      line('voltmeter', [0, 2, 4, 2]),
      wire(2, 4, 6, 4),
      line('battery', [6, 4, 6, 0], { label: 'V_s' }),
      wire(6, 0, 2, 0),
    ],
  },
  {
    name: 'circuit_maker_starter_op_amp',
    parts: [
      line('resistor', [0, 2, 3, 2], { label: 'R_1' }),
      wire(3, 2, 3, 4),
      line('resistor', [3, 4, 6, 4], { label: 'R_f' }),
      wire(6, 4, 6, 1.5),
      wire(6, 1.5, 7, 1.5),
      wire(3, 1, 3, 0),
      node('op-amp', 4.5, 1.5),
      node('ground', 3, 0),
      node('terminal', 0, 2, { label: 'v_{in}', place: 'left' }),
      node('terminal', 7, 1.5, { label: 'v_{out}', place: 'right' }),
    ],
  },
  {
    name: 'circuit_maker_starter_transistor',
    parts: [
      line('capacitor', [0, 3, 2, 3], { label: 'C_1' }),
      wire(2, 3, 3, 3),
      line('resistor', [2, 6, 2, 3], { label: 'R_1', side: 'right' }),
      line('resistor', [2, 3, 2, 0], { label: 'R_2', side: 'right' }),
      wire(2, 6, 4, 6),
      line('resistor', [4, 6, 4, 4], { label: 'R_C' }),
      line('resistor', [4, 2, 4, 0], { label: 'R_E' }),
      wire(4, 0, 2, 0),
      wire(4, 6, 4, 7),
      line('capacitor', [4, 4, 6, 4], { label: 'C_2' }),
      node('npn', 4, 3, { label: 'Q_1' }),
      node('ground', 4, 0),
      node('terminal', 4, 7, { label: 'V_{CC}', place: 'above' }),
      node('terminal', 0, 3, { label: 'v_{in}', place: 'left' }),
      node('terminal', 6, 4, { label: 'v_{out}', place: 'right' }),
    ],
  },
]

/** The parts in the middle of the drawing area, with numbers */
export function centred(parts: Part[]): Part[] {
  const box = boundingBox(parts)
  if (!box) return []
  const dx = Math.round((AREA.width - box.left - box.right) / 2)
  const dy = Math.round((AREA.height - box.bottom - box.top) / 2)
  return shiftParts(numbered(parts), dx, dy)
}

export const EMPTY_CIRCUIT: Circuit = {
  parts: [],
  style: 'american',
  dots: true,
}
