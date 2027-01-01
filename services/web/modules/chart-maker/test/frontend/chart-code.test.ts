import { expect } from 'chai'
import {
  axisAround,
  axisFromZero,
  logAxis,
  piAxis,
} from '../../frontend/js/axis'
import {
  chartCode,
  chartNeeds,
  preambleLines,
} from '../../frontend/js/chart-code'
import type { NamedData } from '../../frontend/js/chart-data'
import { Draft, newCurve, newDraft, workOut } from '../../frontend/js/draft'
import {
  planBars,
  planBoxes,
  planHistogram,
  planPie,
  Planned,
  Plan,
  Style,
} from '../../frontend/js/plan'
import { preambleChanges } from '../../../editor-toolbox/frontend/js/preamble-needs'

const STYLE: Style = {
  size: 'normal',
  palette: 'colours',
  patterns: false,
  grid: true,
  legend: 'above',
}
const TEXTS = {
  title: '',
  xlabel: '',
  ylabel: '',
  caption: 'C',
  label: 'fig:c',
}

function code(planned: Planned<Plan>, texts = {}) {
  if ('problem' in planned) throw new Error(JSON.stringify(planned.problem))
  return chartCode(planned.plan, { ...TEXTS, ...texts }, false)
}
const problem = (planned: Planned<Plan>) =>
  'problem' in planned ? planned.problem : null

const data: NamedData = {
  names: ['50% off & more', 'हिन्दी', 'ab_c {d}, e'],
  series: [
    { name: 'One', values: ['1', '2.5', '3'] },
    { name: 'Two #2', values: ['4', null, '2'] },
  ],
  bad: [],
}
const BARS = { stacked: false, horizontal: false, hasValues: false }

const isBalanced = (code: string) => {
  let depth = 0
  for (const sign of code.replace(/\\[{}]/g, '').replace(/^\s*%.*$/gm, '')) {
    if (sign === '{') depth++
    if (sign === '}' && --depth < 0) return false
  }
  return depth === 0
}

const WORDS = { other: 'Other', count: 'Number', percent: 'Percent' }
function curves(next: Partial<Draft>) {
  return workOut({ ...newDraft(), kind: 'curves', ...next }, WORDS)
}
const curve = (text: string, from = '0', to = '10', more = {}) => ({
  ...newCurve([], 'function', []),
  text,
  from,
  to,
  ...more,
})

describe('chart code', function () {
  it('writes bars with escaped names', function () {
    const latex = code(planBars(data, BARS, STYLE), {
      ylabel: 'Price (%)',
      caption: 'Cost of 5_x',
    })
    expect(latex).to.match(
      /\{50\\% off[ \\]*&[ \\]*more\}, \{हिन्दी\}, \{ab\\_c \\\{d/
    )
    expect(latex).to.contain('coordinates {(1, 1) (2, 2.5) (3, 3)};')
    // an empty cell is no bar
    expect(latex).to.contain('coordinates {(1, 4) (3, 2)};')
    expect(latex).to.contain('\\addlegendentry{Two \\#2}')
    expect(latex).to.contain('ylabel={Price (\\%)}')
    expect(latex).to.contain('ymin=0, ymax=4, ytick distance=1')
    expect(latex).to.contain('\\caption{Cost of 5\\_x}')
    expect(latex).to.contain('\\label{fig:c}')
    expect(isBalanced(latex)).to.equal(true)
  })

  it('stacks bars and counts an empty cell as 0', function () {
    const latex = code(planBars(data, { ...BARS, stacked: true }, STYLE))
    expect(latex).to.contain('ybar stacked')
    expect(latex).to.contain('(1, 4) (2, 0) (3, 2)')
    expect(latex).to.contain('ymin=0, ymax=5')
    const negative = {
      ...data,
      series: [...data.series, { name: '', values: ['-1', '2', '3'] }],
    }
    expect(
      problem(planBars(negative, { ...BARS, stacked: true }, STYLE))
    ).to.deep.equal({ kind: 'negative' })
  })

  it('lays bars down with the first series on top', function () {
    const latex = code(planBars(data, { ...BARS, horizontal: true }, STYLE))
    expect(latex).to.contain('xbar=0pt')
    expect(latex).to.contain('y dir=reverse')
    expect(latex).to.contain('coordinates {(1, 1) (2.5, 2) (3, 3)}')
    const shifts = [...latex.matchAll(/bar shift=(-?[\d.]+)mm/g)].map(m =>
      Number(m[1])
    )
    expect(shifts[0]).to.be.above(0)
    expect(shifts[1]).to.equal(-shifts[0])
  })

  it('uses patterns and their library', function () {
    const latex = code(planBars(data, BARS, { ...STYLE, patterns: true }))
    expect(latex).to.contain('pattern=north east lines')
    expect(latex).to.contain('pattern=dots')
    expect(chartNeeds(latex).tikzLibraries).to.deep.equal(['patterns'])
  })

  it('writes small values on the bars without losing them', function () {
    const withValues = (values: string[]) =>
      planBars(
        { names: ['a', 'b'], series: [{ name: '', values }], bad: [] },
        { ...BARS, hasValues: true },
        STYLE
      )
    expect(code(withValues(['0.00025', '0.00031']))).to.contain(
      'fixed, precision=5'
    )
    expect(code(withValues(['1.23456789', '7']))).to.contain(
      'fixed, precision=4'
    )
    expect(code(withValues(['1.6e-19', '3.25e-19']))).to.contain(
      'sci, precision=2'
    )
  })

  it('takes enough points for a fast wave', function () {
    const samples = (text: string, to: string) => {
      const curve = { ...newCurve([], 'function', []), text, to }
      const { planned } = workOut(
        { ...newDraft(), kind: 'curves', curves: [curve] },
        { other: '', count: '', percent: '' }
      )
      if ('problem' in planned) return planned.problem.kind
      const { plan } = planned
      return plan.kind === 'curves' && [plan.samples, plan.y.max > 0.9]
    }
    expect(samples('sin(x)', '10')).to.deep.equal([101, true])
    // with 101 points it would be a flat line
    expect(samples('sin(100pi x)', '1')).to.deep.equal([1001, true])
    expect(samples('sin(100pi x)', '10')).to.equal('too_fast')
    expect(samples('sin^2 x + cos^2 x', '10')).to.deep.equal([101, true])
  })

  it('writes a histogram that ends at the last edge', function () {
    const values = ['1', '2', '2', '3', '3', '3', '4', '9']
    const latex = code(
      planHistogram(
        values,
        { classes: 3, inPercent: false, hasCurve: true },
        STYLE
      )
    )
    const points = [
      ...latex
        .slice(latex.indexOf('coordinates'))
        .matchAll(/\((-?[\d.]+), (-?[\d.]+)\)/g),
    ].map(m => [Number(m[1]), Number(m[2])])
    expect(points).to.have.length(4)
    expect(points[3][1]).to.equal(0)
    expect(points.reduce((sum, [, y]) => sum + y, 0)).to.equal(8)
    expect(latex).to.contain('exp(-(x - 3.375)^2/(2*')
  })

  it('writes the numbers of a box plot, and says how', function () {
    const groups = [
      { name: 'A', values: ['1', '2', '4', '7', '8', '9', '10', '12', '40'] },
    ]
    const latex = code(
      planBoxes(groups, { method: 'inclusive', toEnds: false }, STYLE)
    )
    expect(latex).to.contain('lower whisker=1, lower quartile=4, median=8,')
    expect(latex).to.contain('upper quartile=10, upper whisker=12}]')
    expect(latex).to.contain('coordinates {(1, 40)};')
    expect(latex).to.contain('% Quartiles as QUARTILE.INC in Excel')
    expect(chartNeeds(latex).tikzLibraries).to.deep.equal([
      'pgfplots.statistics',
    ])
  })

  it('writes a pie whose shares add up to 100', function () {
    const pie: NamedData = {
      names: ['A, b', 'C/d', 'E'],
      series: [{ name: '', values: ['1', '1', '1'] }],
      bad: [],
    }
    const options = { joinSmall: false, other: 'Other' }
    const latex = code(planPie(pie, options, STYLE))
    expect(latex).to.contain('33.4/{A, b},')
    expect(latex).to.contain('33.3/{C/d},')
    const needs = chartNeeds(latex)
    expect(preambleLines(needs)).to.equal('\\usepackage{pgf-pie}')
    const lines = code(planPie(pie, options, { ...STYLE, patterns: true }))
    expect(lines).to.not.contain('\\pie')
    expect(lines).to.contain('end angle=-270')
    expect(chartNeeds(lines)).to.deep.equal({
      packages: [{ name: 'tikz', alternatives: ['pgfplots', 'pgf-pie'] }],
      tikzLibraries: ['patterns'],
    })
  })

  it('joins the smallest slices and refuses what is no share', function () {
    const many: NamedData = {
      names: [...'abcdefghijklmnop'],
      series: [{ name: '', values: [...'9876543211111111'] }],
      bad: [],
    }
    const options = { joinSmall: false, other: 'Other' }
    expect(problem(planPie(many, options, STYLE))?.kind).to.equal('too_many')
    const joined = planPie(many, { ...options, joinSmall: true }, STYLE)
    if ('problem' in joined) throw new Error()
    expect(joined.plan.slices.map(({ name }) => name)).to.deep.equal([
      ...'abcdef',
      'Other',
    ])
    const minus = { ...many, series: [{ name: '', values: ['-1', '2'] }] }
    expect(
      problem(planPie({ ...minus, names: ['a', 'b'] }, options, STYLE))
    ).to.deep.equal({ kind: 'negative' })
  })

  it('writes functions and data in one plot', function () {
    const { planned } = curves({
      sheet: {
        heads: ['t (s)', 'U (V)'],
        rows: [
          ['0', '1'],
          ['1', '3'],
          ['2', '2'],
        ],
      },
      curves: [
        curve('2sin(x)', '0', '2pi'),
        { ...newCurve([curve('x')], 'data', [0, 1]), id: 2 },
      ],
    })
    const latex = code(planned)
    expect(latex).to.contain('trig format plots=rad')
    expect(latex).to.contain('domain=0:2*pi, samples=101')
    expect(latex).to.contain('{2*sin(x)};')
    expect(latex).to.contain('\\addlegendentry{$2\\,\\sin(x)$}')
    expect(latex).to.contain('only marks, mark=*')
    expect(latex).to.contain('coordinates {(0, 1) (1, 3) (2, 2)};')
    expect(latex).to.contain('\\addlegendentry{U (V)}')
  })

  it('numbers an axis in multiples of π', function () {
    const { planned } = curves({ curves: [curve('sin(x)', '-pi', 'pi')] })
    expect(code(planned)).to.contain(
      'xticklabels={$-\\pi$, $-\\pi/2$, $0$, $\\pi/2$, $\\pi$}'
    )
    expect(piAxis(0, 0.1)).to.equal(null)
  })

  it('keeps poles out of sight', function () {
    const { planned } = curves({ curves: [curve('tan(x)', '-5', '5')] })
    if ('problem' in planned || planned.plan.kind !== 'curves') {
      throw new Error()
    }
    const { plan } = planned
    expect(plan.y.max).to.be.below(40)
    expect(plan.cut).to.not.equal(null)
    // no step from the top to the bottom is left
    const kept = plan.curves[0].drawn.map(([, y]) =>
      y >= plan.cut![0] && y <= plan.cut![1] ? y : null
    )
    for (let i = 1; i < kept.length; i++) {
      const [a, b] = [kept[i - 1], kept[i]]
      if (a === null || b === null) continue
      expect(a > plan.y.max && b < plan.y.min).to.equal(false)
    }
    expect(code(planned)).to.contain('unbounded coords=jump')
  })

  it('keeps a logarithmic axis short near a zero', function () {
    const { planned } = curves({
      logY: true,
      curves: [curve('sin(x)', '0', '2pi')],
    })
    if ('problem' in planned || planned.plan.kind !== 'curves') {
      throw new Error()
    }
    expect(planned.plan.y).to.include({ min: 0.1, max: 1 })
  })

  it('says what stands in the way', function () {
    const wrong = curves({
      curves: [curve('foo'), { ...curve('x', '5', '1'), id: 2 }],
    })
    expect([...wrong.curveProblems.values()].map(p => p.kind)).to.deep.equal([
      'name',
      'ends',
    ])
    expect(problem(wrong.planned)).to.deep.equal({ kind: 'no_data' })
    expect(
      problem(curves({ logX: true, curves: [curve('x')] }).planned)
    ).to.deep.equal({ kind: 'not_positive', axis: 'x' })
    expect(
      problem(curves({ curves: [curve('sqrt(-1-x)')] }).planned)
    ).to.deep.equal({ kind: 'nothing_to_see' })
  })

  it('chooses round axes', function () {
    expect(axisFromZero([12, 21])).to.include({ min: 0, max: 25, step: 5 })
    expect(axisFromZero([-3, 8])).to.include({ min: -4, max: 8, step: 2 })
    expect(axisFromZero([0.02, 0.031]).ticks).to.deep.equal([
      0, 0.01, 0.02, 0.03, 0.04,
    ])
    expect(axisAround([2, 9.7])).to.include({ min: 1, max: 10 })
    expect(axisAround([0.1, 9.7]).min).to.equal(0)
    expect(logAxis([3, 4000])).to.include({ min: 1, max: 10000 })
  })

  it('keeps lines short, braces balanced and what it needs in order', function () {
    const all = (['colours', 'greys', 'blues'] as const).flatMap(palette =>
      [true, false].flatMap(patterns => {
        const style = { ...STYLE, palette, patterns }
        return [
          code(planBars(data, { ...BARS, hasValues: true }, style)),
          code(
            planBars(data, { ...BARS, stacked: true, hasValues: true }, style)
          ),
          code(
            planBoxes(
              [{ name: 'x', values: ['1', '2', '3', '9'] }],
              { method: 'halves', toEnds: true },
              style
            )
          ),
          code(planPie(data, { joinSmall: false, other: '' }, style)),
        ]
      })
    )
    for (const latex of all) {
      expect(isBalanced(latex), latex).to.equal(true)
      for (const line of latex.split('\n')) {
        expect(line.length, line).to.be.at.most(110)
      }
    }
    const main =
      '\\documentclass{article}\n\\begin{document}\n\\end{document}\n'
    let text = main
    const changes = preambleChanges(main, chartNeeds(all.join('\n')))
    for (const { from, to, insert } of [...changes].reverse()) {
      text = text.slice(0, from) + insert + text.slice(to)
    }
    expect(text).to.contain('\\usepackage{pgfplots}\n')
    expect(text).to.contain('\\pgfplotsset{compat=1.18}')
    expect(text).to.contain('\\usetikzlibrary{patterns,pgfplots.statistics}')
  })
})
