import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { withModalFocusTestEnv } from '../../../../test/frontend/helpers/modal-focus'
import TruthTableModal from '../../frontend/js/components/truth-table-modal'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

describe('TruthTableModal', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function renderModal({ hasPreamble = true, selection = '' } = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <TruthTableModal
        hasPreamble={hasPreamble}
        selection={selection}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const button = (name: string) =>
      screen.getByRole('button', { name: t(name) }) as HTMLButtonElement
    const press = (name: string) => fireEvent.click(button(name))
    const field = (number = 1) =>
      screen.getByLabelText(
        t('matrix_tools_expression', { number })
      ) as HTMLInputElement
    const type = (value: string, number = 1) =>
      fireEvent.change(field(number), { target: { value } })
    const choose = (name: string) =>
      fireEvent.click(screen.getByRole('radio', { name }))
    const rows = () =>
      [...screen.getByRole('table').querySelectorAll('tbody tr')].map(row =>
        [...row.children].map(cell => cell.textContent).join('')
      )
    return { screen, onInsert, button, press, field, type, choose, rows }
  }

  it('shows and inserts the table of an expression', function () {
    const { screen, onInsert, button, press, type, rows } = renderModal()
    expect(button('insert').disabled).to.be.true
    type('p implies q')
    expect(rows()).to.deep.equal(['TTT', 'TFF', 'FTT', 'FFT'])
    screen.getByText(t('matrix_tools_neither'))
    press('insert')
    const [code, packages] = onInsert.firstCall.args
    expect(code).to.include('$p$ & $q$ & $p \\to q$ \\\\')
    expect(packages).to.deep.equal(['booktabs'])
  })

  it('compares expressions side by side', function () {
    const { screen, press, type } = renderModal()
    press('matrix_tools_example')
    screen.getByText(t('matrix_tools_equivalent', { first: 1, second: 2 }))
    type('q -> p', 2)
    screen.getByText(
      t('matrix_tools_not_equivalent', {
        first: 1,
        second: 2,
        values: 'p = F, q = T',
      })
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: t('matrix_tools_remove_expression', { number: 1 }),
      })
    )
    expect(screen.queryByLabelText(t('matrix_tools_expression', { number: 2 })))
      .to.be.null
  })

  it('adds the forms, with 1 and 0 and the digital notation', function () {
    const { screen, onInsert, press, type, choose, rows } = renderModal()
    type("AB + AB'")
    choose('1, 0')
    choose(t('matrix_tools_notation_digital'))
    choose(t('matrix_tools_lines_all'))
    fireEvent.click(screen.getByLabelText(t('matrix_tools_parts')))
    expect(rows()).to.deep.equal(['000', '010', '101', '111'])
    fireEvent.click(screen.getByLabelText(t('matrix_tools_canonical')))
    fireEvent.click(screen.getByLabelText(t('matrix_tools_simplified')))
    press('insert')
    const [code, packages] = onInsert.firstCall.args
    expect(code).to.include('\\begin{tabular}{|c|c||c|}')
    expect(code).to.include('&= \\sum m(2, 3) \\\\\n  &= A\n')
    expect(packages).to.deep.equal(['amsmath'])
  })

  it('tells tautologies and contradictions', function () {
    const { screen, type } = renderModal()
    type('p or not p')
    screen.getByText(t('matrix_tools_tautology'))
    type('p and not p')
    screen.getByText(t('matrix_tools_contradiction'))
  })

  it('says what is wrong with an expression', function () {
    const { screen, button, type } = renderModal()
    type('p ^ q')
    screen.getByText(t('matrix_tools_logic_caret'))
    type('p and')
    screen.getByText(t('matrix_tools_logic_unfinished'))
    type('p nand q nand r')
    screen.getByText(t('matrix_tools_logic_needs_brackets', { text: 'nand' }))
    expect(button('insert').disabled).to.be.true
    type('a or b or c or d or e or f')
    screen.getByText(
      t('matrix_tools_too_many_variables', { count: 6, most: 5 })
    )
    expect(button('insert').disabled).to.be.true
  })

  it('types symbols at the cursor', function () {
    const { field, press, type } = renderModal()
    type('p')
    field().setSelectionRange(1, 1)
    press('matrix_tools_logic_or')
    expect(field().value).to.equal('p ∨ ')
    type('p ∨ q')
    field().setSelectionRange(0, 5)
    press('matrix_tools_logic_brackets')
    expect(field().value).to.equal('(p ∨ q)')
    field().setSelectionRange(0, 0)
    press('matrix_tools_logic_not')
    expect(field().value).to.equal('¬(p ∨ q)')
  })

  it('takes over a selected expression, but not other text', function () {
    expect(renderModal({ selection: '$p \\to q$' }).field().value).to.equal(
      '$p \\to q$'
    )
    cleanup()
    expect(renderModal({ selection: 'some words' }).field().value).to.equal('')
  })

  it('says which packages a file without a preamble needs', function () {
    const { screen, press } = renderModal({ hasPreamble: false })
    press('matrix_tools_example')
    fireEvent.click(screen.getByLabelText(t('matrix_tools_simplified')))
    screen.getByText(
      t('matrix_tools_no_preamble', { packages: 'booktabs, amsmath' })
    )
  })

  it('starts in the first field', async function () {
    await withModalFocusTestEnv(() => {
      const { field } = renderModal()
      expect(document.activeElement === field()).to.be.true
    })
  })
})
