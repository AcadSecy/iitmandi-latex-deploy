import { expect } from 'chai'
import {
  LineKind,
  LinePart,
  NodePart,
  SymbolStyle,
} from '../../frontend/js/circuit-model'
import {
  boundingBox,
  lineLayout,
  nodeTexts,
  textStart,
  TextSpot,
} from '../../frontend/js/circuit-layout'
import {
  isInvalidText,
  labelTex,
  textCode,
  typedText,
  valueTex,
} from '../../frontend/js/circuit-text'

const PT = 1 / 28.4528

function layout(
  kind: LineKind,
  [ax, ay, bx, by]: number[],
  more: Partial<LinePart> = {},
  style: SymbolStyle = 'american'
) {
  return lineLayout(
    {
      id: 1,
      kind,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      label: '',
      value: '',
      side: 'left',
      voltage: null,
      current: null,
      ...more,
    },
    style
  )
}
const V = { text: 'v', reversed: false }
const spot = (texts: TextSpot[], tex: string) =>
  texts.find(text => text.tex === tex)!

describe('circuit layout', function () {
  // measured in documents compiled with circuitikz 1.8.7, on a part from
  // (-1,0) to (1,0)
  const MEASURED: [LineKind, SymbolStyle, number][] = [
    ['resistor', 'american', -0.343],
    ['capacitor', 'american', -0.574],
    ['inductor', 'american', -0.189],
    ['battery', 'american', -0.564],
    ['voltage-source', 'american', -0.554],
    ['ac-source', 'american', -0.638],
    ['diode', 'american', -0.497],
    ['led', 'american', -0.497],
    ['switch', 'american', -0.266],
    ['controlled-voltage', 'american', -0.647],
    ['fuse', 'american', -0.266],
    ['resistor', 'european', -0.574],
    ['capacitor', 'european', -0.747],
    ['inductor', 'european', -0.574],
    ['voltage-source', 'european', -0.638],
    ['diode', 'european', -0.69],
    ['switch', 'european', -0.343],
    ['lamp', 'european', -0.805],
    ['variable-resistor', 'european', -0.92],
    ['controlled-voltage', 'european', -0.745],
  ]
  for (const [kind, style, y] of MEASURED) {
    it(`puts the voltage of a part where circuitikz does: ${kind}, ${style}`, function () {
      const { texts } = layout(kind, [-1, 0, 1, 0], { voltage: V }, style)
      const text = spot(texts, 'v')
      expect(text.x).to.be.closeTo(0, 0.001)
      expect(text.y).to.be.closeTo(y, 0.005)
      expect(text.anchor).to.equal('north')
    })
  }

  it('puts the label on the left of the way and the value opposite', function () {
    const sides = ([ax, ay, bx, by]: number[]) => {
      const { texts } = layout('resistor', [ax, ay, bx, by], {
        label: 'R',
        value: '5',
      })
      const { x, y } = spot(texts, 'R')
      const value = spot(texts, '5')
      expect(Math.sign(value.x)).to.equal(-Math.sign(x) + 0)
      return [Math.sign(Math.round(x * 10)), Math.sign(Math.round(y * 10))]
    }
    expect(sides([-1, 0, 1, 0])).to.deep.equal([0, 1])
    expect(sides([0, -1, 0, 1])).to.deep.equal([-1, 0])
    expect(sides([1, 0, -1, 0]).map(Math.abs)).to.deep.equal([0, 1])
    expect(sides([0, 1, 0, -1])).to.deep.equal([1, 0])
  })

  it('turns the label with a slanted part, and never upside down', function () {
    for (const end of [
      [2, 2],
      [-2, 2],
      [-2, -2],
      [2, -2],
    ]) {
      const { texts } = layout('resistor', [0, 0, ...end], { label: 'R' })
      expect(Math.abs(texts[0].rotate! % 360)).to.be.oneOf([45, 315])
    }
  })

  it('puts the label and the value together when there is a voltage', function () {
    const { texts } = layout('resistor', [0, 0, 2, 0], {
      label: 'R_1',
      value: '5 k\\Omega',
      voltage: V,
    })
    expect(texts.map(({ tex }) => tex)).to.deep.equal([
      'R_1 = 5\\,\\mathrm{k}\\Omega',
      'v',
    ])
  })

  it('places text by its anchor', function () {
    const size = { width: 1, height: 0.3, depth: 0.1 }
    const start = (anchor: TextSpot['anchor'], gap = 0) => {
      const { x, y } = textStart({ tex: '', x: 5, y: 5, anchor, gap }, size)
      return [Math.round(x * 100) / 100, Math.round(y * 100) / 100]
    }
    expect(start('base')).to.deep.equal([4.5, 5])
    expect(start('north')).to.deep.equal([4.5, 4.7])
    expect(start('south')).to.deep.equal([4.5, 5.1])
    expect(start('west', 0.1)).to.deep.equal([5.1, 4.9])
    expect(start('east', 0.1)).to.deep.equal([3.9, 4.9])
    expect(start('north west')).to.deep.equal([5, 4.7])
    expect(start(0)).to.deep.equal(start('east'))
    expect(start(270)).to.deep.equal(start('south'))
    // a short text gets the height of a line
    const [, y] = [
      0,
      textStart(
        { tex: '', x: 0, y: 0, anchor: 'north', gap: 0, strut: true },
        { width: 1, height: 0.01, depth: 0 }
      ).y,
    ]
    expect(y).to.be.closeTo(-8.4 * PT, 0.001)
  })

  it('names a transistor opposite to its base', function () {
    const part: NodePart = {
      id: 1,
      kind: 'npn',
      at: { x: 0, y: 0 },
      rotation: 90,
      flip: false,
      label: 'Q_1',
      place: 'above',
    }
    expect(nodeTexts(part)[0].anchor).to.equal('south')
    expect(nodeTexts({ ...part, kind: 'ground' })).to.deep.equal([])
  })

  it('measures the space of the parts', function () {
    expect(boundingBox([])).to.equal(null)
  })
})

describe('circuit text', function () {
  it('writes amounts with an upright unit', function () {
    for (const [typed, tex] of [
      ['10 k\\Omega', '10\\,\\mathrm{k}\\Omega'],
      ['10k\u03a9', '10\\,\\mathrm{k}\\Omega'],
      ['4.7 uF', '4.7\\,\\mu\\mathrm{F}'],
      ['2 ohm', '2\\,\\Omega'],
      ['5V', '5\\,\\mathrm{V}'],
      ['50 Hz', '50\\,\\mathrm{Hz}'],
      ['10', '10'],
      ['10k', '10\\,\\mathrm{k}'],
      ['R_1/2', 'R_1/2'],
      ['LM741', '\\text{LM741}'],
      ['5 V, 1 A', '\\text{5 V, 1 A}'],
      ['+5 V', '+5\\,\\mathrm{V}'],
      ['\u00b115 V', '\\pm15\\,\\mathrm{V}'],
    ]) {
      expect(valueTex(typed), typed).to.equal(tex)
      expect(valueTex(typedText(tex)), typed).to.equal(
        tex.startsWith('\\text') ? valueTex(tex) : tex
      )
    }
  })

  it('writes words upright and other labels as math', function () {
    expect(textCode(labelTex('Load'))).to.equal('Load')
    expect(textCode(labelTex('output port 2'))).to.equal('output port 2')
    expect(textCode(labelTex('To ADC'))).to.equal('To ADC')
    expect(textCode(labelTex('230 V AC'))).to.equal('230 V AC')
    expect(textCode(labelTex('5 V'))).to.equal('$5\\,\\mathrm{V}$')
    expect(textCode(labelTex('V_'))).to.equal('$V$')
    expect(textCode(labelTex('x, y'))).to.equal('$x, y$')
    expect(textCode(labelTex('RC'))).to.equal('$RC$')
    expect(textCode(labelTex('$R_1$'))).to.equal('$R_1$')
    expect(textCode(labelTex('50%'))).to.equal('$50\\%$')
    expect(textCode(`${labelTex('Load')} = 5`)).to.equal('$\\mathrm{Load} = 5$')
  })

  it('refuses open braces, commands for files and letters without a name', function () {
    for (const text of [
      '{',
      '}',
      '\\',
      'a\\\\b',
      '\\write18',
      '\u0905',
      'V_a_b',
    ]) {
      expect(isInvalidText(text), text).to.equal(true)
    }
    for (const text of [
      '',
      'V_',
      'x_i^2',
      'V_in_1',
      'R_{1}',
      '\\alpha',
      '\u03b1x',
      'a, b',
    ]) {
      expect(isInvalidText(text), text).to.equal(false)
    }
  })
})
