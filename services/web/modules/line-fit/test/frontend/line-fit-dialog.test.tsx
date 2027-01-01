import { ComponentProps } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import LineFitDialog, {
  forgetDraft,
} from '../../frontend/js/components/line-fit-dialog'
import { FileTooLarge } from '../../frontend/js/project-file'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'

describe('LineFitDialog', function () {
  beforeEach(function () {
    resetMeta()
    forgetDraft()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderDialog(
    props: Partial<ComponentProps<typeof LineFitDialog>> = {}
  ) {
    const onInsert = sinon.stub()
    const screen = render(
      <LineFitDialog
        hasPreamble
        selection=""
        documentText={MAIN}
        listFiles={async () => []}
        readFile={async () => ''}
        onInsert={onInsert}
        onCancel={() => {}}
        {...props}
      />
    )
    const cell = (row: number, column: number) =>
      document.querySelector<HTMLInputElement>(
        `[data-cell="${row},${column}"]`
      )!
    const type = (row: number, column: number, value: string) =>
      fireEvent.change(cell(row, column), { target: { value } })
    const paste = (text: string, row = 0, column = 0) =>
      fireEvent.paste(cell(row, column), {
        clipboardData: { getData: () => text },
      })
    const insert = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    const submit = () => {
      fireEvent.submit(document.getElementById('line-fit-form')!)
      return onInsert.lastCall?.args[0] as string
    }
    return { screen, onInsert, cell, type, paste, insert, submit }
  }

  it('shows whole numbers beside the marks when values differ little', function () {
    const { paste } = renderDialog()
    paste('1700000000\t1\n1700000010\t2\n1700000020\t3.1\n1700000030\t4')
    const texts = [...document.querySelectorAll('.line-fit-paper text')].map(
      text => text.textContent
    )
    expect(texts.filter(text => text?.startsWith('17'))).to.deep.equal([
      '1700000000',
      '1700000020',
    ])
    expect(texts.join()).to.not.contain('·10')
  })

  it('fits what is typed', function () {
    const { screen, type, insert } = renderDialog()
    expect(insert().disabled).to.equal(true)
    screen.getByText(t('line_fit_problem_few'))
    type(-1, 0, 'Time (s)')
    type(-1, 1, 'Distance (m)')
    for (const [row, [x, y]] of [
      ['1', '2.1'],
      ['2', '3.9'],
      ['3', '6.2'],
      ['4', '7.9'],
    ].entries()) {
      type(row, 0, x)
      type(row, 1, y)
    }
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal(
      '(1.97 ± 0.08) m/s'
    )
    expect(screen.getByTestId('line-fit-intercept').textContent).to.equal(
      '(0.1 ± 0.2) m'
    )
    screen.getByTestId('line-fit-plot')
    expect(insert().disabled).to.equal(false)
  })

  it('takes a table with errors from a spreadsheet', function () {
    const { screen, paste, cell, submit } = renderDialog()
    paste(
      'Time (s)\tU (V)\tdU (V)\r\n0,5\t1,3\t0,1\r\n1,0\t2,1\t0,1\r\n1,5\t3,4\t0,2\r\n2,0\t3,9\t0,1\r\n2,5\t5,2\t0,3\r\n3,0\t5,8\t0,2\r\n'
    )
    expect(cell(0, 1).value).to.equal('1,3')
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal(
      '(1.81 ± 0.07) V/s'
    )
    expect(screen.getByTestId('line-fit-chi').textContent).to.equal('1.25')
    const code = submit()
    expect(code).to.contain('0.5  1.3  0.1 \\\\')
    expect(code).to.contain('y error=dy')
    expect(code).to.contain('\\caption{U against time with the best line}')
    expect(code).to.contain('\\label{fig:line-fit}')
  })

  it('lets one change the columns', function () {
    const { screen, paste } = renderDialog()
    paste('a\tb\tc\n1\t10\t3\n2\t20\t5\n3\t30\t7')
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal('10')
    fireEvent.change(
      screen.getByLabelText(t('line_fit_column_role', { column: 3 })),
      { target: { value: 'y' } }
    )
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal('2')
    // y belongs to one column only
    expect(
      (
        screen.getByLabelText(
          t('line_fit_column_role', { column: 2 })
        ) as HTMLSelectElement
      ).value
    ).to.equal('none')
    screen.getByText(t('line_fit_exact'))
  })

  it('points a wrong reading out and keeps it', function () {
    const { screen, paste, submit } = renderDialog()
    paste(
      'x\ty\n1\t2.1\n2\t3.9\n3\t6.2\n4\t7.8\n5\t19.1\n6\t12.1\n7\t13.9\n8\t16.2'
    )
    screen.getByText(t('line_fit_far_scatter', { rows: '5' }))
    expect(document.querySelectorAll('.line-fit-far')).to.have.length(1)
    expect(document.querySelectorAll('.line-fit-ring')).to.have.length(1)
    expect(submit()).to.contain('5  19.1 \\\\')
  })

  it('says what it can not use', function () {
    const { screen, paste, type } = renderDialog()
    paste('x\ty\tdy\n1\t2\t0.1\n2\tabc\t0.1\n3\t6\t0\n4\t\t0.1\n5\t10\t0.1')
    screen.getByText(
      t('line_fit_bad_cells', {
        cells: t('line_fit_bad_cell', { row: 2, text: 'abc' }),
      })
    )
    screen.getByText(t('line_fit_incomplete_rows', { rows: '4' }))
    screen.getByText(t('line_fit_zero_errors', { rows: '3' }))
    expect(document.querySelectorAll('.line-fit-bad')).to.have.length(1)
    type(1, 1, '4')
    expect(document.querySelectorAll('.line-fit-bad')).to.have.length(0)
  })

  it('explains why there is no line', function () {
    const { screen, paste, insert } = renderDialog()
    paste('1\t2\n1\t3\n1\t4')
    screen.getByText(t('line_fit_problem_same_x'))
    expect(insert().disabled).to.equal(true)
    paste('0\t2\n1\t3\n2\t4')
    fireEvent.click(screen.getByText(t('line_fit_model_power')))
    screen.getByText(t('line_fit_problem_not_positive', { rows: '1' }))
  })

  it('asks what 1,234 means', function () {
    const { screen, paste } = renderDialog()
    paste('1\t1,234\n2\t2,468\n3\t3,702')
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal('1.234')
    fireEvent.click(screen.getByText(t('line_fit_commas_change')))
    expect(screen.getByTestId('line-fit-slope').textContent).to.equal('1234')
  })

  it('writes the results as a sentence or a table', function () {
    const { screen, submit, onInsert } = renderDialog()
    fireEvent.click(screen.getByText(t('line_fit_example')))
    fireEvent.change(screen.getByLabelText(t('line_fit_extra')), {
      target: { value: 'sentence' },
    })
    expect(submit()).to.contain(
      'has the slope $b = (25.0 \\pm 0.6)\\,\\mathrm{N/m}$\nand the intercept $a = (0.01 \\pm 0.05)\\,\\mathrm{N}$.'
    )
    fireEvent.change(screen.getByLabelText(t('line_fit_extra')), {
      target: { value: 'table' },
    })
    expect(submit()).to.contain('\\label{tab:line-fit}')
    expect(
      onInsert.lastCall.args[1].packages.map((p: { name: string }) => p.name)
    ).to.include('booktabs')
  })

  it('escapes what is typed for the labels', function () {
    const { screen, submit } = renderDialog()
    fireEvent.click(screen.getByText(t('line_fit_example')))
    fireEvent.change(screen.getByLabelText(t('line_fit_xlabel')), {
      target: { value: '50% & more_' },
    })
    expect(submit()).to.contain('xlabel={50\\% \\& more\\_}')
  })

  it('reads a file of the project', async function () {
    const readFile = sinon.stub().resolves('x,y\n1,2\n2,4\n3,6.1')
    const { screen } = renderDialog({
      listFiles: async () => ['data/run 1.csv'],
      readFile,
    })
    fireEvent.click(screen.getByText(t('line_fit_from_file')))
    const select = await screen.findByLabelText(t('line_fit_file'))
    fireEvent.change(select, { target: { value: 'data/run 1.csv' } })
    await screen.findByTestId('line-fit-plot')
    expect(readFile).to.have.been.calledOnceWith('data/run 1.csv')
    readFile.rejects(new FileTooLarge())
    fireEvent.change(select, { target: { value: '' } })
    fireEvent.change(select, { target: { value: 'data/run 1.csv' } })
    await screen.findByText(t('line_fit_file_too_large', { most: 500 }))
    // what was there stays
    screen.getByTestId('line-fit-plot')
  })

  it('says when there are no files or too many rows', async function () {
    const { screen, paste } = renderDialog()
    fireEvent.click(screen.getByText(t('line_fit_from_file')))
    await screen.findByText(t('line_fit_no_files'))
    paste(Array.from({ length: 501 }, (_, i) => `${i}\t${i}`).join('\n'))
    screen.getByText(t('line_fit_too_many_rows', { rows: 501, most: 500 }))
  })

  it('moves with the arrow keys, and Enter does not insert', function () {
    const { cell, onInsert } = renderDialog()
    cell(0, 0).focus()
    fireEvent.keyDown(cell(0, 0), { key: 'ArrowDown' })
    expect(document.activeElement).to.equal(cell(1, 0))
    fireEvent.keyDown(cell(1, 0), { key: 'ArrowRight' })
    expect(document.activeElement).to.equal(cell(1, 1))
    fireEvent.keyDown(cell(1, 1), { key: 'Enter' })
    expect(document.activeElement).to.equal(cell(2, 1))
    fireEvent.keyDown(cell(2, 1), { key: 'Enter', shiftKey: true })
    expect(document.activeElement).to.equal(cell(1, 1))
    expect(onInsert.called).to.equal(false)
  })

  it('keeps the readings when it is closed, and starts with a selection', function () {
    const first = renderDialog()
    first.type(0, 0, '12')
    first.screen.unmount()
    const second = renderDialog()
    expect(second.cell(0, 0).value).to.equal('12')
    second.screen.unmount()
    const third = renderDialog({ selection: '1 2\n3 4\n5 6' })
    expect(third.cell(2, 1).value).to.equal('6')
  })

  it('says what a main file needs, and finds a free label', async function () {
    const { screen, submit } = renderDialog({
      hasPreamble: false,
      documentText: '\\label{fig:line-fit}',
    })
    screen.getByText(t('line_fit_no_preamble'))
    fireEvent.click(screen.getByText(t('line_fit_example')))
    await waitFor(() => screen.getByTestId('line-fit-plot'))
    const code = submit()
    expect(code).to.contain('\\label{fig:line-fit-2}')
    expect(code).to.contain('\\pgfplotsset{compat=1.18}')
  })
})
