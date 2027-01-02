import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { circuitCode, readPicture } from '../../frontend/js/circuit-code'
import { Circuit, LinePart } from '../../frontend/js/circuit-model'
import { circuitInsertion } from '../../frontend/js/insertion'

const resistor = (change: Partial<LinePart>): Circuit => ({
  parts: [
    {
      id: 1,
      kind: 'resistor',
      a: { x: 0, y: 0 },
      b: { x: 3, y: 0 },
      label: '',
      value: '',
      side: 'left',
      voltage: null,
      current: null,
      ...change,
    },
  ],
  style: 'american',
  dots: true,
})

describe('circuit insertion', function () {
  it('loads circuitikz and the package of the math, on one line too', function () {
    const code = circuitCode(resistor({ label: 'x \\in \\mathbb{R}' }), {
      type: 'center',
    })
    for (const gap of ['\n', '']) {
      const doc = `\\documentclass{article}${gap}\\begin{document}\nHi\n\\end{document}\n`
      const at = doc.indexOf('Hi') + 2
      const { changes, cursor } = circuitInsertion(doc, at, code, null)
      const text = EditorState.create({ doc })
        .update({ changes })
        .state.doc.toString()
      expect(text.match(/\\begin\{document\}/g)).to.have.length(1)
      expect(text.match(/\\usepackage\{circuitikz\}/g)).to.have.length(1)
      expect(text.match(/\\usepackage\{amssymb\}/g)).to.have.length(1)
      expect(text).to.include(`Hi\n${code}\n\\end{document}`)
      expect(text.slice(0, cursor).endsWith('\\end{center}')).to.equal(true)
    }

    const single = '\\documentclass{article}\\begin{document}Hi\\end{document}'
    const { changes, cursor } = circuitInsertion(
      single,
      single.indexOf('Hi') + 2,
      code,
      null
    )
    const text = EditorState.create({ doc: single })
      .update({ changes })
      .state.doc.toString()
    expect(text).to.include('\\usepackage{circuitikz}\n')
    expect(text).to.include('\\usepackage{amssymb}\n')
    expect(text.indexOf(code)).to.be.lessThan(text.indexOf('\\end{document}'))
    expect(text.slice(0, cursor).endsWith('\\end{center}')).to.equal(true)
  })

  it('opens labels of several words and amounts again', function () {
    for (const voltage of [null, { text: 'v', reversed: false }]) {
      for (const label of ['', 'R_1', 'To ADC', 'AC mains']) {
        for (const value of ['', '230 V, 50 Hz', '+5 V', '\\pm 15 V', 'Load']) {
          const circuit = resistor({ label, value, voltage })
          const code = circuitCode(circuit, { type: 'kept' })
          const read = readPicture(code)
          expect(read, code).to.not.equal(null)
          expect(circuitCode(read!, { type: 'kept' })).to.equal(code)
          expect(code).to.not.include('\\text')
        }
      }
    }
  })
})
