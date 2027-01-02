import { expect } from 'chai'
import { startMathJax } from '../../../latex-practice/test/frontend/helpers/mathjax'
import {
  conditionLatex,
  reactionCode,
  reactionLatex,
} from '../../frontend/js/reaction-latex'
import { read } from './reaction.test'

const latex = (text: string) => reactionLatex(read(text))

const SAMPLES: [string, string][] = [
  ['4 Fe + 3 O2 -> 2 Fe2O3', '\\ce{4Fe + 3O2 -> 2Fe2O3}'],
  [
    'MnO4- + 5Fe2+ + 8H+ -> Mn2+ + 5Fe3+ + 4H2O',
    '\\ce{MnO4^- + 5Fe^2+ + 8H+ -> Mn^2+ + 5Fe^3+ + 4H2O}',
  ],
  ['CuSO4.5H2O(s)', '\\ce{CuSO4.5H2O(s)}'],
  ['1/2 O2', '\\ce{1/2O2}'],
  [
    'N2 + 3H2 <=>[Fe][450 °C, 200 atm] 2NH3',
    '\\ce{N2 + 3H2 <=>[Fe][450\\,$^{\\circ}$C, \\text{200 atm}] 2NH3}',
  ],
  ['Ag+(aq) + Cl-(aq) -> AgCl v', '\\ce{Ag+(aq) + Cl^-(aq) -> AgCl v}'],
  [
    'CH4 + 2O2 -> CO2 + 2H2O + heat',
    '\\ce{CH4 + 2O2 -> CO2 + 2H2O + \\text{heat}}',
  ],
  ['Cu2+ + 4NH3 -> [Cu(NH3)4]2+', '\\ce{Cu^2+ + 4NH3 -> [Cu(NH3)4]^2+}'],
  // a # would stop a document when it is on a slide
  ['HC#CH + H2 -> CH2=CH2', '\\ce{HC\\bond{3}CH + H2 -> CH2=CH2}'],
  // the bracket of [O] would end the condition
  [
    'C2H5OH ->[[O], 80 °C] CH3CHO',
    '\\ce{C2H5OH ->[$\\ce{[O]}$, 80\\,$^{\\circ}$C] CH3CHO}',
  ],
  [
    'C2H4 ->[10% Pd/C & x_a][1,2-dichloroethane, hν, Δ] C2H6 + light',
    '\\ce{C2H4 ->[\\text{10\\% Pd/C \\& x\\_a}]' +
      '[\\text{1,2-dichloroethane}, $h\\nu$, \\Delta] C2H6 + \\text{light}}',
  ],
]

describe('\\ce', function () {
  it('writes reactions', function () {
    for (const [typed, code] of SAMPLES) {
      expect(latex(typed).replace(/\^\+/g, '+')).to.equal(
        code.replace(/\^\+/g, '+')
      )
    }
  })

  it('writes what stands over an arrow', function () {
    expect(conditionLatex('Δ')).to.equal('\\Delta')
    expect(conditionLatex('H2SO4, heat')).to.equal('H2SO4, \\text{heat}')
    expect(conditionLatex('hν')).to.equal('$h\\nu$')
    expect(conditionLatex('50% NaOH_x & #1 {')).to.equal(
      '\\text{50\\% NaOH\\_x \\& \\#1 \\{}'
    )
    expect(conditionLatex('Pd/C')).to.equal('\\text{Pd/C}')
    expect(conditionLatex('In light')).to.equal('\\text{In light}')
    expect(conditionLatex(' , ')).to.equal('')
  })

  it('splits conditions at commas, but not in the name of a substance', function () {
    expect(conditionLatex('MnO2,300 °C')).to.equal('MnO2, 300\\,$^{\\circ}$C')
    expect(conditionLatex('dry 1,3,5-trioxane,Pt')).to.equal(
      '\\text{dry 1,3,5-trioxane}, Pt'
    )
  })

  it('reads its own code again, when it is selected in the text', function () {
    for (const [typed] of SAMPLES)
      expect(latex(latex(typed))).to.equal(latex(typed))
  })

  it('goes in the line, on its own line or gets a number', function () {
    const reaction = read('H2 + Cl2 -> 2HCl')
    expect(reactionCode(reaction, 'inline')).to.equal('\\ce{H2 + Cl2 -> 2HCl}')
    expect(reactionCode(reaction, 'display')).to.equal(
      '\\[\n    \\ce{H2 + Cl2 -> 2HCl}\n\\]'
    )
    expect(reactionCode(reaction, 'numbered', 'eq:hcl')).to.equal(
      '\\begin{equation}\n    \\ce{H2 + Cl2 -> 2HCl}\n    \\label{eq:hcl}\n\\end{equation}'
    )
  })

  it('keeps lines short', function () {
    const code = reactionCode(
      read(
        '10[Cr(N2H4CO)6]4[Cr(CN)6]3 + 1176KMnO4 + 1399H2SO4 -> 35K2Cr2O7 + 1176MnSO4 + 420CO2 + 660KNO3 + 223K2SO4 + 1879H2O'
      ),
      'numbered'
    )
    for (const line of code.split('\n')) {
      expect(line.length).to.be.at.most(100)
    }
  })

  describe('with MathJax', function () {
    let running: ReturnType<typeof startMathJax>
    before(function () {
      running = startMathJax()
    })
    after(async function () {
      await running.stop()
    })

    it('can be drawn', async function () {
      for (const [, code] of SAMPLES) {
        const math = await running.MathJax.tex2svgPromise(code)
        expect(math.querySelector('[data-mjx-error]'), code).to.equal(null)
        expect(math.querySelector('[fill="red"]'), code).to.equal(null)
      }
    })
  })
})
