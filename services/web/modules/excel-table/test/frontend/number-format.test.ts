import { expect } from 'chai'
import {
  dateText,
  formatNumber,
  formatText,
  generalNumber,
  knownFormat,
  rounded,
} from '../../frontend/js/number-format'

const shown = (value: number, format: string, options = {}) =>
  formatNumber(value, format, options).text

describe('number formats of Excel', function () {
  it('writes decimals and thousands', function () {
    for (const [value, format, text] of [
      [1234.5, '0', '1235'],
      [1234.5, '0.00', '1234.50'],
      [1234567.891, '#,##0.00', '1,234,567.89'],
      [0.5, '#,##0', '1'],
      [0, '#,##0', '0'],
      [0, '#', ''],
      [0.5, '#.##', '.5'],
      [7, '000', '007'],
      [1.5, '0.0##', '1.5'],
      [-1234.5, '#,##0.0', '-1,234.5'],
      [-0.001, '0.00', '0.00'],
      [1500000, '0.0,,"M"', '1.5M'],
      [12345, '#,##0,"k"', '12k'],
      [5, '0 "kg"', '5 kg'],
      [5, '\\x0', 'x5'],
      [9876543210, '00000-00000', '98765-43210'],
      [-5, '0.00;(0.00)', '(5.00)'],
      [0, '0.00;-0.00;"none"', 'none'],
      [-5, '#,##0_);[Red](#,##0)', '(5)'],
      [5, '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', '5.00'],
    ] as const) {
      expect(shown(value, format), `${value} as ${format}`).to.equal(text)
    }
  })

  it('rounds like Excel, a half up in decimal', function () {
    expect(rounded(1.005, 2)).to.equal('1.01')
    expect(rounded(2.5, 0)).to.equal('3')
    expect(rounded(0.045, 2)).to.equal('0.05')
    expect(rounded(99.995, 2)).to.equal('100.00')
    expect(rounded(0.0004, 2)).to.equal('0.00')
    expect(rounded(0.006, 2)).to.equal('0.01')
    expect(rounded(1e15, 1)).to.equal('1000000000000000.0')
  })

  it('writes percent, powers and fractions', function () {
    for (const [value, format, text] of [
      [0.4567, '0%', '46%'],
      [0.4567, '0.00%', '45.67%'],
      [-0.05, '0.0%', '-5.0%'],
      [0.000015, '0.00E+00', '1.50E-05'],
      [123456, '0.00E+00', '1.23E+05'],
      [999999, '0.00E+00', '1.00E+06'],
      [0, '0.00E+00', '0.00E+00'],
      [123456, '##0.0E+0', '123.5E+3'],
      [0.375, '# ?/?', '3/8'],
      [2.5, '# ?/?', '2 1/2'],
      [3, '# ?/?', '3'],
      [0.3333, '# ?/?', '1/3'],
      [0.75, '# ?/4', '3/4'],
    ] as const) {
      expect(shown(value, format), `${value} as ${format}`).to.equal(text)
    }
  })

  it('writes money, also in lakh and crore', function () {
    const lakh = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0'
    expect(shown(12345678, lakh)).to.equal('1,23,45,678')
    expect(shown(1234567, lakh)).to.equal('12,34,567')
    expect(shown(1234, lakh)).to.equal('1,234')
    expect(shown(1234.5, '[$₹-4009]\\ #,##0.00')).to.equal('₹ 1,234.50')
    expect(shown(-3, '"$"#,##0.00')).to.equal('-$3.00')
  })

  it('writes dates and times', function () {
    // 31 December 2026 is day 46387, as DATE(2026,12,31) says
    const day = 46387
    for (const [value, format, text] of [
      [day, 'dd/mm/yyyy', '31/12/2026'],
      [day, '[$-409]d\\-mmm\\-yy;@', '31-Dec-26'],
      [day, 'dddd, d mmmm yyyy', 'Thursday, 31 December 2026'],
      [day, 'mmmmm', 'D'],
      [day + 0.75, 'yyyy-mm-dd hh:mm', '2026-12-31 18:00'],
      [day + 0.75, 'h:mm AM/PM', '6:00 PM'],
      [0.5, 'h:mm AM/PM', '12:00 PM'],
      [0.0104166667, 'h:mm:ss', '0:15:00'],
      [1.25, '[h]:mm', '30:00'],
      [0.0007, 'mm:ss.0', '01:00.5'],
      [0.9999999, 'h:mm', '0:00'],
      [1, 'd/m/yyyy', '1/1/1900'],
      [60, 'd/m/yyyy', '29/2/1900'],
      [61, 'd/m/yyyy', '1/3/1900'],
    ] as const) {
      const result = formatNumber(value, format)
      expect(result.text, `${value} as ${format}`).to.equal(text)
      expect(result.kind).to.equal('date')
    }
    expect(shown(0, 'yyyy-mm-dd', { from1904: true })).to.equal('1904-01-01')
    expect(shown(-1, 'd/m/yyyy')).to.match(/^#+$/)
    expect(shown(day, knownFormat(14))).to.equal('31-12-2026')
    expect(dateText(day, 'month')).to.equal('12/31/2026')
    expect(dateText(day, 'year')).to.equal('2026-12-31')
  })

  it('writes a number without a format as a column of its width does', function () {
    expect(generalNumber(0.1 + 0.2)).to.equal('0.3')
    expect(generalNumber(1 / 3, 8.43)).to.equal('0.333333')
    expect(generalNumber(1 / 3)).to.equal('0.333333333')
    expect(generalNumber(-2.5)).to.equal('-2.5')
    expect(generalNumber(123456789012)).to.equal('1.23457E+11')
    expect(generalNumber(1234567890)).to.equal('1234567890')
    expect(generalNumber(0.00001234)).to.equal('0.00001234')
    expect(generalNumber(0.00001234, 8.43)).to.equal('1.23E-05')
    expect(generalNumber(0.0005)).to.equal('0.0005')
    // no digit of a very small number may be lost without a word
    expect(generalNumber(5.67e-8)).to.equal('5.67E-08')
    expect(generalNumber(-1.68e-8)).to.equal('-1.68E-08')
    expect(generalNumber(5.5e-9)).to.equal('5.5E-09')
    expect(generalNumber(2e-7)).to.equal('0.0000002')
    expect(generalNumber(6.626e-34)).to.equal('6.626E-34')
    expect(shown(12, 'General" cm"')).to.equal('12 cm')
  })

  it('leaves text alone unless its format adds to it', function () {
    expect(formatText('abc', 'General')).to.equal('abc')
    expect(formatText('abc', '0.00')).to.equal('abc')
    expect(formatText('12', '@" kg"')).to.equal('12 kg')
  })

  it('shows #NUM! for non-finite values in any format', function () {
    for (const value of [Infinity, -Infinity, NaN]) {
      for (const format of ['0.00', '0.00E+00', '0%', '#,##0', 'hh:mm:ss']) {
        expect(formatNumber(value, format)).to.deep.equal({
          text: '#NUM!',
          kind: 'text',
        })
      }
    }
  })
})
