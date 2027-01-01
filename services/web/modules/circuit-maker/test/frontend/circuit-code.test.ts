import { expect } from 'chai'
import {
  Circuit,
  isLine,
  LineKind,
  LinePart,
  LINE_SPECS,
  NodeKind,
  NodePart,
  NODE_SPECS,
  Part,
  PLACES,
} from '../../frontend/js/circuit-model'
import {
  circuitCode,
  circuitProblem,
  findAgain,
  findCircuit,
  Frame,
  indentLike,
  joinParts,
  readPicture,
} from '../../frontend/js/circuit-code'
import { STARTERS } from '../../frontend/js/circuit-starters'

const line = (
  kind: LineKind,
  [ax, ay, bx, by]: number[],
  details: Partial<LinePart> = {}
): LinePart => ({
  id: 1,
  kind,
  a: { x: ax, y: ay },
  b: { x: bx, y: by },
  label: '',
  value: '',
  side: 'left',
  voltage: null,
  current: null,
  ...details,
})
const node = (
  kind: NodeKind,
  x: number,
  y: number,
  details: Partial<NodePart> = {}
): NodePart => ({
  id: 1,
  kind,
  at: { x, y },
  rotation: 0,
  flip: false,
  label: '',
  place: 'above',
  ...details,
})
const circuit = (parts: Part[], more: Partial<Circuit> = {}): Circuit => ({
  parts: parts.map((part, i) => ({ ...part, id: i + 1 })),
  style: 'american',
  dots: true,
  ...more,
})
const KEPT: Frame = { type: 'kept' }
const inside = (parts: Part[], more?: Partial<Circuit>) =>
  circuitCode(circuit(parts, more), KEPT)
    .split('\n')
    .slice(1, -1)
    .map(line => line.trim())
    .join(' ')

// always the same numbers, so that a failure can be repeated
function randomNumbers(seed: number) {
  let state = seed
  return (below: number) => {
    state = (state * 1103515245 + 12345) % 2147483648
    return Math.floor((state / 2147483648) * below)
  }
}

function randomCircuit(seed: number): Circuit {
  const next = randomNumbers(seed)
  const kinds = Object.keys(LINE_SPECS) as LineKind[]
  const nodeKinds = Object.keys(NODE_SPECS) as NodeKind[]
  const labels = ['', 'R_1', 'V_{in}', 'Load', 'x, y', '100%', 'a = b', '[k]']
  const values = [
    '',
    '10 k\\Omega',
    '4.7 uF',
    '1N4148',
    '3',
    '2 \\times 10^{-3} A',
  ]
  const quantity = (letter: string) =>
    next(4) === 0
      ? { text: next(5) ? `${letter}_${next(9)}` : '', reversed: next(2) === 0 }
      : null
  const parts: Part[] = []
  for (let i = 0; i < 2 + next(9); i++) {
    const kind = next(3) ? kinds[next(kinds.length)] : 'wire'
    const a = { x: next(5), y: next(4) }
    const b = { x: next(5), y: next(4) }
    if (a.x === b.x && a.y === b.y) continue
    const isWire = kind === 'wire'
    parts.push(
      line(kind, [a.x, a.y, b.x, b.y], {
        label: isWire ? '' : labels[next(labels.length)],
        value: isWire ? '' : values[next(values.length)],
        side: next(2) && !isWire ? 'right' : 'left',
        voltage: LINE_SPECS[kind].voltage ? quantity('v') : null,
        current: quantity('i'),
      })
    )
  }
  for (let i = 0; i < next(5); i++) {
    const kind = nodeKinds[next(nodeKinds.length)]
    const half = kind === 'op-amp' ? 0.5 : 0
    parts.push(
      node(kind, next(5) + half, next(4) + half, {
        rotation: kind === 'dot' || kind === 'terminal' ? 0 : 90 * next(4),
        flip: NODE_SPECS[kind].pins.length > 1 && next(2) === 0,
        label: kind === 'ground' ? '' : labels[next(labels.length)],
        place: PLACES[next(PLACES.length)],
      })
    )
  }
  return circuit(parts.length ? parts : [line('resistor', [0, 0, 2, 0])], {
    style: next(2) ? 'american' : 'european',
    dots: next(2) === 0,
  })
}

describe('circuit code', function () {
  it('writes a resistor with its name and value', function () {
    expect(
      circuitCode(
        circuit([
          line('resistor', [4, 7, 6, 7], {
            label: 'R_1',
            value: '10 k\\Omega',
          }),
        ]),
        { type: 'center' }
      )
    ).to.equal(
      [
        '\\begin{center}',
        '    \\begin{circuitikz}[american]',
        '        \\draw (0,0) to[R, l=$R_1$, a=$10\\,\\mathrm{k}\\Omega$] (2,0);',
        '    \\end{circuitikz}',
        '\\end{center}',
      ].join('\n')
    )
  })

  it('writes a figure with a caption and a label', function () {
    const code = circuitCode(circuit([line('lamp', [0, 0, 2, 0])]), {
      type: 'figure',
      caption: 'A lamp at 50% with $V_1$',
      label: 'lamp',
      placement: 'htbp',
    })
    expect(code).to.equal(
      [
        '\\begin{figure}[htbp]',
        '    \\centering',
        '    \\begin{circuitikz}[american]',
        '        \\draw (0,0) to[lamp] (2,0);',
        '    \\end{circuitikz}',
        '    \\caption{A lamp at 50\\% with $V_1$}',
        '    \\label{fig:lamp}',
        '\\end{figure}',
      ].join('\n')
    )
  })

  it('joins parts that follow each other into one path', function () {
    expect(
      inside([
        line('resistor', [0, 2, 2, 2], { label: 'R' }),
        line('wire', [0, 0, 2, 0]),
        // drawn the other way round, which makes no difference to it
        line('capacitor', [2, 0, 2, 2], { label: 'C' }),
      ])
    ).to.equal('\\draw (0,2) to[R, l=$R$] (2,2) to[C, l_=$C$] (2,0) -- (0,0);')
  })

  it('never draws a source or a diode from its other end', function () {
    const parts = [
      line('wire', [0, 0, 2, 0]),
      line('diode', [4, 0, 2, 0]),
      line('battery', [0, 2, 0, 0]),
    ]
    for (const path of joinParts(parts)) {
      for (const part of path) {
        if (part.kind === 'wire') continue
        const before = parts.find(({ kind }) => kind === part.kind)!
        expect(part).to.deep.equal(before)
      }
    }
    expect(inside(parts)).to.equal(
      '\\draw (0,2) to[battery1] (0,0) -- (2,0); \\draw (4,0) to[D] (2,0);'
    )
  })

  it('puts dots where three wires meet, also in the middle of one', function () {
    const parts = [
      line('wire', [0, 0, 4, 0]),
      line('resistor', [2, 0, 2, 2]),
      line('wire', [2, 2, 4, 2]),
    ]
    expect(inside(parts)).to.include('\\draw (2,0) node[circ]{};')
    expect(inside(parts, { dots: false })).to.not.include('circ')
  })

  it('draws no dot where wires only cross, or under a terminal', function () {
    expect(
      inside([line('wire', [0, 1, 2, 1]), line('wire', [1, 0, 1, 2])])
    ).to.not.include('circ')
    expect(
      inside([
        line('wire', [0, 0, 1, 0]),
        line('wire', [1, 0, 2, 0]),
        line('wire', [1, 0, 1, 1]),
        node('terminal', 1, 0),
      ])
    ).to.not.include('node[circ]')
  })

  it('writes labels on the right, voltages and currents', function () {
    expect(
      inside([
        line('resistor', [0, 0, 2, 0], {
          label: 'R_1',
          value: '5 \\Omega',
          side: 'right',
          voltage: { text: 'v_1', reversed: false },
          current: { text: 'i_1', reversed: true },
        }),
      ])
    ).to.equal(
      '\\draw (0,0) to[R, l_={$R_1 = 5\\,\\Omega$}, v^=$v_1$, i_<=$i_1$] (2,0);'
    )
    // the usual directions are others for a source
    expect(
      inside([
        line('battery', [0, 0, 2, 0], {
          voltage: { text: 'V', reversed: false },
          current: { text: '', reversed: false },
        }),
      ])
    ).to.equal('\\draw (0,0) to[battery1, v_=$V$, i^>=~] (2,0);')
  })

  it('names op-amps and transistors and connects them to the grid', function () {
    expect(
      inside([
        node('op-amp', 1.5, 0.5, { label: 'U_1' }),
        node('npn', 5, 1, { rotation: 90, flip: true, label: 'Q_1' }),
      ])
    ).to.equal(
      '\\node[op amp, scale=1.02] (U1) at (1.5,0.5) {}; ' +
        '\\node at (U1) {$U_1$}; ' +
        '\\draw (U1.-) -- (0,1) (U1.+) -- (0,0) (U1.out) -- (3,0.5); ' +
        '\\node[npn, rotate=90, yscale=-1] (Q1) at (5,1) {}; ' +
        '\\node[above] at (Q1) {$Q_1$}; ' +
        '\\draw (Q1.B) -- (5,0) (Q1.C) -- (6,1) (Q1.E) -- (4,1);'
    )
  })

  it('keeps its lines short', function () {
    for (let seed = 1; seed < 80; seed++) {
      for (const line of circuitCode(randomCircuit(seed), KEPT).split('\n')) {
        // one part with everything on it can be longer
        if (line.match(/to\[|node/g)?.length !== 1) {
          expect(line.length).to.be.below(125)
        }
      }
    }
  })

  it('sees what can not be written', function () {
    expect(circuitProblem(circuit([]))).to.equal('empty')
    const labelled = (label: string) =>
      circuitProblem(circuit([line('resistor', [0, 0, 2, 0], { label })]))
    expect(labelled('R_{1')).to.equal('text')
    expect(labelled('\\\\')).to.equal('text')
    expect(labelled('\\input{x}')).to.equal('text')
    expect(labelled('\u0915')).to.equal('text')
    expect(labelled('R_1')).to.equal(null)
    expect(labelled('\u03c9_0 \u03a9')).to.equal(null)
  })

  describe('reading it back', function () {
    it('reads what it wrote, and writes the same again', function () {
      for (let seed = 1; seed < 1500; seed++) {
        const code = circuitCode(randomCircuit(seed), KEPT)
        const again = readPicture(code)
        expect(again, code).to.not.equal(null)
        expect(circuitCode(again!, KEPT)).to.equal(code)
      }
    })

    it('reads every example', function () {
      for (const { parts, name } of STARTERS) {
        const code = circuitCode(circuit(parts), KEPT)
        const again = readPicture(code)!
        expect(again.parts, name).to.have.length(parts.length)
        expect(again.dots).to.equal(true)
      }
    })

    it('gives back names, values and arrows', function () {
      const part = line('capacitor', [0, 0, 0, 2], {
        label: 'C_1',
        value: '10 nF',
        side: 'right',
        voltage: { text: 'v_C', reversed: true },
        current: { text: 'i_C', reversed: false },
      })
      expect(
        readPicture(circuitCode(circuit([part]), KEPT))!.parts
      ).to.deep.equal([part])
    })

    it('accepts other spaces, another name and another place', function () {
      const read = readPicture(
        '\\begin{circuitikz}[american]\n\\draw (1,1)  to[R,l=$R_9$]\n (3, 1);\\end{circuitikz}'
      )!
      const [part] = read.parts
      expect(isLine(part) && part.a).to.deep.equal({ x: 1, y: 1 })
      expect(part.label).to.equal('R_9')
    })

    for (const [what, body] of [
      ['a color', '\\draw[red] (0,0) to[R] (2,0);'],
      ['an unknown part', '\\draw (0,0) to[thyristor] (2,0);'],
      ['an unknown option', '\\draw (0,0) to[R, l=$R$, color=red] (2,0);'],
      ['relative coordinates', '\\draw (0,0) to[R] ++(2,0);'],
      ['a comment', '\\draw (0,0) to[R] (2,0); % mine'],
      ['a loop', '\\foreach \\i in {1,2} {\\draw (\\i,0) to[R] (3,3);}'],
      ['a missing dot', '\\draw (0,0) -- (1,0); \\draw (2,0'],
      ['another lead', '\\node[npn] (Q1) at (1,1) {}; \\draw (Q1.B) -- (9,1);'],
      ['nothing', ''],
    ]) {
      it(`refuses ${what}`, function () {
        expect(
          readPicture(
            `\\begin{circuitikz}[american]\n${body}\n\\end{circuitikz}`
          )
        ).to.equal(null)
      })
    }
  })

  describe('finding it in a document', function () {
    const parts = [line('resistor', [0, 0, 2, 0], { label: 'R_1' })]
    const figure: Frame = {
      type: 'figure',
      caption: 'Half & {half}: 50% of $x_1$',
      label: 'half',
      placement: 'H',
    }

    it('finds the circuit with its figure from any place in it', function () {
      const code = circuitCode(circuit(parts), figure)
      const doc = `Before\n${code}\nAfter`
      for (let at = 7; at <= 7 + code.length; at++) {
        const found = findCircuit(doc, at)!
        expect(doc.slice(found.from, found.to)).to.equal(code)
        expect(found.frame).to.deep.equal(figure)
        expect(found.circuit?.parts).to.have.length(1)
      }
      expect(findCircuit(doc, 3)).to.equal(null)
      expect(findCircuit(doc, doc.length)).to.equal(null)
    })

    it('leaves a figure that somebody changed as it is', function () {
      const picture = circuitCode(circuit(parts), KEPT)
      for (const [before, after] of [
        [
          '\\begin{figure}\n\\centering\n',
          '\n\\caption{See \\cite{x}}\n\\end{figure}',
        ],
        ['\\begin{minipage}{5cm}\n', '\n\\end{minipage}'],
        ['', ''],
      ]) {
        const doc = before + picture + after
        const found = findCircuit(doc, before.length + 5)!
        expect(found.frame).to.deep.equal(KEPT)
        expect(doc.slice(found.from, found.to)).to.equal(picture)
        expect(found.circuit).to.not.equal(null)
      }
    })

    it('says when it can not read the circuit, and ignores comments', function () {
      const doc =
        '\\begin{circuitikz}\\draw (0,0) to[R] (1,1);\\end{circuitikz}'
      expect(findCircuit(doc, 5)!.circuit).to.equal(null)
      expect(findCircuit(`% ${doc}`, 5)).to.equal(null)
    })

    it('finds the circuit again after other changes', function () {
      const code = circuitCode(circuit(parts), figure)
      const found = findCircuit(code, 5)!
      expect(findAgain(`More\n${code}`, found)).to.deep.equal({
        from: 5,
        to: 5 + code.length,
      })
      expect(findAgain('Gone', found)).to.equal(null)
      // two of them: nobody knows which one it was
      expect(findAgain(`x${code}${code}`, found)).to.equal(null)
    })

    it('moves the lines in like the first one', function () {
      expect(indentLike('a\n  X', 4, 'b\nc')).to.equal('b\n  c')
    })

    it('keeps a word value with a voltage arrow free of \\text and readable', function () {
      const withVoltage = circuit([
        line('resistor', [0, 0, 2, 0], {
          label: 'LM741',
          value: '1N4148',
          voltage: { text: 'V_1', reversed: false },
        }),
      ])
      const code = circuitCode(withVoltage, KEPT)
      expect(code).to.not.include('\\text{')
      expect(readPicture(code)).to.not.equal(null)
    })

    it('reads back captions containing a dollar sign or escaped ampersand', function () {
      for (const caption of ['Price $5', 'A \\& B', 'Price \\$5']) {
        const fig: Frame = {
          type: 'figure',
          caption,
          label: 'price',
          placement: 'htbp',
        }
        const code = circuitCode(circuit(parts), fig)
        const found = findCircuit(code, code.indexOf('to[R'))!
        expect(found.frame, caption).to.deep.equal(fig)
      }
    })
  })
})
