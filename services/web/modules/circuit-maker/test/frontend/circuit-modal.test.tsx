import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import CircuitDialog from '../../frontend/js/components/circuit-dialog'
import { forgetUnfinished } from '../../frontend/js/components/circuit-modal'
import type { TextChange } from '../../../insert-plot/frontend/js/block-insertion'

const t = (key: string, options?: Record<string, string>) =>
  i18n.t(key, options)

const MAIN = [
  '\\documentclass{article}',
  '\\begin{document}',
  'Text',
  '\\end{document}',
  '',
].join('\n')
const CIRCUIT = [
  '\\begin{center}',
  '    \\begin{circuitikz}[european]',
  '        \\draw (0,0) to[R, l=$R_1$] (2,0) -- (4,0);',
  '    \\end{circuitikz}',
  '\\end{center}',
].join('\n')

function apply(doc: string, changes: TextChange[]) {
  let text = doc
  for (const { from, to, insert } of [...changes].sort(
    (p, q) => q.from - p.from
  )) {
    text = text.slice(0, from) + insert + text.slice(to)
  }
  return text
}

describe('CircuitModal', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    forgetUnfinished()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function open(doc = MAIN, at = doc.indexOf('Text') + 4) {
    const state = { doc, result: '', cursor: -1 }
    const onCancel = sinon.stub()
    const screen = render(
      <CircuitDialog
        readDocument={() => ({ doc: state.doc, cursor: at })}
        hasPreamble={doc.includes('documentclass')}
        onInsert={(changes, cursor) => {
          state.result = apply(state.doc, changes)
          state.cursor = cursor
        }}
        onCancel={onCancel}
      />
    )
    const canvas = screen.getByTestId('circuit-maker-canvas')
    const keys = (...names: string[]) => {
      for (const key of names) fireEvent.keyDown(canvas, { key })
    }
    const button = (name: string) =>
      screen.getByRole('button', { name }) as HTMLButtonElement
    const press = (name: string) => fireEvent.click(button(name))
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const code = () => screen.queryByTestId('circuit-maker-code')?.textContent
    return { screen, state, canvas, keys, button, press, type, code, onCancel }
  }

  // jsdom has no layout: the drawing is as wide as its view, one centimetre
  // for a pixel
  function pointer(canvas: HTMLElement, points: [string, number, number][]) {
    const svg = canvas as unknown as SVGSVGElement
    const [x, y, width, height] = svg
      .getAttribute('viewBox')!
      .split(' ')
      .map(Number)
    sinon.stub(svg, 'getBoundingClientRect').returns({
      left: 0,
      top: 0,
      width,
      height,
    } as DOMRect)
    for (const [type, px, py] of points) {
      fireEvent(
        canvas,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: px - x,
          clientY: -py - y,
        })
      )
    }
    ;(svg.getBoundingClientRect as sinon.SinonStub).restore()
  }

  it('draws a named resistor with the keyboard and inserts it', function () {
    const { keys, press, type, button, state } = open()
    expect(button(t('insert')).disabled).to.equal(true)
    keys('ArrowRight', 'Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight')
    keys('Enter')
    type(t('circuit_maker_value'), '10 k\\Omega')
    press(t('insert'))
    expect(state.result).to.include('\\usepackage{circuitikz}')
    expect(state.result).to.include(
      'Text\n\\begin{center}\n    \\begin{circuitikz}[american]\n' +
        '        \\draw (0,0) to[R, l=$R_1$, a=$10\\,\\mathrm{k}\\Omega$] (3,0);'
    )
    expect(state.result.slice(0, state.cursor)).to.match(/\\end\{center\}$/)
  })

  it('draws with the mouse: by dragging, and by clicking both ends', function () {
    const { canvas, code, press } = open()
    pointer(canvas, [
      ['pointerdown', 10.1, 8],
      ['pointermove', 12, 8.2],
      ['pointerup', 12.9, 8.1],
    ])
    expect(code()).to.include('\\draw (0,0) to[R, l=$R_1$] (3,0);')
    press(t('circuit_maker_part_capacitor'))
    pointer(canvas, [
      ['pointerdown', 13, 8],
      ['pointerup', 13, 8],
      ['pointerdown', 13, 6],
      ['pointerup', 13, 6],
    ])
    expect(code()).to.include(
      '\\draw (0,2) to[R, l=$R_1$] (3,2) to[C, l_=$C_1$] (3,0);'
    )
  })

  it('draws a wire corner after corner until Escape', function () {
    const { canvas, press, code, keys } = open()
    press(t('circuit_maker_part_wire'))
    for (const [x, y] of [
      [10, 8],
      [12, 8],
      [12, 6],
      [10, 6],
    ]) {
      pointer(canvas, [
        ['pointerdown', x, y],
        ['pointerup', x, y],
      ])
    }
    keys('Escape')
    expect(code()).to.include('\\draw (0,2) -- (2,2) -- (2,0) -- (0,0);')
  })

  it('moves a part and one of its ends', function () {
    const { canvas, press, code, keys } = open()
    press(t('circuit_maker_part_lamp'))
    keys('Enter', 'Enter', 'ArrowRight', 'ArrowRight', 'Enter')
    press(t('circuit_maker_part_ground'))
    // the ground marks the place that the lamp is moved away from
    pointer(canvas, [
      ['pointerdown', 9, 8],
      ['pointerup', 9, 8],
    ])
    press(t('circuit_maker_select'))
    const [x, y] = [12, 8]
    pointer(canvas, [
      ['pointerdown', x + 1, y],
      ['pointermove', x + 1, y - 1],
      ['pointerup', x + 1, y - 1],
    ])
    expect(code()).to.include('\\draw (3,0) to[lamp] (5,0);')
    pointer(canvas, [
      ['pointerdown', x + 2, y - 1],
      ['pointermove', x, y + 1],
      ['pointerup', x, y + 1],
    ])
    expect(code()).to.include('\\draw (3,0) to[lamp] (3,2);')
  })

  it('takes steps back and brings them again', function () {
    const { canvas, press, code, button, screen } = open()
    press(t('circuit_maker_starter_rc'))
    const before = code()
    expect(before).to.include('to[R, l=$R$')
    press(t('circuit_maker_starter_divider'))
    fireEvent.keyDown(canvas, { key: 'z', ctrlKey: true })
    expect(code()).to.equal(before)
    press(t('redo'))
    expect(code()).to.include('$V_{out}$')
    press(t('undo'))
    press(t('undo'))
    expect(screen.queryByTestId('circuit-maker-code')).to.equal(null)
    expect(button(t('undo')).disabled).to.equal(true)
  })

  it('selects, turns, renames and deletes with the keyboard', function () {
    const { keys, press, code, type, screen } = open()
    press(t('circuit_maker_part_diode'))
    keys('Enter', 'Enter', 'ArrowRight', 'ArrowRight', 'Enter', 'Escape')
    keys('r')
    expect(code()).to.include('\\draw (0,0) to[D, l=$D_1$] (0,2);')
    fireEvent.click(screen.getByLabelText(t('circuit_maker_current')))
    type(t('circuit_maker_current_name'), 'i_D')
    expect(code()).to.include('i=$i_D$')
    keys('Delete')
    expect(screen.queryByTestId('circuit-maker-code')).to.equal(null)
  })

  it('goes back one thing at a time with Escape', function () {
    const { keys, screen, onCancel, button } = open()
    keys('Enter', 'Enter')
    keys('Escape')
    keys('Escape')
    expect(
      button(t('circuit_maker_select')).getAttribute('aria-pressed')
    ).to.equal('true')
    expect(onCancel.called).to.equal(false)
    expect(screen.queryByTestId('circuit-ghost')).to.equal(null)
  })

  it('does not insert a label that is not math', function () {
    const { keys, type, button, screen } = open()
    keys('Enter', 'Enter', 'ArrowRight', 'Enter')
    type(t('circuit_maker_label'), 'R_{1')
    screen.getByText(t('circuit_maker_invalid'))
    screen.getByText(t('circuit_maker_problem_text'))
    expect(button(t('insert')).disabled).to.equal(true)
    type(t('circuit_maker_label'), 'R_{1}')
    expect(button(t('insert')).disabled).to.equal(false)
  })

  it('writes a figure with a caption', function () {
    const { press, type, screen, code, button } = open()
    press(t('circuit_maker_starter_rlc'))
    fireEvent.click(screen.getByLabelText(t('circuit_maker_figure')))
    type(t('circuit_maker_caption'), 'A 50% circuit')
    type(t('circuit_maker_figure_label'), 'fig:rlc')
    expect(code()).to.include('\\caption{A 50\\% circuit}')
    expect(code()).to.include('\\label{fig:rlc}')
    type(t('circuit_maker_figure_label'), 'r{lc')
    expect(button(t('insert')).disabled).to.equal(true)
  })

  it('opens the circuit at the cursor and replaces it', function () {
    const doc = MAIN.replace('Text', `Text\n${CIRCUIT}\nMore`)
    const { screen, state, press } = open(doc, doc.indexOf('R_1'))
    screen.getByText(t('circuit_maker_edit_title'))
    press(t('circuit_maker_style_american'))
    // somebody else writes above it in the meantime
    state.doc = doc.replace('Text', 'Longer text')
    press(t('circuit_maker_update'))
    expect(state.result).to.equal(
      state.doc
        .replace('european', 'american')
        .replace(
          '\\documentclass{article}\n',
          '\\documentclass{article}\n\\usepackage{circuitikz}\n'
        )
    )
  })

  it('leaves a circuit that it can not read, and goes below it', function () {
    const own = CIRCUIT.replace('to[R', 'to[R, color=red')
    const doc = MAIN.replace('Text', own)
    const { screen, state, press } = open(doc, doc.indexOf('red'))
    screen.getByText(t('circuit_maker_unreadable'))
    press(t('circuit_maker_starter_rc'))
    press(t('insert'))
    expect(state.result).to.include(`${own}\n\\begin{center}`)
  })

  it('says what a chapter file needs', function () {
    const { screen } = open('A chapter', 3)
    screen.getByText(t('circuit_maker_no_preamble'))
  })

  it('keeps a drawing that was closed for the next time', function () {
    const first = open()
    first.press(t('circuit_maker_starter_rc'))
    const code = first.code()
    first.press(t('cancel'))
    expect(first.onCancel.calledOnce).to.equal(true)
    cleanup()
    const second = open()
    second.press(t('circuit_maker_kept'))
    expect(second.code()).to.equal(code)
  })

  it('changes the symbols and remembers them', function () {
    const first = open()
    first.press(t('circuit_maker_starter_rc'))
    first.press(t('circuit_maker_style_european'))
    expect(first.code()).to.include('[european]')
    cleanup()
    const second = open()
    second.press(t('circuit_maker_starter_rc'))
    expect(second.code()).to.include('[european]')
  })

  it('keeps the direction of a source when the symbols change', function () {
    const { press, code } = open()
    press(t('circuit_maker_starter_rc'))
    press(t('circuit_maker_style_european'))
    // the circle with a line through it has no + side of its own
    expect(code()).to.match(/to\[V, .*v\^?=~\]/)
  })
})
