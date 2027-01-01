import { expect } from 'chai'
import {
  flatDrawing,
  Drawing,
  pictureSize,
  svgFile,
} from '../../frontend/js/flat-drawing'
import { startMathJax } from '../../../latex-practice/test/frontend/helpers/mathjax'

const svgOf = (inside: string, viewBox = '0 0 1000 1000') =>
  new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBox}">${inside}</svg>`,
    'image/svg+xml'
  ).documentElement

const LOOK = { size: 64, colour: '#123456', background: null }

describe('flat drawing of a formula', function () {
  const paths = (drawing: Drawing | null) =>
    drawing!.shapes.map(({ attributes }) => attributes.d)

  it('puts letters where the transforms say', function () {
    const drawing = flatDrawing(
      svgOf(
        '<defs><path id="a" d="M0 0L100 0V50H0Z"/></defs>' +
          '<g transform="scale(1,-1)"><g transform="translate(10,20) scale(0.5)">' +
          '<use xlink:href="#a" transform="translate(100,0)"/></g></g>'
      )
    )
    // x = (0 + 100) / 2 + 10, y = -(0 / 2 + 20)
    expect(paths(drawing)).to.deep.equal(['M60 -20L110 -20L110 -45L60 -45Z'])
    // and the box grows with them
    expect(drawing!.box).to.deep.equal({
      left: 0,
      top: -45,
      right: 1000,
      bottom: 1000,
    })
  })

  it('reads numbers without spaces and keeps curves', function () {
    const drawing = flatDrawing(
      svgOf('<path d="M10-5Q1.5.5 20 30T40 50 60 70C1 2 3 4 5 6S7 8 9 10z"/>')
    )
    expect(paths(drawing)).to.deep.equal([
      'M10 -5Q1.5 0.5 20 30T40 50T60 70C1 2 3 4 5 6S7 8 9 10Z',
    ])
  })

  it('converts relative path commands used by MathJax arrows', function () {
    const drawing = flatDrawing(
      svgOf('<path d="M10 20l5-10h10v-5q2 2 4 0c1 1 2 1 3 0z"/>')
    )
    expect(paths(drawing)).to.deep.equal([
      'M10 20L15 10L25 10L25 5Q27 7 29 5C30 6 31 6 32 5Z',
    ])
  })

  it('cuts the long part of a bracket to its length', function () {
    const drawing = flatDrawing(
      svgOf(
        '<svg x="0" y="100" width="100" height="200" viewBox="0 50 100 200">' +
          '<path d="M10 0L20 0L20 400L10 400Z"/></svg>'
      )
    )
    expect(paths(drawing)).to.deep.equal(['M10 300L10 100L20 100L20 300Z'])
  })

  it('cuts curves as well', function () {
    const drawing = flatDrawing(
      svgOf(
        '<svg x="0" y="0" width="50" height="100" viewBox="0 0 50 100">' +
          '<path d="M0 0Q100 50 0 100Z"/></svg>'
      )
    )
    const [d] = paths(drawing)
    expect(d).to.not.match(/[QT]/)
    const all = d
      .match(/-?[\d.]+ -?[\d.]+/g)!
      .map(p => p.split(' ').map(Number))
    expect(Math.max(...all.map(([x]) => x))).to.equal(50)
    expect(Math.max(...all.map(([, y]) => y))).to.equal(100)
  })

  it('keeps colours of its own, and uses the chosen one for the rest', function () {
    const drawing = flatDrawing(
      svgOf(
        '<g fill="currentColor"><path d="M0 0L1 1L2 0Z"/>' +
          '<g fill="red"><path d="M5 5L6 6L7 5Z"/></g></g>'
      )
    )!
    expect(drawing.shapes.map(({ fill }) => fill)).to.deep.equal([null, 'red'])
    const file = svgFile(drawing, LOOK)
    expect(file).to.contain('fill="#123456"')
    expect(file).to.contain('fill="red"')
  })

  it('has no size for a drawing as wide as the page', function () {
    const svg = svgOf('<path d="M0 0L1 1Z"/>')
    svg.removeAttribute('viewBox')
    expect(flatDrawing(svg)).to.equal(null)
    // nothing to see, as for \quad
    expect(flatDrawing(svgOf('<g/>'))).to.equal(null)
  })

  it('writes a file of its own with a title that is safe', function () {
    const drawing = flatDrawing(
      svgOf('<path d="M0 0L500 0L500 1000Z"/>', '0 0 500 1000')
    )!
    const file = svgFile(
      drawing,
      { size: 100, colour: '#000000', background: '#ffffff' },
      'a<b & "c"\u0007'
    )
    expect(file).to.contain('<title>a&lt;b &amp; &quot;c&quot;</title>')
    const svg = new DOMParser().parseFromString(file, 'image/svg+xml')
    expect(svg.querySelector('parsererror')).to.equal(null)
    // (500 + 2 * 400) and (1000 + 2 * 400) units at 100 pixels for 1000
    expect(svg.documentElement.getAttribute('width')).to.equal('130')
    expect(svg.documentElement.getAttribute('height')).to.equal('180')
    expect(
      pictureSize(drawing, { size: 200, colour: '', background: '' }).width
    ).to.equal(101 + 47)
  })

  describe('with MathJax', function () {
    let running: ReturnType<typeof startMathJax>
    before(function () {
      this.timeout(30000)
      running = startMathJax()
    })
    after(() => running.stop())

    const FORMULAS = [
      'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
      '\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt\\pi}{2}',
      '\\left(\\begin{array}{c|c:c}1&2&3\\\\\\hline 4&5&6\\\\7&8&9\\\\1&1&1\\\\2&2&2\\end{array}\\right)',
      '\\begin{align}a&=b\\\\c&=\\underbrace{d+e+f+g+h}_{n}\\end{align}',
      'A \\xrightarrow{\\text{a long name}} B \\quad \\widehat{ABC} \\overline{xyz}',
      '\\boxed{E = mc^2} \\cancel{x} \\color{red}{y}',
      '\\ce{2H2 + O2 -> 2H2O}',
    ]
    for (const formula of FORMULAS) {
      it(`leaves nothing that points elsewhere in ${formula}`, async function () {
        this.timeout(30000)
        const math = await running.MathJax.tex2svgPromise(formula, {
          display: true,
          em: 16,
          ex: 8,
          containerWidth: 1e6,
        })
        const source = math.querySelector('svg')!
        const drawing = flatDrawing(source)!
        const file = svgFile(drawing, LOOK, formula)
        const svg = new DOMParser().parseFromString(file, 'image/svg+xml')
        expect(svg.querySelector('parsererror')).to.equal(null)
        const names = new Set(
          [...svg.querySelectorAll('*')].map(({ localName }) => localName)
        )
        for (const name of ['use', 'defs', 'style', 'g', 'image', 'text']) {
          expect([...names]).to.not.include(name)
        }
        expect(file).to.not.match(/currentColor|href|NaN|class=|undefined/)
        // every letter is there
        const drawn = [...source.querySelectorAll('use')].filter(use =>
          source
            .querySelector(
              `[id="${use.getAttribute('xlink:href')!.slice(1)}"]`
            )!
            .getAttribute('d')
        )
        const letters = drawing.shapes.filter(({ tag }) => tag === 'path')
        expect(letters.length).to.equal(drawn.length)
      })
    }

    it('says which letters have no shape', async function () {
      const math = await running.MathJax.tex2svgPromise('\\text{日本}x')
      expect(flatDrawing(math.querySelector('svg')!)!.letters).to.equal('日本')
    })

    it('draws cancelto arrows with relative path commands', async function () {
      this.timeout(30000)
      const math = await running.MathJax.tex2svgPromise('\\cancelto{0}{x}', {
        display: true,
        em: 16,
        ex: 8,
        containerWidth: 1e6,
      })
      const drawing = flatDrawing(math.querySelector('svg')!)!
      expect(drawing.shapes.filter(({ tag }) => tag === 'path')).to.have.length(
        3
      )
      const file = svgFile(drawing, LOOK, '\\cancelto{0}{x}')
      expect(file).to.not.match(/currentColor|href|NaN|class=|undefined/)
      expect(
        new DOMParser()
          .parseFromString(file, 'image/svg+xml')
          .querySelector('parsererror')
      ).to.equal(null)
    })
  })
})
