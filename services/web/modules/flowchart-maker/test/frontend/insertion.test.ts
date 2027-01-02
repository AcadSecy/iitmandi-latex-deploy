import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { flowchartInsertion } from '../../frontend/js/insertion'
import { findFlowchart } from '../../frontend/js/read-code'
import { flowchartCode, flowchartNeeds } from '../../frontend/js/tikz-code'
import { arrow, chart, PAGE, shape } from './helpers'

const first = chart(
  [shape('a'), shape('q', { kind: 'decision', y: 2.5 })],
  [arrow('a', 'q')]
)
const second = chart([shape('b', { label: '$\\mathbb{R}$' })])
const code = (c: typeof first) => flowchartCode(c, 'center', PAGE)!

function insert(marked: string, c: typeof first, original?: string | null) {
  const at = marked.indexOf('¦')
  const doc = marked.replace('¦', '')
  const selection = { from: at, to: at }
  const found = findFlowchart(doc, selection)
  const { changes, cursor } = flowchartInsertion(
    doc,
    selection,
    code(c),
    original === undefined
      ? found?.status === 'chart'
        ? doc.slice(found.from, found.to)
        : null
      : original,
    flowchartNeeds(c)
  )
  // the editor refuses changes that overlap
  const text = EditorState.create({ doc })
    .update({ changes })
    .state.doc.toString()
  return { text, cursor }
}

describe('flowchart insertion', function () {
  it('goes to the cursor and loads what it needs', function () {
    const { text, cursor } = insert(
      '\\documentclass{article}\n\\begin{document}\nHi.\n¦\n\\end{document}\n',
      first
    )
    expect(text).to.equal(
      '\\documentclass{article}\n\\usepackage{tikz}\n' +
        '\\usetikzlibrary{shapes.geometric,arrows.meta}\n' +
        `\\begin{document}\nHi.\n${code(first)}\n\n\\end{document}\n`
    )
    expect(text.slice(0, cursor).endsWith('\\end{center}')).to.be.true
  })

  it('loads the package of the math in its labels', function () {
    const { text } = insert(
      '\\documentclass{article}\n\\begin{document}\n¦\n\\end{document}\n',
      second
    )
    expect(text).to.match(/\\usepackage\{(amssymb|amsfonts)\}/)
    expect(text).to.include('\\usepackage{tikz}')
  })

  it('takes the place of the chart at the cursor', function () {
    const { text, cursor } = insert(
      `\\documentclass{article}\n\\begin{document}\nHi.\n  ${code(first)
        .replace('\\node', '\\n¦ode')
        .replace(/\n/g, '\n  ')}\nBye.\n\\end{document}\n`,
      second
    )
    expect(text).to.include(
      `Hi.\n  ${code(second).replace(/\n/g, '\n  ')}\nBye.`
    )
    expect(text).to.not.include('decision')
    expect(text.slice(0, cursor).endsWith('\\end{center}')).to.be.true
  })

  it('goes below a chart that somebody changed in the meantime', function () {
    const { text } = insert(
      `Hi.\n${code(first).replace('\\node', '\\n¦ode')}\nBye.`,
      second,
      code(first).replace('{a}', '{was here}')
    )
    expect(text).to.equal(`Hi.\n${code(first)}\n${code(second)}\nBye.`)
  })

  it('never goes inside another picture or figure', function () {
    const figure =
      '\\begin{figure}\n\\begin{tikzpicture}\n\\draw¦ (0,0);\n\\end{tikzpicture}\n\\end{figure}'
    const { text } = insert(`${figure}\nBye.`, second)
    expect(text).to.equal(`${figure.replace('¦', '')}\n${code(second)}\nBye.`)
  })

  it('never splits a comment, \\begin{document} or verbatim, and stays in a figure', function () {
    const cases: [string, string][] = [
      [
        '\\documentclass{article}\n\\begin{document}\n% before ¦after\nBye.\n\\end{document}\n',
        `% before after\n${code(second)}\nBye.`,
      ],
      [
        '\\documentclass{article}\n\\begin{doc¦ument}\nHi.\n\\end{document}\n',
        `\\begin{document}\n${code(second)}\nHi.`,
      ],
      [
        '\\documentclass{article}\n\\begin{document}\n\\begin{figure}\n\\includegraphics{a}\n¦\n\\end{figure}\nBye.\n\\end{document}\n',
        `\\includegraphics{a}\n${code(second)}\n`,
      ],
      [
        '\\documentclass{article}\n\\begin{document}\n\\begin{verbatim}\n¦text\n\\end{verbatim}\nBye.\n\\end{document}\n',
        `\\end{verbatim}\n${code(second)}\nBye.`,
      ],
    ]
    for (const [doc, expected] of cases) {
      expect(insert(doc, second).text).to.include(expected)
    }
  })

  it('keeps the chart and packages before \\end{document} on a single line', function () {
    const { text, cursor } = insert(
      '\\documentclass{article}\\begin{document}Hi¦\\end{document}',
      second
    )
    expect(text).to.include('\\usepackage{tikz}')
    expect(text.indexOf(code(second))).to.be.lessThan(
      text.indexOf('\\end{document}')
    )
    expect(text.slice(0, cursor).endsWith('\\end{center}')).to.be.true
  })
})
