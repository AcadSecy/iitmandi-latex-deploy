import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { withModalFocusTestEnv } from '../../../../test/frontend/helpers/modal-focus'
import MatrixModal from '../../frontend/js/components/matrix-modal'
import { findSource } from '../../frontend/js/matrix-input'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)
const cellName = (row: number, column: number, name = 'A') =>
  t('matrix_tools_cell', { name, row, column })

describe('MatrixModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal({
    hasPreamble = true,
    source = null,
    inMath = false,
  }: {
    hasPreamble?: boolean
    source?: string | null
    inMath?: boolean
  } = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <MatrixModal
        hasPreamble={hasPreamble}
        source={source}
        inMath={inMath}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const button = (name: string) =>
      screen.getByRole('button', { name: t(name) }) as HTMLButtonElement
    const press = (name: string) => fireEvent.click(button(name))
    const cell = (row: number, column: number, name?: string) =>
      screen.getByLabelText(cellName(row, column, name)) as HTMLInputElement
    const type = (input: HTMLElement, value: string) =>
      fireEvent.change(input, { target: { value } })
    const choose = (label: string) =>
      fireEvent.click(screen.getByRole('radio', { name: t(label) }))
    const paste = (input: HTMLElement, text: string) =>
      fireEvent.paste(input, { clipboardData: { getData: () => text } })
    return { screen, onInsert, button, press, cell, type, choose, paste }
  }

  it('inserts a typed matrix', function () {
    const { onInsert, button, press, cell, type } = renderModal()
    expect(button('insert').disabled).to.be.true
    fireEvent.click(button('matrix_tools_clear'))
    press('matrix_tools_identity')
    type(cell(1, 3), '1/2')
    type(cell(2, 1), 'lambda')
    fireEvent.click(button('insert'))
    expect(onInsert).to.have.been.calledOnceWith({
      code: '\\[\n  \\begin{pmatrix}\n    1 & 0 & \\frac{1}{2} \\\\[3pt]\n    \\lambda & 1 & 0 \\\\\n    0 & 0 & 1\n  \\end{pmatrix}\n\\]',
      replaces: undefined,
      inMath: false,
    })
  })

  it('takes a table from a spreadsheet, with its size', function () {
    const { screen, onInsert, press, cell, paste, choose } = renderModal()
    paste(cell(1, 1), '1\t2\n3\t4\n')
    expect(screen.queryByLabelText(cellName(1, 3))).to.be.null
    expect(cell(2, 2).value).to.equal('4')
    choose('matrix_tools_brackets_square')
    press('insert')
    expect(onInsert.firstCall.args[0].code).to.equal(
      '\\[\n  \\begin{bmatrix}\n    1 & 2 \\\\\n    3 & 4\n  \\end{bmatrix}\n\\]'
    )
  })

  it('pastes at another cell, grows the grid, and says when it is cut', function () {
    const { screen, cell, paste } = renderModal()
    paste(cell(3, 3), '7\t8\n9\t10')
    expect(cell(3, 3).value).to.equal('7')
    expect(cell(4, 4).value).to.equal('10')
    expect(screen.queryByRole('alert')).to.be.null
    paste(cell(1, 1), new Array(12).fill('1').join('\t'))
    screen.getByText(t('matrix_tools_cut', { size: 8 }))
    expect(cell(1, 8).value).to.equal('1')
  })

  it('leaves the paste of one entry to the field', function () {
    const { cell, paste } = renderModal()
    // fireEvent returns false when the default was prevented
    expect(paste(cell(1, 1), 'x + 1')).to.be.true
    expect(paste(cell(1, 1), '1 2')).to.be.false
  })

  it('takes the brackets of a pasted LaTeX matrix', function () {
    const { onInsert, press, cell, paste } = renderModal()
    paste(
      cell(1, 1),
      '\\left[\\begin{array}{c|c} 1 & 2 \\\\ 3 & 4 \\end{array}\\right]'
    )
    press('insert')
    expect(onInsert.firstCall.args[0].code).to.include(
      '\\left[\\begin{array}{c|c}'
    )
  })

  it('works out the determinant with and without steps', function () {
    const { screen, onInsert, press, cell, paste, choose } = renderModal()
    paste(cell(1, 1), '1 2\n3 4')
    choose('matrix_tools_op_determinant')
    screen.getByText(t('matrix_tools_about_determinant'))
    press('insert')
    expect(onInsert.lastCall.args[0].code).to.include('1 \\cdot 4 - 2 \\cdot 3')
    choose('matrix_tools_only_result')
    press('insert')
    expect(onInsert.lastCall.args[0].code).not.to.include('\\cdot')
    expect(onInsert.lastCall.args[0].code).to.include('= -2')
    expect(onInsert.lastCall.args[0].inMath).to.be.false
  })

  it('shows the LaTeX instead of the preview', function () {
    const { screen, press, choose } = renderModal()
    press('matrix_tools_example')
    choose('matrix_tools_op_rank')
    choose('matrix_tools_code')
    expect(screen.getByTestId('matrix-tools-code').textContent).to.include(
      '\\operatorname{rank} A &= 3'
    )
  })

  it('solves a system with the right side in the last column', function () {
    const { screen, onInsert, press, choose, type } = renderModal()
    press('matrix_tools_example')
    choose('matrix_tools_op_solve')
    screen.getByText(t('matrix_tools_found_one_solution'))
    press('insert')
    expect(onInsert.lastCall.args[0].code).to.include(
      '\\begin{pmatrix} 1 \\\\ 1 \\\\ 2 \\end{pmatrix}'
    )
    type(screen.getByLabelText(t('matrix_tools_side_cell', { row: 2 })), 'x')
    screen.getByText(
      t('matrix_tools_not_number', {
        place: t('matrix_tools_side_cell', { row: 2 }),
        text: 'x',
      })
    )
  })

  it('keeps the size of B fitting to A', function () {
    const { screen, onInsert, press, choose, cell, paste } = renderModal()
    paste(cell(1, 1), '1 2 3')
    choose('matrix_tools_op_product')
    paste(cell(1, 1, 'B'), '1\n2\n3')
    expect(screen.queryByLabelText(cellName(1, 2, 'B'))).to.be.null
    press('insert')
    expect(onInsert.lastCall.args[0].code).to.include(
      '1 \\cdot 1 + 2 \\cdot 2 + 3 \\cdot 3'
    )
    choose('matrix_tools_op_sum')
    cell(1, 3, 'B')
    expect(screen.queryByLabelText(cellName(2, 1, 'B'))).to.be.null
  })

  it('says why something can not be worked out, and marks the cell', function () {
    const { screen, button, press, choose, cell, type } = renderModal()
    press('matrix_tools_example')
    type(cell(2, 2), 'x')
    expect(button('insert').disabled).to.be.false
    choose('matrix_tools_op_inverse')
    screen.getByText(
      t('matrix_tools_not_number', { place: cellName(2, 2), text: 'x' })
    )
    expect(cell(2, 2).getAttribute('aria-invalid')).to.equal('true')
    expect(button('insert').disabled).to.be.true
    fireEvent.click(
      screen.getByRole('button', {
        name: t('matrix_tools_fewer_rows', { name: 'A' }),
      })
    )
    type(cell(2, 2), '1')
    screen.getByText(t('matrix_tools_not_square', { rows: 2, columns: 3 }))
    // the row was only hidden
    fireEvent.click(
      screen.getByRole('button', {
        name: t('matrix_tools_more_rows', { name: 'A' }),
      })
    )
    expect(cell(3, 2).value).to.equal('7')
    type(cell(1, 1), '{')
    screen.getByText(
      t('matrix_tools_bad_entry', { place: cellName(1, 1), text: '{' })
    )
  })

  it('moves between cells with the arrow keys and Enter', function () {
    const { cell, press } = renderModal()
    press('matrix_tools_example')
    const down = (key: string, options = {}) =>
      fireEvent.keyDown(document.activeElement!, { key, ...options })
    cell(1, 1).focus()
    down('ArrowDown')
    expect(document.activeElement).to.equal(cell(2, 1))
    down('ArrowRight')
    expect(document.activeElement).to.equal(cell(2, 2))
    down('Enter')
    expect(document.activeElement).to.equal(cell(3, 2))
    down('Enter')
    expect(document.activeElement).to.equal(cell(1, 3))
    down('Enter', { shiftKey: true })
    expect(document.activeElement).to.equal(cell(3, 2))
    // in the middle of the text the arrow stays in the field
    type(cell(3, 2), '123')
    cell(3, 2).setSelectionRange(1, 1)
    down('ArrowLeft')
    expect(document.activeElement).to.equal(cell(3, 2))
  })
  const type = (input: HTMLElement, value: string) =>
    fireEvent.change(input, { target: { value } })

  it('changes the selected matrix in place', function () {
    const source = 'A = \\begin{bmatrix} 1 & 2 \\end{bmatrix}.'
    const { screen, onInsert, press, cell } = renderModal({
      source,
      inMath: true,
    })
    screen.getByText(t('matrix_tools_loaded_replace'))
    expect(cell(1, 2).value).to.equal('2')
    type(cell(1, 2), '5')
    press('matrix_tools_replace')
    const { code, replaces, inMath } = onInsert.firstCall.args[0]
    expect(code).to.equal('\\begin{bmatrix}\n  1 & 5\n\\end{bmatrix}')
    expect(source.slice(replaces.from, replaces.to)).to.equal(
      '\\begin{bmatrix} 1 & 2 \\end{bmatrix}'
    )
    expect(inMath).to.be.true
  })

  it('puts a calculation with the selected matrix after its formula', function () {
    const { onInsert, press, choose } = renderModal({
      source: '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
      inMath: true,
    })
    choose('matrix_tools_op_inverse')
    press('insert')
    const { code, replaces, inMath } = onInsert.firstCall.args[0]
    expect(code).to.match(/^\\begin\{align\*\}/)
    expect(replaces).to.be.undefined
    expect(inMath).to.be.false
  })

  it('leaves out the brackets of display math inside math', function () {
    const { onInsert, press } = renderModal({ inMath: true })
    press('matrix_tools_identity')
    press('insert')
    expect(onInsert.firstCall.args[0].code).to.match(/^\\begin\{pmatrix\}/)
    expect(onInsert.firstCall.args[0].inMath).to.be.true
  })

  it('says when the file has no preamble', function () {
    const { screen } = renderModal({ hasPreamble: false })
    screen.getByText(t('matrix_tools_no_preamble', { packages: 'amsmath' }))
  })

  it('starts in the first cell', async function () {
    await withModalFocusTestEnv(() => {
      const { cell } = renderModal()
      expect(document.activeElement === cell(1, 1)).to.be.true
    })
  })
})

describe('matrix tools: the matrix at the cursor', function () {
  const doc =
    'Text $A = \\begin{pmatrix} 1 & 2 \\end{pmatrix}$ and \\[ \\begin{bmatrix} 3 \\end{bmatrix} \\] end'

  it('is found around the cursor or in the selection', function () {
    const at = doc.indexOf('& 2')
    const found = findSource(doc, at, at)!
    expect(found.text).to.equal('\\begin{pmatrix} 1 & 2 \\end{pmatrix}')
    expect(doc.slice(found.from, found.from + found.text.length)).to.equal(
      found.text
    )
    const from = doc.indexOf('\\[')
    expect(findSource(doc, from, doc.length)!.text).to.equal(doc.slice(from))
    expect(findSource(doc, 0, 0)).to.be.null
    expect(findSource(doc, 0, 3)).to.be.null
  })
})
