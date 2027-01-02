import { expect } from 'chai'
import {
  codeNumber,
  labNumber,
  latexNumber,
  plainNumber,
  rSquaredText,
  textNumber,
} from '../../frontend/js/lab-numbers'

const text = (...args: Parameters<typeof labNumber>) =>
  textNumber(labNumber(...args))

describe('line fit: results the lab way', function () {
  it('rounds the error to one digit, or two after a 1', function () {
    expect(text(2.0513, 0.0341)).to.equal('2.05 ± 0.03')
    expect(text(2.0513, 0.0141)).to.equal('2.051 ± 0.014')
    expect(text(2.0513, 0.0194)).to.equal('2.051 ± 0.019')
    expect(text(2.0513, 0.0196)).to.equal('2.05 ± 0.02')
    // 0.097 is 0.10, and not 0.1
    expect(text(2.0513, 0.0972)).to.equal('2.05 ± 0.10')
    expect(text(2.0513, 0.0941)).to.equal('2.05 ± 0.09')
  })

  it('takes one or two digits when asked', function () {
    expect(text(2.0513, 0.0341, 2)).to.equal('2.051 ± 0.034')
    expect(text(2.0513, 0.0141, 1)).to.equal('2.05 ± 0.01')
    expect(text(2.0513, 0.0996, 2)).to.equal('2.05 ± 0.10')
    expect(text(2.0513, 0.0996, 1)).to.equal('2.1 ± 0.1')
    expect(text(2, 0.5, 2)).to.equal('2.00 ± 0.50')
    expect(labNumber(0.000123, 9.95e-6, 2)).to.deep.equal({
      value: '1.23',
      error: '0.10',
      exponent: -4,
    })
  })

  it('writes zeros that count', function () {
    expect(text(2, 0.03)).to.equal('2.00 ± 0.03')
    expect(text(12.9996, 0.02)).to.equal('13.00 ± 0.02')
    expect(text(0.00512, 0.0003)).to.equal('0.0051 ± 0.0003')
  })

  it('rounds decimal ties away from zero at the last place', function () {
    expect(text(9.995, 0.12, 2)).to.equal('10.00 ± 0.12')
    expect(text(-1.235, 0.05)).to.equal('−1.24 ± 0.05')
    expect(text(2.0513, 0.995, 2)).to.equal('2.1 ± 1.0')
  })

  it('pads the written decimal without exposing binary rounding noise', function () {
    expect(labNumber(71.6, 6.7e-16, 2)).to.deep.equal({
      value: '71.60000000000000000',
      error: '0.00000000000000067',
      exponent: 0,
    })
  })

  it('never claims digits that the error does not allow', function () {
    expect(text(1234.5, 34)).to.equal('(1.23 ± 0.03) × 10³')
    expect(text(1234.5, 3.4)).to.equal('1235 ± 3')
    expect(text(1.602e-19, 3e-22)).to.equal('(1.602 ± 0.003) × 10⁻¹⁹')
    expect(text(6.0221e23, 4e21)).to.equal('(6.02 ± 0.04) × 10²³')
    expect(text(9.996e5, 2e3)).to.equal('(1.000 ± 0.002) × 10⁶')
  })

  it('works when the error is larger than the value', function () {
    expect(text(0.02, 0.3)).to.equal('0.0 ± 0.3')
    expect(text(-0.02, 0.3)).to.equal('0.0 ± 0.3')
    expect(text(-0.4, 0.3)).to.equal('−0.4 ± 0.3')
    expect(text(120, 3000)).to.equal('(0 ± 3) × 10³')
    expect(text(1e-9, 4e-7)).to.equal('(0 ± 4) × 10⁻⁷')
    const hugeGap = labNumber(1e200, 1e-120)
    expect(hugeGap.exponent).to.equal(200)
    expect(hugeGap.value).to.not.equal('NaN')
    expect(hugeGap.error).to.not.equal('NaN')
  })

  it('writes values without an error', function () {
    expect(text(2.5, null)).to.equal('2.5')
    expect(text(1 / 3, null)).to.equal('0.3333')
    expect(text(1 / 3, 0)).to.equal('0.333333')
    expect(text(0, 0)).to.equal('0')
    expect(textNumber(plainNumber(1.2345e-7))).to.equal('1.235 × 10⁻⁷')
    expect(textNumber(plainNumber(99999.6))).to.equal('1 × 10⁵')
  })

  it('puts brackets before a power or a unit', function () {
    const mass = labNumber(1.602e-19, 3e-22)
    expect(latexNumber(mass)).to.equal('(1.602 \\pm 0.003) \\times 10^{-19}')
    expect(latexNumber(labNumber(2, 0.3), '\\mathrm{N}')).to.equal(
      '(2.0 \\pm 0.3)\\,\\mathrm{N}'
    )
    expect(latexNumber(labNumber(2, 0.3))).to.equal('2.0 \\pm 0.3')
    expect(latexNumber(plainNumber(2), '\\mathrm{N}')).to.equal(
      '2\\,\\mathrm{N}'
    )
    expect(textNumber(labNumber(2, 0.3), 'N/m')).to.equal('(2.0 ± 0.3) N/m')
  })

  it('tells R squared from 1', function () {
    expect(rSquaredText(0.98910360737)).to.equal('0.989')
    expect(rSquaredText(0.9993400189)).to.equal('0.99934')
    expect(rSquaredText(0.12)).to.equal('0.120')
    expect(rSquaredText(1)).to.equal('1')
    expect(rSquaredText(0.99999996)).to.equal('0.999999960')
  })

  it('takes the power of ten of 1e-11, which is stored a little smaller', function () {
    expect(labNumber(1.76e-10, 1.05e-11, 1)).to.deep.equal({
      value: '1.8',
      error: '0.1',
      exponent: -10,
    })
    expect(plainNumber(1e-11)).to.deep.equal({
      value: '1',
      error: null,
      exponent: -11,
    })
    expect(codeNumber(1e-11)).to.equal('1e-11')
  })

  it('writes numbers for the plot without noise', function () {
    expect(codeNumber(0.1 + 0.2)).to.equal('0.3')
    expect(codeNumber(1.099009900990099e234)).to.equal('1.09901e234')
    expect(codeNumber(5.1e14)).to.equal('5.1e14')
    expect(codeNumber(-1.6e-19)).to.equal('-1.6e-19')
    expect(codeNumber(123456)).to.equal('123456')
  })
})
