import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { withModalFocusTestEnv } from '../../../../test/frontend/helpers/modal-focus'
import CommutativeDiagramModal from '../../frontend/js/components/commutative-diagram-modal'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

const cell = (row: number, column: number) =>
  t('commutative_diagram_cell', { row, column })

describe('CommutativeDiagramModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal({ hasPreamble = true, inMath = false } = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <CommutativeDiagramModal
        hasPreamble={hasPreamble}
        inMath={inMath}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const insertButton = () =>
      screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const addArrow = () =>
      fireEvent.click(
        screen.getByRole('button', { name: t('commutative_diagram_add_arrow') })
      )
    return { screen, onInsert, insertButton, type, addArrow }
  }

  it('inserts objects A and B with an arrow labelled f', function () {
    const { screen, onInsert, insertButton, type, addArrow } = renderModal()
    expect(insertButton().disabled).to.be.true
    type(cell(1, 1), 'A')
    type(cell(1, 2), 'B')
    // the arrow goes from the first cell to the second by default
    type(t('commutative_diagram_label'), 'f')
    addArrow()
    screen.getByText('A → B: f')
    expect(
      (
        screen.getByLabelText(
          t('commutative_diagram_label')
        ) as HTMLInputElement
      ).value
    ).to.equal('')
    expect(screen.getByTestId('commutative-diagram-code').textContent).to.equal(
      '\\[\n\\begin{tikzcd}[ampersand replacement=\\&]\n    A \\arrow[r, "f"] \\& B\n\\end{tikzcd}\n\\]'
    )
    fireEvent.click(insertButton())
    expect(onInsert).to.have.been.calledOnceWith(
      '\\[\n\\begin{tikzcd}[ampersand replacement=\\&]\n    A \\arrow[r, "f"] \\& B\n\\end{tikzcd}\n\\]'
    )
  })

  it('adds an arrow with Enter in the label, with a style and a side', function () {
    const { screen, onInsert, insertButton, type } = renderModal({
      inMath: true,
    })
    type(cell(1, 1), 'A')
    type(cell(2, 1), 'C')
    type(t('commutative_diagram_arrow_to'), '1,0')
    // a vertical arrow's label goes to its left or right
    screen.getByRole('option', { name: t('left') })
    type(t('commutative_diagram_label_position'), 'above')
    type(t('commutative_diagram_style'), 'hook')
    const label = screen.getByLabelText(t('commutative_diagram_label'))
    fireEvent.change(label, { target: { value: 'i' } })
    fireEvent.keyDown(label, { key: 'Enter' })
    fireEvent.click(insertButton())
    expect(onInsert.firstCall.args[0]).to.equal(
      '\\begin{tikzcd}[ampersand replacement=\\&]\n    A \\arrow[d, hook, "i"\'] \\\\\n    C\n\\end{tikzcd}'
    )
  })

  it('refuses an arrow from a cell to itself and invalid math', function () {
    const { screen, insertButton, type } = renderModal()
    type(t('commutative_diagram_arrow_to'), '0,0')
    screen.getByText(t('commutative_diagram_same_cell'))
    const add = screen.getByRole('button', {
      name: t('commutative_diagram_add_arrow'),
    }) as HTMLButtonElement
    expect(add.disabled).to.be.true

    type(cell(1, 1), '\\mathbb{Z')
    screen.getByText(t('commutative_diagram_invalid'))
    expect(insertButton().disabled).to.be.true
    type(cell(1, 1), '\\mathbb{Z}')
    expect(insertButton().disabled).to.be.false
  })

  it('grows and shrinks the grid and drops arrows to removed cells', function () {
    const { screen, onInsert, insertButton, type, addArrow } = renderModal()
    fireEvent.click(
      screen.getByRole('button', { name: t('commutative_diagram_add_column') })
    )
    type(cell(1, 1), 'A')
    type(cell(1, 3), 'C')
    type(t('commutative_diagram_arrow_to'), '0,2')
    addArrow()
    screen.getByText('A → C')
    fireEvent.click(
      screen.getByRole('button', {
        name: t('commutative_diagram_remove_column'),
      })
    )
    expect(screen.queryByLabelText(cell(1, 3))).to.be.null
    screen.getByText(t('commutative_diagram_no_arrows'))
    fireEvent.click(
      screen.getByRole('button', { name: t('commutative_diagram_remove_row') })
    )
    expect(
      (
        screen.getByRole('button', {
          name: t('commutative_diagram_remove_row'),
        }) as HTMLButtonElement
      ).disabled
    ).to.be.true
    fireEvent.click(insertButton())
    expect(onInsert.firstCall.args[0]).to.include('    A\n')
  })

  it('removes an arrow from the list', function () {
    const { screen, type, addArrow } = renderModal()
    type(cell(1, 1), 'A')
    type(cell(1, 2), 'B')
    addArrow()
    fireEvent.click(
      screen.getByRole('button', {
        name: t('commutative_diagram_remove_arrow', { from: 'A', to: 'B' }),
      })
    )
    screen.getByText(t('commutative_diagram_no_arrows'))
  })

  it('moves between rows with the up and down arrow keys', function () {
    const { screen } = renderModal()
    const top = screen.getByLabelText(cell(1, 2))
    top.focus()
    fireEvent.keyDown(top, { key: 'ArrowDown' })
    expect(document.activeElement).to.equal(screen.getByLabelText(cell(2, 2)))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).to.equal(top)
  })

  it('says when the file has no preamble', function () {
    const { screen } = renderModal({ hasPreamble: false })
    screen.getByText(t('commutative_diagram_no_preamble'))
  })

  it('starts focused in the first object cell', async function () {
    await withModalFocusTestEnv(() => {
      const { screen } = renderModal()
      const firstCell = screen.getByLabelText(cell(1, 1))
      expect(
        document.activeElement === firstCell,
        `expected focus on first cell, got ${document.activeElement?.outerHTML}`
      ).to.be.true
    })
  })
})
