import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import type { PlaceStart } from '../../../units-tools/frontend/js/use-place-tool'
import ReactionDialog from '../../frontend/js/components/reaction-dialog'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

describe('ReactionDialog', function () {
  beforeEach(resetMeta)
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  function open(start: Partial<PlaceStart> = {}) {
    const onInsert = sinon.stub()
    const screen = render(
      <ReactionDialog
        start={{
          hasPreamble: true,
          selection: '',
          inMath: false,
          text: '',
          ...start,
        }}
        onInsert={onInsert}
        onCancel={() => {}}
      />
    )
    const field = screen.getByLabelText(
      t('chemistry_reaction')
    ) as HTMLInputElement
    const type = (value: string) =>
      fireEvent.change(field, { target: { value } })
    const press = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name }))
    const submit = () => {
      fireEvent.submit(document.getElementById('reaction-form')!)
      return onInsert.lastCall?.args[0]
    }
    return { screen, field, type, press, submit, onInsert }
  }

  it('balances and inserts with a number', function () {
    const { screen, field, type, press, submit } = open()
    type('Fe + O2 -> Fe2O3')
    screen.getByText(t('chemistry_not_balanced'))
    press(t('chemistry_balance'))
    expect(field.value).to.equal('4 Fe + 3 O2 -> 2 Fe2O3')
    screen.getByText(t('chemistry_balanced'))
    expect(screen.getByTestId('reaction-counts').textContent).to.contain(
      '6 | 6'
    )
    expect(submit()).to.deep.equal({
      text: '\\begin{equation}\n    \\ce{4Fe + 3O2 -> 2Fe2O3}\n    \\label{eq:reaction}\n\\end{equation}',
      packages: [{ name: 'mhchem', options: 'version=4' }],
      isInline: false,
    })
  })

  it('takes a label that is free', function () {
    const { type, submit } = open({ text: '\\label{eq:reaction}' })
    type('H2 + Cl2 -> 2HCl')
    expect(submit().text).to.contain('\\label{eq:reaction-2}')
  })

  it('says why a reaction can not be balanced', function () {
    const { screen, type, press } = open()
    type('H2 + O2 -> NaCl')
    press(t('chemistry_balance'))
    screen.getByText(
      t('chemistry_answer_one_side', { elements: 'H, O, Na, Cl' })
    )
    type('KMnO4 + H2O2 + H2SO4 -> K2SO4 + MnSO4 + H2O + O2')
    press(t('chemistry_balance'))
    screen.getByText(t('chemistry_answer_many', { ways: 2 }))
  })

  it('offers what was meant', function () {
    const { screen, field, type, press } = open()
    type('co + O2 -> CO2')
    screen.getByText(t('chemistry_problem_capital', { formula: 'co' }))
    press('CO')
    expect(field.value).to.equal('CO + O2 -> CO2')
    type('MnO4 + Fe2+ -> Mn2+ + Fe3+')
    press('MnO4^-')
    expect(field.value).to.equal('MnO4^- + Fe2+ -> Mn2+ + Fe3+')
  })

  it('writes conditions on the arrow', function () {
    const { screen, field, type, submit } = open()
    const above = screen.getByLabelText(
      t('chemistry_above')
    ) as HTMLInputElement
    expect(above.disabled).to.equal(true)
    type('CaCO3 -> CaO + CO2')
    fireEvent.change(above, { target: { value: 'dry heat' } })
    fireEvent.click(screen.getByLabelText(t('chemistry_arrow_both')))
    expect(field.value).to.equal('CaCO3 <=>[dry heat] CaO + CO2')
    fireEvent.click(screen.getByLabelText(t('units_place_inline')))
    expect(submit()).to.include({
      text: '\\ce{CaCO3 <=>[\\text{dry heat}] CaO + CO2}',
      isInline: true,
    })
  })

  it('adds the arrow that is missing', function () {
    const { screen, field, type } = open()
    type('H2 + Cl2')
    fireEvent.click(screen.getByLabelText(t('chemistry_arrow_forward')))
    expect(field.value).to.equal('H2 + Cl2 -> ')
  })

  it('puts a formula in the line, also inside math', function () {
    const { field, submit } = open({ selection: 'CuSO4.5H2O' })
    expect(field.value).to.equal('CuSO4.5H2O')
    expect(submit().text).to.equal('\\ce{CuSO4.5H2O}')
    cleanup()
    const inMath = open({ inMath: true })
    inMath.type('H2 -> 2H')
    expect(inMath.screen.queryByLabelText(t('units_place_numbered'))).to.equal(
      null
    )
    expect(inMath.submit().isInline).to.equal(true)
  })

  it('works out masses', function () {
    const { screen, type } = open()
    type('4 Fe + 3 O2 -> 2 Fe2O3')
    fireEvent.change(screen.getByLabelText(t('chemistry_amount_unit')), {
      target: { value: 'g' },
    })
    fireEvent.change(screen.getByLabelText(t('chemistry_amount')), {
      target: { value: '10' },
    })
    const table = screen.getByTestId('reaction-masses').textContent
    expect(table).to.contain('159.687')
    expect(table).to.contain('14.30')
    fireEvent.change(screen.getByLabelText(t('chemistry_amount')), {
      target: { value: 'x' },
    })
    expect(screen.getByTestId('reaction-masses').textContent).to.not.contain(
      '14.30'
    )
  })

  it('does not insert what it can not read', function () {
    const { submit, type, onInsert } = open()
    submit()
    type('H2 + Ca(OH')
    submit()
    expect(onInsert.called).to.equal(false)
  })
})
