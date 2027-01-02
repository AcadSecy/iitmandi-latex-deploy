import { ComponentProps } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import ChartDialog, {
  forgetDraft,
} from '../../frontend/js/components/chart-dialog'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const MAIN = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'

describe('ChartDialog', function () {
  beforeEach(function () {
    resetMeta()
    forgetDraft()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderDialog(
    props: Partial<ComponentProps<typeof ChartDialog>> = {}
  ) {
    const onInsert = sinon.stub()
    const screen = render(
      <ChartDialog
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
    const paste = (text: string) =>
      fireEvent.paste(cell(0, 0), { clipboardData: { getData: () => text } })
    const kind = (name: string) =>
      fireEvent.click(screen.getByLabelText(t(`chart_kind_${name}`)))
    const submit = () => {
      fireEvent.submit(document.getElementById('chart-form')!)
      return onInsert.lastCall?.args[0] as string
    }
    const button = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    return { screen, onInsert, cell, paste, kind, submit, button }
  }

  it('draws bars from what is pasted', function () {
    const { screen, paste, submit, button } = renderDialog()
    expect(button().disabled).to.equal(true)
    screen.getByText(t('chart_empty'))
    paste('City\tRain (mm)\nMandi\t1,5\nShimla\t2,5\nKullu\t4')
    screen.getByTestId('chart-picture')
    const code = submit()
    expect(code).to.contain('(1, 1.5) (2, 2.5) (3, 4)')
    expect(code).to.contain('xlabel={City}')
    expect(code).to.contain('ylabel={Rain (mm)}')
    expect(code).to.contain('\\caption{Rain by city}')
    expect(code).to.contain('\\label{fig:chart}')
  })

  it('shows an example for every kind and inserts it', function () {
    const { screen, kind, submit } = renderDialog()
    for (const name of ['bar', 'histogram', 'box', 'pie', 'curves']) {
      kind(name)
      fireEvent.click(screen.getByText(t('chart_example')))
      screen.getByTestId('chart-picture')
      expect(submit(), name).to.match(/^\\begin\{figure\}[^]*\\end\{figure\}$/)
      expect(submit()).to.not.contain('chart_')
    }
  })

  it('changes the number of classes and goes back', function () {
    const { screen, kind } = renderDialog()
    kind('histogram')
    fireEvent.click(screen.getByText(t('chart_example')))
    const count = () => Number(document.querySelector('output')!.textContent)
    const first = count()
    fireEvent.click(screen.getByLabelText(t('chart_more')))
    fireEvent.click(screen.getByLabelText(t('chart_more')))
    expect(count()).to.equal(first + 2)
    fireEvent.click(screen.getByText(t('chart_classes_auto')))
    expect(count()).to.equal(first)
    expect(screen.getByTestId('chart-summary').textContent).to.contain('28')
  })

  it('warns about many slices and joins them', function () {
    const { screen, paste, kind, submit } = renderDialog()
    kind('pie')
    paste([...'abcdefghij'].map((name, i) => `${name}\t${20 - i}`).join('\n'))
    screen.getByText(t('chart_many_slices', { count: 10 }), { exact: false })
    fireEvent.click(screen.getByText(t('chart_join_small')))
    expect(submit()).to.contain(t('chart_other'))
    expect(
      screen.queryByText(t('chart_many_slices', { count: 10 }), {
        exact: false,
      })
    ).to.equal(null)
  })

  it('turns the labels with the bars', function () {
    const { screen, paste, submit } = renderDialog()
    paste('City\tFood (Rs)\tRent (Rs)\nA\t1\t2\nB\t3\t4')
    fireEvent.change(screen.getByLabelText(t('chart_ylabel')), {
      target: { value: 'Cost (Rs)' },
    })
    expect(submit()).to.contain('\\caption{Cost by city}')
    fireEvent.click(screen.getByLabelText(t('chart_horizontal')))
    const code = submit()
    expect(code).to.contain('xlabel={Cost (Rs)}')
    expect(code).to.contain('ylabel={City}')
    expect(code).to.contain('\\caption{Cost by city}')
  })

  it('marks cells that are no numbers', function () {
    const { screen, paste, cell } = renderDialog()
    paste('a\tb\nx\t5\ny\tmany\nz\t7')
    screen.getByText(t('chart_bad_cells', { cells: 'B2 "many"' }))
    expect(cell(1, 1).getAttribute('aria-invalid')).to.equal('true')
    paste('a\tb\nआशा\t5\ny\t7')
    screen.getByText(t('chart_hindi'))
  })

  it('draws functions and explains a mistake', function () {
    const { screen, kind, submit } = renderDialog()
    kind('curves')
    const field = screen.getByLabelText(t('chart_function'))
    fireEvent.change(field, { target: { value: 'sen(x)' } })
    screen.getByText(t('chart_problem_name', { text: 'sen' }))
    fireEvent.change(field, { target: { value: 'x^2 - 3x' } })
    expect(submit()).to.contain('{x^2 - 3*x};')
    fireEvent.click(
      screen.getByRole('button', { name: t('chart_add_function') })
    )
    fireEvent.change(screen.getAllByLabelText(t('chart_function'))[1], {
      target: { value: 'sqrt(x)' },
    })
    const code = submit()
    expect(code).to.contain('\\addlegendentry{$\\sqrt{x}$}')
    expect(code).to.contain('chartred, thick, dashed')
    fireEvent.click(
      screen.getByLabelText(t('chart_curve_remove', { number: 2 }))
    )
    expect(submit()).to.not.contain('sqrt')
  })

  it('adds a curve when data is pasted beside functions', function () {
    const { screen, kind, submit, paste } = renderDialog()
    kind('curves')
    fireEvent.click(screen.getByRole('button', { name: t('chart_add_data') }))
    paste('t\tv\n1\t2\n2\t3')
    expect(submit()).to.contain('(1, 2) (2, 3)')
  })

  it('reads a CSV file of the project', async function () {
    const { screen } = renderDialog({
      listFiles: async () => ['data/a.csv'],
      readFile: async () => 'Name,Marks\nA,5\nB,7',
    })
    fireEvent.click(screen.getByText(t('chart_from_file')))
    fireEvent.change(await screen.findByDisplayValue(t('chart_choose_file')), {
      target: { value: 'data/a.csv' },
    })
    await waitFor(() => screen.getByTestId('chart-picture'))
  })

  it('shows what the main file needs in a chapter', function () {
    const { screen, paste } = renderDialog({ hasPreamble: false })
    paste('a\t1\nb\t2')
    screen.getByText(t('chart_no_preamble'))
    screen.getByText(/\\usepackage\{pgfplots\}/)
  })

  it('keeps the data when it is closed', function () {
    const first = renderDialog()
    first.paste('a\t1\nb\t2')
    first.screen.unmount()
    const second = renderDialog()
    expect(second.cell(1, 0).value).to.equal('b')
  })
})
