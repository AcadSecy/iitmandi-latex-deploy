import { expect } from 'chai'
import { FORMULAS } from '../../frontend/js/content'
import type { Formula } from '../../frontend/js/formula'
import {
  explanation,
  fitsInLine,
  formulaCode,
  formulaNeeds,
  freeLabel,
  inlineInsertion,
  isLabel,
  labelsIn,
} from '../../frontend/js/formula-code'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'

const byId = (id: string) =>
  FORMULAS.find(formula => formula.id === id) as Formula

describe('formula library: LaTeX', function () {
  it('writes a formula in the line', function () {
    expect(
      formulaCode(byId('mass-energy'), {
        look: 'inline',
        label: '',
        explain: false,
      })
    ).to.match(/^\$E = .*\$$/)
    expect(
      formulaCode(byId('ohm-law'), { look: 'inline', label: '', explain: true })
    ).to.equal(
      '$V = IR, \\qquad \\mathbf{J} = \\sigma\\mathbf{E}$, where $V$ is the voltage, $I$ the current,\n$R$ the resistance, $\\mathbf{J}$ the current density and $\\sigma$ the conductivity.'
    )
  })

  it('writes a displayed and a numbered formula', function () {
    const formula = byId('quadratic-formula')
    expect(
      formulaCode(formula, { look: 'display', label: 'x', explain: false })
    ).to.equal('\\[\n  x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n\\]')
    expect(
      formulaCode(formula, { look: 'numbered', label: 'eq:q', explain: true })
    ).to.equal(
      '\\begin{equation}\n  \\label{eq:q}\n  x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a},\n\\end{equation}\nwhere $a$, $b$ and $c$ are the coefficients of $ax^2 + bx + c = 0$. This holds for\n$a \\neq 0$.'
    )
    expect(
      formulaCode(formula, { look: 'numbered', label: '', explain: false })
    ).to.not.contain('\\label')
  })

  it('keeps several lines out of the text and the comma inside', function () {
    const formula = byId('maxwell-differential')
    expect(fitsInLine(formula)).to.equal(false)
    const code = formulaCode(formula, {
      look: 'inline',
      label: '',
      explain: true,
    })
    expect(code).to.match(/^\\\[/)
    expect(code).to.contain(',\n  \\end{aligned}\n\\]\nwhere')
  })

  it('breaks long lines without changing the formula', function () {
    for (const formula of FORMULAS) {
      const code = formulaCode(formula, {
        look: 'display',
        label: '',
        explain: false,
      })
      const squeezed = (text: string) => text.replace(/\s+/g, '')
      expect(squeezed(code)).to.equal(squeezed(`\\[${formula.tex}\\]`))
      for (const line of code.split('\n')) {
        expect(line.length, formula.id).to.be.lessThan(125)
      }
      const sentence = explanation(formula)
      for (const line of sentence.split('\n')) {
        expect(line.split('$').length % 2, line).to.equal(1)
      }
      expect(sentence).to.match(/(?:\.|\\dots\$)$/)
    }
  })

  it('asks for amsmath only where it is needed', function () {
    expect(formulaNeeds('$E = mc^2$')).to.deep.equal({})
    expect(formulaNeeds('\\tfrac{1}{2}').packages?.[0].name).to.equal('amsmath')
    expect(formulaNeeds('\\tfrac{1}{2}', 'beamer')).to.deep.equal({})
  })

  it('finds a free label', function () {
    const text = 'a\\label{eq:ohm-law} % \\label{eq:bayes}'
    const taken = new Set(labelsIn(text))
    expect(freeLabel('ohm-law', taken)).to.equal('eq:ohm-law-2')
    expect(freeLabel('bayes', taken)).to.equal('eq:bayes')
    expect(isLabel('eq:a_b-2')).to.equal(true)
    expect(isLabel('eq a')).to.equal(false)
    expect(isLabel('eq}')).to.equal(false)
  })

  const into = (marked: string, code = '$x$') => {
    const cursor = marked.indexOf('¦')
    const doc = marked.replace('¦', '')
    const { changes, cursor: after } = inlineInsertion(
      doc,
      cursor,
      code,
      preambleChanges(doc, formulaNeeds(code))
    )
    let text = doc
    for (const { from, to, insert } of [...changes].reverse()) {
      text = text.slice(0, from) + insert + text.slice(to)
    }
    return text.slice(0, after) + '¦' + text.slice(after)
  }
  const main = (body: string) =>
    `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`

  it('goes in the line with spaces where words touch', function () {
    expect(into('By¦we see')).to.equal('By $x$ ¦we see')
    expect(into('By ¦ we see')).to.equal('By $x$¦ we see')
    expect(into('(¦)')).to.equal('($x$¦)')
    expect(into('By¦, we')).to.equal('By $x$¦, we')
    expect(into(main('Here ¦'))).to.equal(main('Here $x$¦'))
    expect(into(main('a & ¦ \\\\'))).to.equal(main('a & $x$¦ \\\\'))
  })

  it('loads a package above and keeps its place', function () {
    const text = into(main('Here ¦ now'), '$\\tfrac{1}{2}$')
    expect(text).to.contain('\\usepackage{amsmath}\n\\begin{document}')
    expect(text).to.contain('Here $\\tfrac{1}{2}$¦ now')
  })

  it('leaves comments, code, the preamble and the end alone', function () {
    expect(into('a % b ¦ c\nd')).to.equal('a % b  c\n$x$¦\nd')
    expect(
      into(
        main('¦')
          .replace('\\begin{doc', '¦\\begin{doc')
          .replace('\n¦\n\\end', '\nA\n\\end')
      )
    ).to.equal(main('$x$¦\nA'))
    const code = into('\\begin{verbatim}\na ¦ b\n\\end{verbatim}\nText')
    expect(code).to.equal(
      '\\begin{verbatim}\na  b\n\\end{verbatim}\n$x$¦\nText'
    )
    expect(into('\\begin{document}¦\nA\n\\end{document}')).to.match(
      /\\begin\{document\}\n\$x\$¦\nA/
    )
    const verbEnd = into(
      '\\documentclass{article}\n\\begin{document}\n\\verb|%| \\end{document}¦\n'
    )
    expect(verbEnd.indexOf('$x$')).to.be.lessThan(
      verbEnd.indexOf('\\end{document}')
    )
  })
})
