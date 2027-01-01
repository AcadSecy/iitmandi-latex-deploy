import { expect } from 'chai'
import { Chart } from '../../frontend/js/chart'
import { tidyLayout } from '../../frontend/js/layout'
import {
  findFlowchart,
  freeFigureLabel,
  placeOf,
  pageArea,
  readPicture,
} from '../../frontend/js/read-code'
import { starterChart, STARTERS } from '../../frontend/js/starters'
import {
  flowchartCode,
  flowchartNeeds,
  Frame,
  isInvalidFigureLabel,
  nodeNames,
} from '../../frontend/js/tikz-code'
import { arrow, chart, english, PAGE, shape } from './helpers'

const small = chart(
  [
    shape('a', { kind: 'start', label: 'Start', colour: 'plain' }),
    shape('q', { kind: 'decision', label: 'Is $x > 0$?', y: 2.5 }),
    shape('b', { label: 'Stop & think', x: 4.5, y: 2.5, width: 'wide' }),
  ],
  [arrow('a', 'q'), arrow('q', 'b', { label: 'No', dashed: true })]
)

const find = (doc: string, at = doc.indexOf('\\node')) =>
  findFlowchart(doc, { from: at, to: at })

function read(doc: string, at?: number) {
  const found = find(doc, at)
  if (found?.status !== 'chart') throw new Error(`not read: ${found?.status}`)
  return found
}

describe('flowchart code', function () {
  it('writes a short picture that a student can read', function () {
    expect(flowchartCode(small, 'bare', PAGE)).to.equal(
      [
        '\\begin{tikzpicture}[',
        '  font=\\small, thick, >=Stealth, every node/.style={align=flush center},',
        '  start/.style={rounded corners=5mm, inner sep=2mm, minimum height=1cm, text width=2.6cm},',
        '  process/.style={inner sep=2mm, minimum height=1cm, text width=2.6cm},',
        '  decision/.style={diamond, aspect=2, inner sep=1pt, text width=2.2cm},',
        '  plain box/.style={draw},',
        '  blue box/.style={draw=blue!50!black, fill=blue!8},',
        ']',
        '  \\node[start, plain box] (start) at (0,0) {Start};',
        '  \\node[decision, blue box] (decision) at (0,-2.5) {Is $x > 0$?};',
        '  \\node[process, blue box, text width=4.2cm] (stop-think) at (4.5,-2.5) {Stop \\& think};',
        '  \\draw[->] (start) -- (decision);',
        '  \\draw[->, dashed] (decision) -- node[above] {No} (stop-think);',
        '\\end{tikzpicture}',
      ].join('\n')
    )
  })

  it('puts it in a figure, or centres it', function () {
    const figure = flowchartCode(
      small,
      { figure: { caption: '100% $x$', label: 'fig:x' } },
      PAGE
    )!
    expect(figure).to.match(/^\\begin\{figure\}\[htbp\]\n {2}\\centering\n/)
    expect(figure).to.include(
      '  \\caption{100\\% $x$}\n  \\label{fig:x}\n\\end{figure}'
    )
    expect(
      flowchartCode(small, { figure: { caption: ' ', label: '' } }, PAGE)
    ).to.not.match(/caption|label/)
    // \ref would give the number of the section
    expect(
      flowchartCode(small, { figure: { caption: '', label: 'fig:x' } }, PAGE)
    ).to.not.include('\\label')
    expect(flowchartCode(small, 'center', PAGE)).to.match(
      /^\\begin\{center\}[^]*\\end\{center\}$/
    )
  })

  it('draws angles with -| and |-', function () {
    const code = flowchartCode(
      chart(
        [shape('a'), shape('b', { x: 5, y: 3 }), shape('c', { x: -5, y: 3 })],
        [
          arrow('a', 'b', { fromSide: 'east', toSide: 'north', label: 'x' }),
          arrow('a', 'c', { fromSide: 'south', toSide: 'east' }),
          arrow('b', 'a', { fromSide: 'south', toSide: 'south' }),
          arrow('c', 'a', { fromSide: 'west', toSide: 'west', label: 'y' }),
        ]
      ),
      'bare',
      { ...PAGE, width: 20 }
    )
    expect(code).to.include('(a.east) -| node[pos=0.25, above] {x} (b.north);')
    expect(code).to.include('(a.south) |- (c.east);')
    expect(code).to.include('(b.south) -- ++(0,-0.75) -| (a.south);')
    expect(code).to.include(
      '(c.west) -- ++(-0.75,0) |- node[pos=0.25, left] {y} (a.west);'
    )
  })

  it('names the nodes after their labels', function () {
    const names = (labels: string[]) => [
      ...nodeNames(labels.map((label, i) => shape(`${i}`, { label }))).values(),
    ]
    expect(
      names([
        'Read the data',
        'Read data',
        'Übung é',
        '$x$',
        '数据',
        '',
        'The A',
      ])
    ).to.deep.equal([
      'read-data',
      'read-data-2',
      'ubung-e',
      'process',
      'process-2',
      'process-3',
      'process-4',
    ])
    expect(names(['Pneumonoultramicroscopic', 'a.b,c:d(e)'])).to.deep.equal([
      'pneumonoultramicro',
      'b-c-d',
    ])
  })

  it('asks only for the libraries that it needs', function () {
    expect(flowchartNeeds(small).tikzLibraries).to.deep.equal([
      'shapes.geometric',
      'arrows.meta',
    ])
    expect(flowchartNeeds(chart([shape('a')])).tikzLibraries).to.deep.equal([])
    expect(flowchartNeeds(chart([shape('a')])).packages?.[0].name).to.equal(
      'tikz'
    )
    expect(flowchartCode(chart([shape('a')]), 'bare', PAGE)).to.not.include(
      'Stealth'
    )
  })

  it('writes nothing for an empty chart or a broken label', function () {
    expect(flowchartCode(chart([]), 'bare', PAGE)).to.be.null
    expect(flowchartCode(chart([shape('a', { label: '$x$ $' })]), 'bare', PAGE))
      .to.be.null
    expect(isInvalidFigureLabel('fig:a_b-1')).to.be.false
    expect(isInvalidFigureLabel('fig:a%')).to.be.true
    expect(isInvalidFigureLabel('a}b')).to.be.true
  })

  describe('on a page that is too small', function () {
    const row = (count: number, distance: number) =>
      chart(
        Array.from({ length: count }, (_, i) =>
          shape(`s${i}`, { x: i * distance })
        ),
        Array.from({ length: count - 1 }, (_, i) => arrow(`s${i}`, `s${i + 1}`))
      )

    it('moves the shapes closer first', function () {
      const code = flowchartCode(row(3, 5), 'bare', PAGE)!
      expect(code).to.match(/^\\begin\{tikzpicture\}\[\n {2}x=0\.\d+cm, font/)
      expect(code).to.include('(s1) at (5,0)')
      expect(code).to.not.include('resizebox')
    })

    it('shrinks it only when that is not enough', function () {
      const code = flowchartCode(row(7, 4), 'bare', PAGE)!
      expect(code).to.match(/^\\resizebox\{\\linewidth\}\{!\}\{%\n/)
      expect(code).to.match(/\\end\{tikzpicture\}%\n\}$/)
      const high = chart(
        Array.from({ length: 14 }, (_, i) => shape(`s${i}`, { y: 2 * i }))
      )
      expect(flowchartCode(high, 'bare', PAGE)).to.include(
        '\\resizebox{!}{0.9\\textheight}{%'
      )
    })

    it('knows the space on the pages of the document', function () {
      const doc = (start: string) => `${start}\n\\begin{document}\n`
      expect(pageArea(doc('\\documentclass{article}')).width).to.equal(12)
      expect(pageArea(doc('\\documentclass{beamer}')).height).to.be.below(8)
      expect(
        pageArea(doc('\\documentclass[aspectratio=169]{beamer}')).width
      ).to.equal(13)
      expect(
        pageArea(doc('\\documentclass[a4paper,twocolumn]{article}')).width
      ).to.be.below(9)
      expect(pageArea('\\section{A chapter}')).to.deep.equal(PAGE)
    })
  })

  describe('read back', function () {
    const rounds: [string, Chart][] = [
      ['a small chart', small],
      ...STARTERS.flatMap((starter): [string, Chart][] => {
        const base = starterChart(starter, english)
        return [
          [starter, base],
          [`${starter}, down`, tidyLayout(base, 'down')],
          [`${starter}, right`, tidyLayout(base, 'right')],
        ]
      }),
      [
        'every kind and look',
        chart(
          [
            shape('a', { kind: 'start', colour: 'red', width: 'narrow' }),
            shape('b', { kind: 'data', colour: 'green', y: 2 }),
            shape('c', { kind: 'state', colour: 'orange', x: 4, label: '' }),
            shape('d', { kind: 'note', colour: 'plain', x: 4, y: 3 }),
            shape('e', { colour: 'grey', x: -4, y: 3, label: 'a\nb; c] {' }),
          ],
          [
            arrow('a', 'c', { straight: true, label: 'x; $y$' }),
            arrow('a', 'd', { straight: true, dashed: true }),
            arrow('a', 'e', { fromSide: 'west', toSide: 'north' }),
            arrow('e', 'a', { fromSide: 'west', toSide: 'north' }),
          ]
        ),
      ],
    ]
    const frames: Frame[] = [
      'bare',
      'center',
      { figure: { caption: 'A 100% {chart}', label: 'fig:a' } },
      { figure: { caption: '', label: '' } },
    ]

    for (const [name, c] of rounds) {
      it(`gives the same code again: ${name}`, function () {
        for (const frame of frames) {
          for (const area of [PAGE, { width: 5, height: 5, share: 0.7 }]) {
            const code = flowchartCode(c, frame, area)!
            const doc = `Before.\n${code}\nAfter.\n`
            const found = read(doc)
            expect(doc.slice(found.from, found.to)).to.equal(code)
            expect(found.frame).to.deep.equal(
              typeof frame === 'string' ? frame : frame.figure
            )
            expect(flowchartCode(found.chart, frame, area)).to.equal(code)
            // places, looks and labels are the same too
            const names = nodeNames(c.shapes)
            expect(found.chart.shapes).to.deep.equal(
              c.shapes.map(shape => ({
                ...shape,
                id: names.get(shape.id),
              }))
            )
          }
        }
      })
    }

    it('lets arrows choose their sides again, unless they were chosen', function () {
      const { chart: free } = read(flowchartCode(small, 'bare', PAGE)!)
      expect(
        free.arrows.map(a => [a.straight, a.fromSide, a.toSide])
      ).to.deep.equal([
        [false, null, null],
        [false, null, null],
      ])
      const fixed = chart(
        [shape('a'), shape('b', { y: 3 })],
        [arrow('a', 'b', { fromSide: 'west', toSide: 'west' })]
      )
      const { chart: again } = read(flowchartCode(fixed, 'bare', PAGE)!)
      expect(again.arrows[0]).to.include({ fromSide: 'west', toSide: 'west' })
    })

    it('forgives other spaces and line ends', function () {
      const code = flowchartCode(small, 'center', PAGE)!
        .replace(/, /g, ',\n    ')
        .replace(/\n {2}/g, '\r\n\t\t')
      expect(read(code).chart.shapes).to.have.length(3)
    })

    it('finds it from anywhere in the block, and not from outside', function () {
      const code = flowchartCode(
        small,
        { figure: { caption: 'c', label: 'fig:a' } },
        PAGE
      )!
      const doc = `Before.\n\n  ${code}\n\nAfter.\n`
      const start = doc.indexOf('\\begin{figure}')
      for (const at of [
        start,
        start - 2,
        doc.indexOf('\\caption'),
        doc.indexOf('\\end{figure}') + 12,
      ]) {
        expect(read(doc, at).from).to.equal(start)
      }
      expect(read(doc).indent).to.equal('  ')
      expect(find(doc, 0)).to.be.null
      expect(find(doc, start - 3)).to.be.null
      expect(find(doc, doc.length - 2)).to.be.null
      expect(findFlowchart(doc, { from: 0, to: doc.length })?.status).to.equal(
        'chart'
      )
    })

    it('replaces only the picture in a figure with more in it', function () {
      const code = flowchartCode(small, 'bare', { ...PAGE, width: 5 })!
      const doc = `\\begin{figure}[t]\n\\centering\n${code}\n\\caption{See \\cite{x}}\n\\end{figure}`
      const found = read(doc)
      expect(found.frame).to.equal('other')
      expect(doc.slice(found.from, found.to)).to.equal(code)
      expect(read(doc, 0).frame).to.equal('other')
    })

    it('keeps a size that somebody set by hand', function () {
      const code = flowchartCode(small, 'bare', { ...PAGE, width: 2 })!
      expect(code).to.include('\\resizebox{\\linewidth}{!}{%')
      const all = read(code)
      expect([all.from, all.to]).to.deep.equal([0, code.length])
      const own = code.replace('{\\linewidth}', '{0.5\\linewidth}')
      const found = read(own)
      expect(own.slice(found.from, found.to)).to.match(
        /^\\begin\{tikzpicture\}[^]*\\end\{tikzpicture\}$/
      )
    })

    it('knows what a new chart would stand in', function () {
      const at = (marked: string) =>
        placeOf(marked.replace('¦', ''), marked.indexOf('¦'))
      expect(at('a ¦ b')).to.equal('text')
      expect(at('\\begin{figure}[h]\n¦\n\\end{figure}')).to.equal('figure')
      expect(at('\\begin{figure*}\n¦\n\\end{figure*}')).to.equal('figure')
      expect(at('\\begin{figure}x\\end{figure}¦')).to.equal('text')
      expect(at('¦\\begin{figure}x\\end{figure}')).to.equal('text')
      expect(at('% \\begin{figure}\n¦\n% \\end{figure}')).to.equal('text')
      expect(at('\\begin{minipage}{5cm}¦\\end{minipage}')).to.equal('box')
    })

    it('says when it was changed, and leaves other pictures alone', function () {
      const code = flowchartCode(small, 'center', PAGE)!
      for (const changed of [
        code.replace('blue!8', 'yellow'),
        code.replace('{Start}', '{\\textbf{Start}}'),
        code.replace('\\draw', '\\fill (0,0) circle (1);\n  \\draw'),
        code.replace('  \\draw', '  % my note\n  \\draw'),
        code.replace('(decision);', '(nobody);'),
        code.replace('-- (decision)', '-- (1,2) -- (decision)'),
        code.replace('thick,', 'thick, scale=2,'),
        code.replace('Start};', 'Start}'),
      ]) {
        const found = find(changed)
        expect(found?.status, changed).to.equal('changed')
        expect(found?.to).to.equal(changed.length)
      }
      const other =
        '\\begin{tikzpicture}\n  \\node (a) {x};\n\\end{tikzpicture}'
      expect(find(other)?.status).to.equal('foreign')
      expect(readPicture(other)).to.be.null
      expect(readPicture('\\begin{tikzpicture}[]\\end{tikzpicture}')).to.be.null
    })

    it('ignores pictures in comments and unfinished ones', function () {
      const code = flowchartCode(small, 'bare', PAGE)!
      expect(find(code.replace(/^/gm, '% '))).to.be.null
      expect(find(code.replace('\\end{tikzpicture}', ''))).to.be.null
    })
  })

  it('offers a figure label that is free', function () {
    expect(freeFigureLabel('')).to.equal('fig:flowchart')
    expect(
      freeFigureLabel('\\label{fig:flowchart} \\label{fig:flowchart-2}')
    ).to.equal('fig:flowchart-3')
  })
})
