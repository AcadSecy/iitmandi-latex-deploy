import { expect } from 'chai'
import {
  isInvalid,
  labelCode,
  labelTex,
  readLabel,
} from '../../frontend/js/label'

describe('labels of a force diagram', function () {
  const cases: [string, string][] = [
    ['mg', '$mg$'],
    ['\\vec N', '$\\vec N$'],
    ['F_g', '$F_g$'],
    ['m_1 = 2 kg', '$m_1 = 2\\,\\mathrm{kg}$'],
    ['5 N', '$5\\,\\mathrm{N}$'],
    ['9.8 m/s^2', '$9.8\\,\\mathrm{m/s^2}$'],
    ['12 N m', '$12\\,\\mathrm{N\\,m}$'],
    // twice the mass, not two metres
    ['2m', '$2m$'],
    ['\u03b8', '$\\theta$'],
    ['30\u00b0', '$30^\\circ$'],
    ['Load', 'Load'],
    ['Smooth wall', 'Smooth wall'],
    ['50% & more', '50\\% \\& more'],
    ['दीवार', 'दीवार'],
    ['block $m_1$', 'block $m_1$'],
  ]
  for (const [typed, code] of cases) {
    it(`writes ${typed}`, function () {
      expect(labelCode(typed)).to.equal(code)
      expect(isInvalid(typed)).to.equal(false)
      const again = readLabel(code)!
      expect(labelCode(again)).to.equal(code)
    })
  }

  it('reads amounts as they were typed', function () {
    for (const typed of ['5 N', '9.8 m/s^2', 'm_1 = 2 kg', '12 N m']) {
      expect(readLabel(labelCode(typed))).to.equal(typed)
    }
  })

  it('refuses broken braces and commands that break out', function () {
    for (const typed of ['F_{g', 'F}', '\\vec{N', '\\input{x}', 'a \\\\ b']) {
      expect(isInvalid(typed), typed).to.equal(true)
    }
    for (const typed of [
      '\\vec',
      '\\sqrt',
      'F = \\frac{a}',
      '\\frac',
      '\\hat = 2',
    ]) {
      expect(isInvalid(typed), typed).to.equal(true)
    }
    for (const typed of [
      '',
      '\\dots',
      '\\vec{F}',
      '\\frac{a}{b} + 1',
      '\\frac12 mg',
      '\\frac{\\vec a}{\\sqrt{b}}',
      '\\sqrt[3]{x}',
      '\\vec N_1',
    ]) {
      expect(isInvalid(typed), typed).to.equal(false)
    }
  })

  it('shows text as text', function () {
    expect(labelTex('Load')).to.equal('\\text{Load}')
    expect(labelTex('block $m_1$')).to.equal('\\text{block }m_1')
  })
})
