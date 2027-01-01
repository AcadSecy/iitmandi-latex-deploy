import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import GanttModal, {
  ExistingChart,
} from '../../frontend/js/components/gantt-modal'
import { ganttCode } from '../../frontend/js/gantt-code'
import { parseGantt } from '../../frontend/js/gantt-parse'
import { starter } from '../../frontend/js/gantt-starters'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const setting = {
  float: 'figure[htbp]',
  label: 'fig:work-plan',
  compact: false,
}

describe('GanttModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal({
    existing = null,
    hasPreamble = true,
  }: { existing?: ExistingChart | null; hasPreamble?: boolean } = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <GanttModal
        hasPreamble={hasPreamble}
        existing={existing}
        setting={setting}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const click = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name }))
    const choose = (label: string, value: string | number) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const code = () => screen.getByTestId('gantt-code').textContent!
    const bar = (name: RegExp) => screen.getByRole('button', { name })
    return { screen, onInsert, click, choose, code, bar }
  }

  // one column is at least as wide as the pointer moves here
  function drag(element: Element, columns: number, width: number) {
    fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: 300 })
    const steps = Math.abs(columns)
    for (let i = 1; i <= steps; i++) {
      fireEvent.pointerMove(element, {
        pointerId: 1,
        clientX: 300 + (columns / steps) * i * width,
      })
    }
    fireEvent.pointerUp(element, { pointerId: 1 })
  }
  // 12 weeks beside names of 173 px in the default width of 640 px
  const WEEK = (640 - 173 - 32) / 12

  it('opens with a plan that can be inserted at once', function () {
    const { click, onInsert, code } = renderModal()
    click(t('insert'))
    expect(onInsert).to.have.been.calledOnceWith(code(), false)
    const { chart } = parseGantt(code())!
    expect(chart.rows.map(({ name }) => name)).to.include('First prototype')
  })

  it('starts from another plan and gets the first one back with undo', function () {
    const { click, code } = renderModal()
    const first = code()
    click(t('gantt_starter_lab'))
    expect(code()).to.include('\\gantttitle{Week}{12}')
    click(t('undo'))
    expect(code()).to.equal(first)
    click(t('redo'))
    expect(code()).to.include('\\gantttitle{Week}{12}')
  })

  it('moves a bar by dragging, with the rows that wait for it', function () {
    const { screen, click, code } = renderModal()
    click(t('gantt_starter_lab'))
    drag(screen.getByTestId('gantt-move-2'), 1, WEEK)
    expect(code()).to.include('{Order the parts}{3}{4}')
    expect(code()).to.include('{Build the setup}{5}{7}')
    // one drag is one step
    click(t('undo'))
    expect(code()).to.include('{Order the parts}{2}{3}')
    expect(code()).to.include('{Build the setup}{4}{6}')
  })

  it('changes the length by dragging an end', function () {
    const { screen, click, code } = renderModal()
    click(t('gantt_starter_lab'))
    drag(screen.getByTestId('gantt-end-7'), -2, WEEK)
    expect(code()).to.include('{Report}{10}{10}')
    drag(screen.getByTestId('gantt-start-7'), -3, WEEK)
    expect(code()).to.include('{Report}{7}{10}')
  })

  it('moves bars with the arrow keys', function () {
    const { screen, click, code, bar } = renderModal()
    click(t('gantt_starter_lab'))
    const report = bar(/^Report,/)
    fireEvent.keyDown(report, { key: 'ArrowLeft' })
    expect(code()).to.include('{Report}{9}{11}')
    fireEvent.keyDown(report, { key: 'ArrowRight', shiftKey: true })
    expect(code()).to.include('{Report}{9}{12}')
    fireEvent.keyDown(report, { key: 'ArrowLeft', altKey: true })
    expect(code()).to.include('{Report}{8}{12}')
    within(screen.getByTestId('gantt-preview')).getByRole('status')
    fireEvent.keyDown(report, { key: 'ArrowUp' })
    expect(document.activeElement).to.equal(bar(/^Data analysis,/))
    fireEvent.keyDown(document.activeElement!, { key: 'Delete' })
    expect(code()).to.not.include('Data analysis')
  })

  it('changes names and times in the list', function () {
    const { choose, code } = renderModal()
    choose(t('gantt_name_of_row', { number: 2 }), 'R&D')
    expect(code()).to.include('\\ganttbar{R\\&D}{1}{2}')
    choose(t('gantt_end_of', { name: 'R&D' }), 4)
    expect(code()).to.include('\\ganttbar{R\\&D}{1}{4}')
    choose(t('gantt_start_of', { name: 'R&D' }), 5)
    expect(code()).to.include('\\ganttbar{R\\&D}{5}{5}')
  })

  it('adds, orders and removes rows', function () {
    const { screen, click, code } = renderModal()
    click(t('gantt_starter_empty'))
    click(t('gantt_add_milestone'))
    const name = screen.getByLabelText(t('gantt_name_of_row', { number: 2 }))
    fireEvent.change(name, { target: { value: 'Done' } })
    const rows = () =>
      code()
        .split('\n')
        .filter(line => /\\gantt(bar|milestone)[{[]/.test(line))
        .map(line => /\{(.*?)\}/.exec(line)![1])
    expect(rows()).to.deep.equal(['First task', 'Done'])
    fireEvent.keyDown(
      screen.getByRole('button', {
        name: t('gantt_reorder', { name: 'Done' }),
      }),
      { key: 'ArrowUp' }
    )
    expect(rows()).to.deep.equal(['Done', 'First task'])
    click(t('gantt_remove_row', { name: 'Done' }))
    click(t('gantt_remove_row', { name: 'First task' }))
    screen.getByText(t('gantt_empty'))
    expect(
      (screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement)
        .disabled
    ).to.equal(true)
  })

  it('goes on to a new row with Enter in the last name', function () {
    const { screen, click } = renderModal()
    click(t('gantt_starter_empty'))
    fireEvent.keyDown(
      screen.getByLabelText(t('gantt_name_of_row', { number: 1 })),
      { key: 'Enter' }
    )
    screen.getByLabelText(t('gantt_name_of_row', { number: 2 }))
  })

  it('links rows and shows progress', function () {
    const { screen, click, choose, code, bar } = renderModal()
    click(t('gantt_starter_lab'))
    fireEvent.focus(bar(/^Data analysis,/))
    choose(t('gantt_after'), 1)
    expect(code()).to.include('(t1.south east) |- (t6.west)')
    fireEvent.click(screen.getByLabelText(t('gantt_show_progress')))
    const [, field] = screen.getAllByLabelText(t('gantt_progress'))
    fireEvent.change(field, { target: { value: '250' } })
    expect(code()).to.include('progress=100]{Data analysis}')
  })

  it('takes rows from a spreadsheet', function () {
    const { screen, click, choose, code } = renderModal()
    click(t('gantt_paste'))
    choose(t('gantt_paste_label'), 'Read\t1\t3\nBad\tsoon\t4\nDemo\t4')
    click(t('gantt_paste_replace'))
    expect(code()).to.include('\\ganttbar{Read}{1}{3} \\\\')
    expect(code()).to.include('\\ganttmilestone{Demo}{4}')
    screen.getByText(/Bad/)
  })

  it('changes scale, start, length, colours and caption', function () {
    const { screen, choose, code } = renderModal()
    choose(t('gantt_first_month'), 1)
    choose(t('gantt_year'), new Date().getFullYear())
    expect(code()).to.include('{Jan,Feb,')
    choose(t('gantt_scale'), 'weeks')
    choose(t('gantt_number_of_weeks'), 16)
    expect(code()).to.include('\\gantttitlelist{1,...,16}{1}')
    fireEvent.click(screen.getByLabelText(t('gantt_style_gray')))
    expect(code()).to.include('{HTML}{6B6B6B}')
    choose(t('gantt_caption'), 'My 100% plan')
    expect(code()).to.include('\\caption{My 100\\% plan}')
    fireEvent.click(screen.getByLabelText(t('gantt_figure')))
    expect(code()).to.include('\\begin{center}')
  })

  it('loads the chart at the cursor and updates it', function () {
    const chart = { ...starter('phd'), caption: 'Mine' }
    const { onInsert, click, code } = renderModal({
      existing: { status: 'readable', chart, lookChanged: false },
    })
    expect(code()).to.equal(ganttCode(chart))
    click(t('gantt_update'))
    expect(onInsert).to.have.been.calledOnceWith(ganttCode(chart), true)
  })

  it('can make a new chart next to the one at the cursor', function () {
    const { onInsert, click } = renderModal({
      existing: {
        status: 'readable',
        chart: starter('phd'),
        lookChanged: true,
      },
    })
    click(t('gantt_start_new'))
    click(t('insert'))
    expect(onInsert.firstCall.args[1]).to.equal(false)
  })

  it('says when a chart cannot be opened and when there is no preamble', function () {
    const { screen } = renderModal({
      existing: { status: 'unreadable' },
      hasPreamble: false,
    })
    screen.getByText(t('gantt_unreadable'))
    screen.getByText(t('gantt_no_preamble'))
  })
})
