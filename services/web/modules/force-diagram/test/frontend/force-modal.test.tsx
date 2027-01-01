import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import ForceDialog from '../../frontend/js/components/force-dialog'
import { forgetUnfinished } from '../../frontend/js/components/force-modal'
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
const PICTURE = [
  '\\begin{center}',
  '    \\begin{tikzpicture}[',
  '        body/.style={draw, thick, fill=black!8, inner sep=0pt, outer sep=0pt},',
  '        force/.style={-Stealth, very thick, red!80!black},',
  '    ]',
  '        \\node[body, minimum width=2cm, minimum height=1cm] (m1) at (3,3) {};',
  '        \\draw[force] (m1.south) -- ++(270:2) node[below] {$mg$};',
  '    \\end{tikzpicture}',
  '\\end{center}',
].join('\n')

const apply = (doc: string, changes: TextChange[]) =>
  [...changes]
    .sort((p, q) => q.from - p.from)
    .reduce(
      (text, { from, to, insert }) =>
        text.slice(0, from) + insert + text.slice(to),
      doc
    )

describe('ForceModal', function () {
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
    const state = { doc, result: '' }
    const onCancel = sinon.stub()
    const screen = render(
      <ForceDialog
        readDocument={() => ({ doc: state.doc, cursor: at })}
        hasPreamble={doc.includes('documentclass')}
        onInsert={changes => {
          state.result = apply(state.doc, changes)
        }}
        onCancel={onCancel}
      />
    )
    const canvas = screen.getByTestId('force-diagram-canvas')
    const keys = (...names: string[]) => {
      for (const key of names) fireEvent.keyDown(canvas, { key })
    }
    const button = (name: string) =>
      screen.getByRole('button', { name }) as HTMLButtonElement
    const press = (name: string) => fireEvent.click(button(name))
    const type = (label: RegExp | string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const code = () => screen.queryByTestId('force-diagram-code')?.textContent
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
  const click = (canvas: HTMLElement, x: number, y: number) =>
    pointer(canvas, [
      ['pointerdown', x, y],
      ['pointerup', x, y],
    ])

  it('puts in a block, its weight and a push, and inserts them', function () {
    const { canvas, press, state, button, code } = open()
    expect(button(t('insert')).disabled).to.equal(true)
    click(canvas, 12, 8)
    press(t('force_diagram_force_weight'))
    press(t('force_diagram_kind_force'))
    // from the middle of the right side, 2 cm to the right
    pointer(canvas, [
      ['pointerdown', 12.7, 8],
      ['pointermove', 14, 8.05],
      ['pointerup', 14.7, 8.05],
    ])
    expect(code()).to.include(
      '\\draw[force] (m1.center) -- ++(270:1.8) node[below] {$mg$};'
    )
    expect(code()).to.include(
      '\\draw[force] (m1.east) -- ++(0:2) node[right] {$F$};'
    )
    press(t('insert'))
    expect(state.result).to.include('\\usepackage{tikz}')
    expect(state.result).to.include('Text\n\\begin{center}')
  })

  it('works with the keyboard alone', function () {
    const { keys, type, code, press } = open()
    keys('ArrowRight', 'Enter')
    expect(code()).to.include('minimum width=1.4cm')
    press(t('force_diagram_kind_force'))
    keys('Enter', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'Enter')
    expect(code()).to.include('++(90:2)')
    type(/Direction|force_diagram_direction/, '37.5')
    type(/Length|force_diagram_length/, '2.25')
    expect(code()).to.include('++(37.5:2.25)')
    keys('Delete')
    expect(code()).to.not.include('++(37.5')
    fireEvent.keyDown(document.getElementById('force-diagram-canvas')!, {
      key: 'z',
      ctrlKey: true,
    })
    expect(code()).to.include('++(37.5:2.25)')
  })

  it('lays a rope over a pulley that the pointer crosses', function () {
    const { canvas, press, code } = open()
    press(t('force_diagram_kind_pulley'))
    click(canvas, 12, 10)
    press(t('force_diagram_kind_rope'))
    pointer(canvas, [
      ['pointerdown', 11.5, 6],
      ['pointermove', 12, 10],
      ['pointermove', 12.5, 8],
      ['pointerup', 12.5, 7],
    ])
    expect(code()).to.match(
      /\(p1\.180\) arc\[start angle=180, end angle=0, radius=0\.5\]/
    )
  })

  it('starts from an example and changes the slope', function () {
    const { press, keys, type, code } = open()
    press(t('force_diagram_starter_slope'))
    keys('n')
    type(/^Angle|force_diagram_slope_angle/, '40')
    expect(code()).to.include('{6*tan(40)}')
    expect(code()).to.include('rotate=40')
    expect(code()).to.include('++(130:')
  })

  it('opens the picture at the cursor and updates it', function () {
    const doc = MAIN.replace('Text', PICTURE)
    const { press, keys, type, state, screen } = open(doc, doc.indexOf('(m1'))
    screen.getByText(t('force_diagram_edit_title'))
    keys('n')
    type(t('circuit_maker_label'), 'm_1')
    press(t('circuit_maker_update'))
    expect(state.result).to.include('\\node at (m1) {$m_1$};')
    expect(state.result.match(/begin\{tikzpicture\}/g)).to.have.length(1)
  })

  it('refuses a label with an open brace', function () {
    const { canvas, type, button, screen } = open()
    click(canvas, 12, 8)
    type(t('circuit_maker_label'), 'm_{1')
    expect(button(t('insert')).disabled).to.equal(true)
    screen.getByText(t('force_diagram_invalid'))
  })

  it('says when a picture can not be read, and what a chapter needs', function () {
    const doc = '\\begin{tikzpicture}\\draw (0,0);\\end{tikzpicture}'
    const { screen } = open(doc, 25)
    screen.getByText(t('force_diagram_unreadable'))
    screen.getByText(t('force_diagram_no_preamble'))
  })

  it('offers a drawing that was closed again', function () {
    const first = open()
    click(first.canvas, 12, 8)
    first.press(t('cancel'))
    expect(first.onCancel.calledOnce).to.equal(true)
    cleanup()
    const { press, code } = open()
    press(t('circuit_maker_kept'))
    expect(code()).to.include('(m1)')
  })
})
