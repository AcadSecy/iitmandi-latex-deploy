import { ComponentProps } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import QuantityDialog, {
  forgetLook,
} from '../../frontend/js/components/quantity-dialog'
import UncertaintyDialog, {
  forgetDraft,
} from '../../frontend/js/components/uncertainty-dialog'
import type { PlaceStart } from '../../frontend/js/use-place-tool'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options) as string

const START: PlaceStart = {
  hasPreamble: true,
  selection: '',
  inMath: false,
  text: '',
}
const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } })

describe('units-tools dialogs', function () {
  beforeEach(function () {
    resetMeta()
    forgetLook()
    forgetDraft()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  describe('QuantityDialog', function () {
    function open(
      start: Partial<PlaceStart> = {},
      props: Partial<ComponentProps<typeof QuantityDialog>> = {}
    ) {
      const onInsert = sinon.stub()
      const screen = render(
        <QuantityDialog
          start={{ ...START, ...start }}
          commands="qty"
          onInsert={onInsert}
          onCancel={() => {}}
          {...props}
        />
      )
      const field = screen.getByLabelText(
        t('units_quantity')
      ) as HTMLInputElement
      const submit = () => {
        fireEvent.submit(document.getElementById('units-quantity-form')!)
        return onInsert.lastCall?.args[0]
      }
      const insert = () =>
        screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
      return { screen, field, submit, insert, onInsert }
    }

    it('inserts what is typed', function () {
      const { field, submit, insert } = open()
      expect(insert().disabled).to.equal(true)
      type(field, '5.2e3 kg m/s^2')
      expect(insert().disabled).to.equal(false)
      expect(submit()).to.deep.equal({
        text: '\\qty{5.2e3}{\\kilo\\gram\\metre\\per\\second\\squared}',
        packages: [{ name: 'siunitx' }],
        isInline: true,
      })
    })

    it('starts with the selected text and the commands of the project', function () {
      const { field, submit } = open(
        { selection: '9.8 m/s^2' },
        { commands: 'SI' }
      )
      expect(field.value).to.equal('9.8 m/s^2')
      expect(submit().text).to.equal('\\SI{9.8}{\\metre\\per\\second\\squared}')
    })

    it('says what it can not read, and what it guessed', function () {
      const { screen, field, insert, submit, onInsert } = open()
      type(field, '5 m^')
      screen.getByText(t('units_problem_sign', { text: '^' }))
      expect(insert().disabled).to.equal(true)
      submit()
      expect(onInsert.called).to.equal(false)
      type(field, '5 Kg')
      screen.getByText(t('units_note_case', { typed: 'Kg', read: 'kg' }))
      type(field, '25 C')
      screen.getByText(t('units_note_coulomb'))
    })

    it('changes the look', function () {
      const { screen, field, submit } = open()
      type(field, '4.70 +- 0.05 m/s')
      fireEvent.click(screen.getByLabelText('4.70(5)'))
      fireEvent.click(screen.getByLabelText(t('units_per_symbol')))
      expect(submit().text).to.equal(
        '\\qty[per-mode=symbol]{4.70(5)}{\\metre\\per\\second}'
      )
    })

    it('adds units with a click', function () {
      const { screen, field } = open()
      type(field, '5')
      fireEvent.click(screen.getByRole('button', { name: 'kΩ' }))
      expect(field.value).to.equal('5 kΩ')
    })

    it('finds constants and inserts them', function () {
      const { screen, field, submit } = open()
      const search = screen.getByLabelText(t('units_constants_search'))
      type(search, 'planck')
      fireEvent.keyDown(search, { key: 'Enter' })
      expect(field.value).to.equal('6.62607015e-34 J s')
      expect(submit().text).to.equal(
        '$h = \\qty{6.62607015e-34}{\\joule\\second}$'
      )
      fireEvent.click(screen.getByLabelText(t('units_digits_four')))
      fireEvent.click(screen.getByLabelText(t('units_with_symbol')))
      expect(submit().text).to.equal('\\qty{6.626e-34}{\\joule\\second}')
      type(search, 'qqqq')
      screen.getByText(t('units_constants_none'))
    })

    it('leaves the dollar signs out in a formula', function () {
      const { screen, submit } = open({ inMath: true })
      fireEvent.click(
        screen.getByRole('button', {
          name: new RegExp(t('units_const_light_speed')),
        })
      )
      expect(submit().text).to.equal(
        'c = \\qty{299792458}{\\metre\\per\\second}'
      )
    })

    it('tells which packages a chapter needs', function () {
      const { screen } = open({ hasPreamble: false })
      screen.getByText(t('units_no_preamble'))
    })
  })

  describe('UncertaintyDialog', function () {
    function open(start: Partial<PlaceStart> = {}) {
      const onInsert = sinon.stub()
      const screen = render(
        <UncertaintyDialog
          start={{ ...START, ...start }}
          commands="qty"
          onInsert={onInsert}
          onCancel={() => {}}
        />
      )
      const formula = screen.getByLabelText(
        t('units_formula')
      ) as HTMLInputElement
      const cell = (name: string, what: string) =>
        screen.getByLabelText(
          t('units_cell', { name, what: t(what) })
        ) as HTMLInputElement
      const submit = () => {
        fireEvent.submit(document.getElementById('units-uncertainty-form')!)
        return onInsert.lastCall?.args[0]
      }
      const insert = () =>
        screen.getByRole('button', { name: t('insert') }) as HTMLButtonElement
      return { screen, formula, cell, submit, insert }
    }

    it('works out the pendulum', function () {
      const { screen, formula, cell, submit, insert } = open()
      type(formula, 'g = 4*pi^2*L/T^2')
      screen.getByText(t('units_fill_values'))
      expect(insert().disabled).to.equal(true)
      type(cell('L', 'units_value'), '1.000 +- 0.001 m')
      fireEvent.blur(cell('L', 'units_value'))
      expect(cell('L', 'units_error').value).to.equal('0.001')
      expect(cell('L', 'units_unit').value).to.equal('m')
      type(cell('T', 'units_value'), '2.007')
      type(cell('T', 'units_error'), '0.010')
      type(cell('T', 'units_unit'), 's')
      const unit = screen.getByLabelText(
        t('units_result_unit')
      ) as HTMLInputElement
      expect(unit.value).to.equal('m s^-2')
      expect(screen.getByTestId('units-shares').textContent).to.contain(
        t('units_share', { name: 'T', percent: 99 })
      )
      expect(submit()).to.deep.equal({
        text: '$g = \\qty[separate-uncertainty]{9.80 +- 0.10}{\\metre\\per\\second\\squared}$',
        packages: [{ name: 'siunitx' }],
        isInline: true,
      })
      fireEvent.click(screen.getByLabelText(t('units_what_working')))
      const working = submit()
      expect(working.isInline).to.equal(false)
      expect(working.packages[0].name).to.equal('amsmath')
      expect(working.text).to.contain('\\begin{align*}')
      expect(working.text).to.contain(t('units_work_measured'))
      fireEvent.click(screen.getByLabelText('1'))
      fireEvent.click(
        screen.getByRole('radio', { name: t('units_what_result') })
      )
      expect(submit().text).to.contain('{9.8 +- 0.1}')
    })

    it('changes the number with the unit of the result', function () {
      const { screen, formula, cell, submit } = open()
      type(formula, 'R = U/I')
      type(cell('U', 'units_value'), '5.02 +- 0.05 V')
      type(cell('I', 'units_value'), '210 +- 5 mA')
      const unit = screen.getByLabelText(t('units_result_unit'))
      type(unit, 'ohm')
      expect(submit().text).to.contain('{23.9 +- 0.6}{\\ohm}')
      screen.getByText(t('units_result_changed', { from: 'V mA⁻¹', to: 'Ω' }))
      type(unit, 'kg')
      screen.getByText(t('units_result_differs', { from: 'V mA⁻¹', to: 'kg' }))
      type(formula, 'sin(x)')
      type(cell('x', 'units_value'), '45')
      screen.getByText(t('units_bare_degrees', { name: 'x' }))
    })

    it('keeps the values when it is opened again', function () {
      const first = open()
      fireEvent.click(
        first.screen.getByRole('button', {
          name: t('units_example_resistance'),
        })
      )
      cleanup()
      const { formula, cell, submit } = open({ inMath: true })
      expect(formula.value).to.equal('R = U/I')
      expect(cell('U', 'units_value').value).to.equal('5.02')
      expect(submit().text).to.equal(
        'R = \\qty[separate-uncertainty]{23.9 +- 0.6}{\\ohm}'
      )
    })

    it('takes repeated readings', function () {
      const { screen, formula, cell } = open()
      type(formula, 'd')
      const name = t('units_readings_of', { name: 'd' })
      fireEvent.click(screen.getByRole('button', { name }))
      type(
        screen.getByRole('textbox', { name }),
        '2.31\n2.35\n2.28\n2.33\n2.30'
      )
      fireEvent.click(
        screen.getByRole('button', { name: t('units_readings_use') })
      )
      expect(cell('d', 'units_value').value).to.equal('2.314')
      expect(cell('d', 'units_error').value).to.equal('0.012')
      expect(screen.queryByRole('textbox', { name })).to.equal(null)
    })

    it('explains what does not work', function () {
      const { screen, formula, cell } = open()
      const shows = (text: string) =>
        expect(screen.queryByText(text), text).to.not.equal(null)
      type(formula, 'sin x')
      shows(t('units_formula_function', { text: 'sin' }))
      type(formula, 'mgh')
      shows(t('units_long_name', { name: 'mgh', apart: 'm*g*h' }))
      type(formula, '1/x')
      type(cell('x', 'units_value'), '0')
      shows(t('units_undefined'))
      type(cell('x', 'units_value'), 'abc')
      shows(t('units_row_value'))
      type(cell('x', 'units_value'), '1')
      shows(t('units_no_errors'))
      type(cell('x', 'units_error'), '0.5')
      expect(
        screen.queryByText(text =>
          text.startsWith(t('units_curved').slice(0, 30))
        )
      ).to.not.equal(null)
      type(formula, 'x + y')
      type(cell('x', 'units_unit'), 'mm')
      type(cell('y', 'units_value'), '1')
      type(cell('y', 'units_unit'), 'cm')
      shows(t('units_clash', { a: 'mm', b: 'cm' }))
    })
  })
})
