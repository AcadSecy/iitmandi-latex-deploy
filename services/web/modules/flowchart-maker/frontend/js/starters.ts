// Ready charts to begin with. Their labels are translation keys.
import { Arrow, Chart, Colour, Kind, Shape, Width } from './chart'

export const STARTERS = ['simple', 'loop', 'phases', 'login'] as const
export type Starter = (typeof STARTERS)[number]

type ShapeRow = [
  id: string,
  kind: Kind,
  colour: Colour,
  x: number,
  y: number,
  label: string,
  width?: Width,
]
type ArrowRow = [from: string, to: string, label?: string]

const YES = 'flowchart_yes'
const NO = 'flowchart_no'

const ROWS: Record<Starter, { shapes: ShapeRow[]; arrows: ArrowRow[] }> = {
  simple: {
    shapes: [
      ['a', 'start', 'green', 0, 0, 'flowchart_text_start'],
      ['b', 'data', 'orange', 0, 2, 'flowchart_text_read_data'],
      ['c', 'process', 'blue', 0, 4, 'flowchart_text_work_out'],
      ['d', 'start', 'green', 0, 6, 'flowchart_text_end'],
    ],
    arrows: [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
    ],
  },
  loop: {
    shapes: [
      ['a', 'start', 'grey', 0, 0, 'flowchart_text_start'],
      ['b', 'process', 'blue', 0, 2, 'flowchart_text_guess'],
      ['c', 'process', 'blue', 0, 4, 'flowchart_text_improve'],
      ['d', 'decision', 'orange', 0, 6.5, 'flowchart_text_error_small'],
      ['e', 'start', 'grey', 0, 9, 'flowchart_text_end'],
    ],
    arrows: [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e', YES],
      ['d', 'c', NO],
    ],
  },
  phases: {
    shapes: [
      ['a', 'process', 'grey', 0, 0, 'flowchart_text_literature'],
      ['b', 'process', 'blue', 4, 0, 'flowchart_text_design'],
      ['c', 'process', 'blue', 8, 0, 'flowchart_text_experiment'],
      ['d', 'process', 'orange', 8, 2, 'flowchart_text_analyse'],
      ['e', 'process', 'green', 4, 2, 'flowchart_text_write'],
      ['f', 'process', 'green', 0, 2, 'flowchart_text_present'],
    ],
    arrows: [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd'],
      ['d', 'e'],
      ['e', 'f'],
    ],
  },
  login: {
    shapes: [
      ['a', 'start', 'grey', 0, 0, 'flowchart_text_open_page'],
      ['b', 'data', 'orange', 0, 2, 'flowchart_text_enter_password'],
      ['c', 'decision', 'blue', 0, 4.5, 'flowchart_text_correct'],
      ['d', 'process', 'green', 0, 7, 'flowchart_text_dashboard'],
      ['e', 'process', 'red', 5, 4.5, 'flowchart_text_show_error'],
      ['f', 'start', 'grey', 0, 9, 'flowchart_text_end'],
    ],
    arrows: [
      ['a', 'b'],
      ['b', 'c'],
      ['c', 'd', YES],
      ['c', 'e', NO],
      ['e', 'b'],
      ['d', 'f'],
    ],
  },
}

export function starterChart(
  starter: Starter,
  t: (key: string) => string
): Chart {
  const { shapes, arrows } = ROWS[starter]
  return {
    shapes: shapes.map(
      ([id, kind, colour, x, y, label, width = 'normal']): Shape => ({
        id,
        kind,
        colour,
        x,
        y,
        label: t(label),
        width,
      })
    ),
    arrows: arrows.map(
      ([from, to, label], index): Arrow => ({
        id: `arrow-${index + 1}`,
        from,
        to,
        label: label ? t(label) : '',
        straight: false,
        dashed: false,
        fromSide: null,
        toSide: null,
      })
    ),
  }
}
