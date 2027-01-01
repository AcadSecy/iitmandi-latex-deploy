import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import FlowchartModal, {
  FlowchartModalProps,
} from '../../frontend/js/components/flowchart-modal'
import { arrow, chart, PAGE, shape } from './helpers'
import { SplitTestProvider } from '@/shared/context/split-test-context'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

describe('FlowchartModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal(props: Partial<FlowchartModalProps> = {}) {
    const onInsert = sinon.stub()
    const onCancel = sinon.stub()
    const screen = render(
      <SplitTestProvider>
        <FlowchartModal
          initial={null}
          wasChanged={false}
          hasPreamble
          area={PAGE}
          figureLabel="fig:flowchart"
          onInsert={onInsert}
          onCancel={onCancel}
          {...props}
        />
      </SplitTestProvider>
    )
    const button = (name: string) =>
      screen.getByRole('button', { name }) as HTMLButtonElement
    const press = (key: string) => fireEvent.click(button(t(key)))
    const editor = () =>
      document.querySelector('textarea.flowchart-editor') as HTMLTextAreaElement
    /** Types in the field on the shape and ends with Enter */
    const type = (text: string) => {
      fireEvent.change(editor(), { target: { value: text } })
      fireEvent.keyDown(editor(), { key: 'Enter' })
    }
    const add = (kind: string, text?: string) => {
      press(`flowchart_kind_${kind}`)
      if (text !== undefined) type(text)
    }
    const code = () => screen.queryByTestId('flowchart-code')?.textContent ?? ''
    const drawn = (kind: string, text: string) =>
      button(`${t(`flowchart_kind_${kind}`)}: ${text}`)
    return {
      screen,
      onInsert,
      onCancel,
      button,
      press,
      editor,
      type,
      add,
      code,
      drawn,
    }
  }

  it('grows a connected chart with a few presses', function () {
    const { add, code, press, onInsert, button } = renderModal()
    expect(button(t('insert')).disabled).to.be.true
    add('start', 'Begin')
    add('decision', 'Ready?')
    add('process', 'Go')
    expect(code()).to.include(
      '\\node[start, grey box] (begin) at (0,0) {Begin};'
    )
    expect(code()).to.include('(ready) at (0,-2.5) {Ready?};')
    expect(code()).to.include('\\draw[->] (begin) -- (ready);')
    // the first way out of a decision is Yes
    expect(code()).to.include(
      `\\draw[->] (ready) -- node[right] {${t('flowchart_yes')}} (go);`
    )
    press('insert')
    expect(onInsert).to.have.been.calledOnce
    expect(onInsert.firstCall.args[0]).to.equal(code())
    expect(onInsert.firstCall.args[1].tikzLibraries).to.deep.equal([
      'shapes.geometric',
      'arrows.meta',
    ])
  })

  it('leaves the label as it was after Escape', function () {
    const { add, code, editor } = renderModal()
    add('process')
    expect(editor().value).to.equal(t('flowchart_text_step'))
    fireEvent.change(editor(), { target: { value: 'nothing' } })
    fireEvent.keyDown(editor(), { key: 'Escape' })
    expect(code()).to.include(`{${t('flowchart_text_step')}}`)
    expect(editor()).to.be.null
  })

  it('starts from a ready chart and tidies it up', function () {
    const { press, code, screen } = renderModal()
    fireEvent.click(screen.getByText(t('flowchart_starter_login')))
    expect(code()).to.include('\\node[decision, blue box]')
    const before = code()
    press('flowchart_tidy_right')
    expect(code()).to.not.equal(before)
    press('undo')
    expect(code()).to.equal(before)
    press('redo')
    expect(code()).to.not.equal(before)
    press('undo')
    press('undo')
    // empty again
    screen.getByText(t('flowchart_empty'))
  })

  it('moves, writes on, duplicates and deletes with the keyboard', function () {
    const { add, code, drawn, editor, type, button } = renderModal()
    add('process', 'One')
    const one = drawn('process', 'One')
    fireEvent.focus(one)
    fireEvent.keyDown(one, { key: 'ArrowRight' })
    fireEvent.keyDown(one, { key: 'ArrowRight' })
    fireEvent.keyDown(one, { key: 'ArrowDown' })
    expect(code()).to.include('(one) at (1,-0.5)')
    // steps in a row are taken back together
    fireEvent.keyDown(one, { key: 'z', ctrlKey: true })
    expect(code()).to.include('(one) at (0,0)')
    fireEvent.keyDown(one, { key: 'Z', ctrlKey: true, shiftKey: true })
    expect(code()).to.include('(one) at (1,-0.5)')

    fireEvent.keyDown(drawn('process', 'One'), { key: 'Enter' })
    expect(editor().value).to.equal('One')
    type('Two')
    fireEvent.keyDown(drawn('process', 'Two'), { key: 'd', ctrlKey: true })
    expect(code()).to.include('(two-2)')
    fireEvent.keyDown(document.querySelector('.flowchart-shape.is-selected')!, {
      key: 'Delete',
    })
    expect(code()).to.not.include('(two-2)')
    expect(button(t('insert')).disabled).to.be.false
  })

  it('connects two shapes from the panel, and changes the arrow', function () {
    const { screen, code, press, drawn } = renderModal({
      initial: {
        chart: chart([
          shape('a', { kind: 'decision', label: 'A' }),
          shape('b', { label: 'B', x: 5, y: 4 }),
        ]),
        frame: 'center',
      },
    })
    fireEvent.focus(drawn('decision', 'A'))
    press('flowchart_connect')
    expect(code()).to.include(
      `\\draw[->] (a.east) -| node[pos=0.25, above] {${t('flowchart_yes')}} (b.north);`
    )
    // the new arrow is selected
    press('flowchart_no')
    fireEvent.click(screen.getByLabelText(t('flowchart_dashed')))
    fireEvent.change(screen.getByLabelText(t('flowchart_line')), {
      target: { value: 'straight' },
    })
    expect(code()).to.match(
      new RegExp(
        `\\[->, dashed\\] \\(a\\) -- node\\[above right\\] \\{${t('flowchart_no')}\\} \\(b\\)`
      )
    )
    press('flowchart_turn')
    expect(code()).to.include('\\draw[->, dashed] (b) --')
  })

  it('changes the colour, kind and width of a shape', function () {
    const { screen, code, add } = renderModal()
    add('process', 'One')
    fireEvent.click(screen.getByLabelText(t('flowchart_colour_red')))
    fireEvent.change(screen.getByLabelText(t('flowchart_shape')), {
      target: { value: 'state' },
    })
    fireEvent.change(screen.getByLabelText(t('flowchart_width')), {
      target: { value: 'wide' },
    })
    expect(code()).to.include('\\node[state, red box, text width=2cm] (one)')
  })

  it('drags a shape on the grid and draws an arrow from a grip', function () {
    const { code, editor } = renderModal({
      initial: {
        chart: chart([
          shape('a', { label: 'A' }),
          shape('b', { label: 'B', y: 3 }),
        ]),
        frame: 'center',
      },
    })
    const canvas = document.querySelector('.flowchart-canvas')!
    const point = (
      type: 'pointerDown' | 'pointerMove' | 'pointerUp',
      target: Element,
      x: number,
      y: number
    ) => {
      const event = createEvent[type](target, { button: 0 })
      Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
        pointerId: { value: 1 },
        pointerType: { value: 'mouse' },
      })
      fireEvent(target, event)
    }
    // jsdom has no layout: the view is at the smallest zoom, 10 px for 1 cm
    const move = (id: string, dx: number, dy: number) => {
      const target = document.querySelector(`[data-shape="${id}"] path`)!
      point('pointerDown', target, 100, 100)
      point('pointerMove', canvas, 100 + dx, 100 + dy)
      point('pointerUp', canvas, 100 + dx, 100 + dy)
    }
    move('a', 11, -19)
    expect(code()).to.include('at (1,2) {A}')
    // a press without a move only selects
    move('b', 1, 0)
    expect(code()).to.include('at (0,-3) {B}')
    const grip = document.querySelector(
      '[data-shape="b"] [data-handle="east"] circle'
    )!
    point('pointerDown', grip, 200, 200)
    point('pointerUp', canvas, 200, 200)
    expect(code()).to.include('\\draw[->] (b) --')
    expect(document.querySelectorAll('.flowchart-shape')).to.have.length(3)
    // two presses in a row open the field for the text
    fireEvent.keyDown(editor(), { key: 'Escape' })
    move('a', 0, 0)
    expect(editor()).to.be.null
    move('a', 0, 0)
    expect(editor().value).to.equal('A')
  })

  it('says what is wrong with broken math, and does not insert it', function () {
    const { add, screen, button } = renderModal()
    add('process', '$x$ and $y')
    expect(screen.getAllByText(t('flowchart_label_invalid'))).to.not.be.empty
    expect(button(t('insert')).disabled).to.be.true
  })

  it('writes the caption and label, and refuses a bad label', function () {
    const { add, code, screen, button } = renderModal()
    add('process', 'One')
    fireEvent.change(screen.getByLabelText(t('flowchart_caption')), {
      target: { value: 'Half & half' },
    })
    expect(code()).to.include(
      '\\caption{Half \\& half}\n  \\label{fig:flowchart}'
    )
    fireEvent.change(screen.getByLabelText(t('flowchart_figure_label')), {
      target: { value: 'a}b' },
    })
    screen.getByText(t('flowchart_figure_label_invalid'))
    expect(button(t('insert')).disabled).to.be.true
    fireEvent.click(screen.getByLabelText(t('flowchart_in_figure')))
    expect(code()).to.match(/^\\begin\{center\}/)
    expect(button(t('insert')).disabled).to.be.false
  })

  it('opens a chart again and updates it', function () {
    const { press, onInsert, code, onCancel, screen } = renderModal({
      initial: {
        chart: chart([shape('a'), shape('b', { y: 2 })], [arrow('a', 'b')]),
        frame: { caption: 'Old', label: 'fig:old' },
      },
    })
    expect(code()).to.include('\\caption{Old}\n  \\label{fig:old}')
    expect(screen.queryByText(t('flowchart_was_changed'))).to.be.null
    press('flowchart_update')
    expect(onInsert).to.have.been.calledOnce
    // nothing was changed: it closes without a question
    press('cancel')
    expect(onCancel).to.have.been.calledOnce
  })

  it('asks before a new drawing is thrown away', async function () {
    const { press, add, onCancel, screen } = renderModal()
    add('process', 'One')
    press('cancel')
    screen.getByText(t('flowchart_discard_question'))
    expect(onCancel).to.not.have.been.called
    press('flowchart_go_on')
    expect(screen.queryByText(t('flowchart_discard_question'))).to.be.null
    // Escape first leaves the selected shape, then asks too
    fireEvent.keyDown(document.body, { key: 'Escape', keyCode: 27 })
    expect(screen.queryByText(t('flowchart_discard_question'))).to.be.null
    fireEvent.keyDown(document.body, { key: 'Escape', keyCode: 27 })
    await waitFor(() => screen.getByText(t('flowchart_discard_question')))
    press('flowchart_discard')
    expect(onCancel).to.have.been.calledOnce
  })

  it('puts no figure in a figure or in a box', function () {
    const first = renderModal({ place: 'figure' })
    first.add('start', 'Begin')
    first.screen.getByText(t('flowchart_keeps_figure'))
    expect(first.code()).to.match(/^\\begin\{tikzpicture\}/)
    cleanup()
    const second = renderModal({ place: 'box' })
    second.add('start', 'Begin')
    expect(second.code()).to.match(/^\\begin\{center\}/)
  })

  it('leaves the focus where the person went from a label', async function () {
    const { add, editor, screen, drawn } = renderModal()
    add('process')
    const caption = screen.getByLabelText(t('flowchart_caption'))
    fireEvent.change(editor(), { target: { value: 'Typed' } })
    caption.focus()
    await waitFor(() => expect(editor()).to.be.null)
    drawn('process', 'Typed')
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(document.activeElement).to.equal(caption)
  })

  it('says when there is no preamble, a changed chart or a shrunk one', function () {
    const { screen } = renderModal({
      hasPreamble: false,
      wasChanged: true,
      initial: {
        chart: chart(
          Array.from({ length: 9 }, (_, i) => shape(`s${i}`, { x: 4 * i }))
        ),
        frame: 'other',
      },
    })
    screen.getByText(t('flowchart_no_preamble'))
    screen.getByText(t('flowchart_was_changed'))
    screen.getByText(t('flowchart_keeps_figure'))
    screen.getByText(/%/, { selector: '.flowchart-notice' })
  })
})
