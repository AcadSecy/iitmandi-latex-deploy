import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { withModalFocusTestEnv } from '../../../../test/frontend/helpers/modal-focus'
import InsertPlotModal from '../../frontend/js/components/insert-plot-modal'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

describe('InsertPlotModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal({
    files = ['data.csv'],
    contents = { 'data.csv': 't,v\n0,1\n1,4\n' } as Record<string, string>,
    hasPreamble = true,
  } = {}) {
    const onInsert = sinon.stub()
    const listFiles = sinon.stub().resolves(files)
    const readFile = sinon
      .stub()
      .callsFake(async (path: string) => contents[path] ?? '')
    const screen = render(
      <InsertPlotModal
        hasPreamble={hasPreamble}
        listFiles={listFiles}
        readFile={readFile}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const insertButton = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    return { screen, onInsert, listFiles, readFile, insertButton }
  }

  it('inserts a function plot of x^2 on -2 to 2 by default', function () {
    const { screen, onInsert, insertButton, listFiles } = renderModal()
    expect(
      (screen.getByLabelText(t('plot_expression')) as HTMLInputElement).value
    ).to.equal('x^2')
    expect(screen.getByTestId('insert-plot-code').textContent).to.include(
      '\\addplot[blue, thick, domain=-2:2, samples=100] {x^2};'
    )
    fireEvent.change(screen.getByLabelText(t('plot_x_label')), {
      target: { value: 'Speed & time' },
    })
    fireEvent.click(insertButton())
    expect(onInsert).to.have.been.calledOnce
    const code = onInsert.firstCall.args[0] as string
    expect(code).to.include('\\begin{axis}[')
    expect(code).to.include('xlabel={Speed \\& time},')
    // the project files are not read for a function
    expect(listFiles).not.to.have.been.called
  })

  it('explains what is wrong and refuses to insert', function () {
    const { screen, onInsert, insertButton } = renderModal()
    const expression = screen.getByLabelText(t('plot_expression'))
    fireEvent.change(expression, { target: { value: 'y^2' } })
    screen.getByText(t('plot_expression_name', { name: 'y' }))
    expect(insertButton().disabled).to.be.true

    fireEvent.change(expression, { target: { value: 'x^2' } })
    fireEvent.change(screen.getByLabelText(t('plot_domain_to')), {
      target: { value: '-3' },
    })
    screen.getByText(t('plot_domain_invalid'))
    expect(insertButton().disabled).to.be.true
    fireEvent.submit(insertButton().form!)
    expect(onInsert).not.to.have.been.called
  })

  it('submits with Enter in a field', function () {
    const { screen, onInsert } = renderModal()
    const expression = screen.getByLabelText(t('plot_expression'))
    fireEvent.change(expression, { target: { value: 'sqrt(x)' } })
    fireEvent.change(screen.getByLabelText(t('plot_domain_from')), {
      target: { value: '0' },
    })
    fireEvent.submit((expression as HTMLInputElement).form!)
    expect(onInsert).to.have.been.calledOnce
    expect(onInsert.firstCall.args[0]).to.include('domain=0:2')
  })

  it('plots two columns of a .csv file from the project', async function () {
    const { screen, onInsert, insertButton, readFile } = renderModal({
      files: ['data.csv', 'lab/run.csv'],
      contents: {
        'data.csv': 't,v\n0,1\n1,4\n',
        'lab/run.csv': 'time;volt;current\n0;1;2\n',
      },
    })
    fireEvent.click(screen.getByRole('radio', { name: t('plot_data_file') }))
    const file = (await screen.findByLabelText(
      t('plot_file')
    )) as HTMLSelectElement
    expect(file.value).to.equal('data.csv')
    await screen.findByLabelText(t('plot_x_column'))
    expect(readFile).to.have.been.calledWith('data.csv')
    expect(screen.getByTestId('insert-plot-code').textContent).to.include(
      '\\addplot table[x=t, y=v, col sep=comma]{data.csv};'
    )

    fireEvent.change(file, { target: { value: 'lab/run.csv' } })
    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map(option => option.textContent)
      ).to.include('current')
    )
    fireEvent.change(screen.getByLabelText(t('plot_y_column')), {
      target: { value: '2' },
    })
    fireEvent.click(insertButton())
    const code = onInsert.firstCall.args[0] as string
    expect(code).to.include(
      '\\addplot table[x=time, y=current, col sep=semicolon]{lab/run.csv};'
    )
    expect(code).to.include('ylabel={current},')
  })

  it('says when there are no data files', async function () {
    const { screen, insertButton } = renderModal({ files: [] })
    fireEvent.click(screen.getByRole('radio', { name: t('plot_data_file') }))
    await screen.findByText(t('plot_no_files'))
    expect(insertButton().disabled).to.be.true
  })

  it('says when a data file cannot be used', async function () {
    const { screen, insertButton } = renderModal({
      files: ['my data.csv', 'one.csv'],
      contents: { 'my data.csv': 'a,b\n1,2\n', 'one.csv': 'a\n1\n' },
    })
    fireEvent.click(screen.getByRole('radio', { name: t('plot_data_file') }))
    await screen.findByText(t('plot_file_name_unsafe'))
    await screen.findByLabelText(t('plot_x_column'))
    expect(insertButton().disabled).to.be.true

    fireEvent.change(screen.getByLabelText(t('plot_file')), {
      target: { value: 'one.csv' },
    })
    await screen.findByText(t('plot_file_columns'))
    expect(insertButton().disabled).to.be.true
  })

  it('shows column numbers for a file without a header row', async function () {
    const { screen, onInsert, insertButton } = renderModal({
      contents: { 'data.csv': '0,1\n1,2\n' },
    })
    fireEvent.click(screen.getByRole('radio', { name: t('plot_data_file') }))
    await screen.findByLabelText(t('plot_x_column'))
    screen.getAllByRole('option', {
      name: t('plot_column_number', { number: 2 }),
    })
    fireEvent.click(insertButton())
    expect(onInsert.firstCall.args[0]).to.include(
      'table[x index=0, y index=1, col sep=comma]{data.csv}'
    )
  })

  it('says when the file has no preamble', function () {
    const { screen } = renderModal({ hasPreamble: false })
    screen.getByText(t('plot_no_preamble'))
  })

  it('starts focused in the expression input', async function () {
    await withModalFocusTestEnv(() => {
      const { screen } = renderModal()
      const input = screen.getByLabelText(t('plot_expression'))
      expect(
        document.activeElement === input,
        `expected focus on expression input, got ${document.activeElement?.outerHTML}`
      ).to.be.true
    })
  })
})
