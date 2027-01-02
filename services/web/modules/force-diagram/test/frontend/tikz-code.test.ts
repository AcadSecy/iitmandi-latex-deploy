import { expect } from 'chai'
import { Item } from '../../frontend/js/model'
import {
  neededLibraries,
  pictureCode,
  pictureProblem,
  pictureStatements,
  writeCode,
} from '../../frontend/js/tikz-code'
import { findPicture, readPicture } from '../../frontend/js/read-code'
import { pictureInsertion } from '../../frontend/js/insertion'
import { STARTERS } from '../../frontend/js/starters'
import { block, force, link, pulley, slope } from './helpers'

const KEPT = { type: 'kept' } as const
const statementsOf = (...items: Item[]) => pictureStatements(items)

// one of everything, with unusual settings
const EVERYTHING: Item[] = [
  { id: 1, kind: 'floor', at: { x: 0, y: 1 }, length: 9, solid: 'left' },
  { id: 2, kind: 'ceiling', at: { x: 0, y: 9 }, length: 9, solid: 'left' },
  { id: 3, kind: 'wall', at: { x: 0, y: 1 }, length: 8, solid: 'left' },
  { id: 4, kind: 'wall', at: { x: 9, y: 1 }, length: 8, solid: 'right' },
  slope({ id: 5, at: { x: 8, y: 1 }, base: 4, angle: 22.5, flip: true }),
  block({ id: 6, at: { x: 2, y: 4 }, angle: 12.5, fill: 'blue', label: 'm_1' }),
  block({
    id: 7,
    kind: 'ball',
    at: { x: 4, y: 4 },
    width: 0.9,
    height: 0.9,
    label: 'm_2',
    place: 'above',
    fill: 'white',
  }),
  pulley({ id: 8, at: { x: 5, y: 7 }, label: 'P' }),
  { id: 9, kind: 'pin', at: { x: 1, y: 2 }, angle: 90 },
  { id: 10, kind: 'roller', at: { x: 2, y: 2 }, angle: 0 },
  link({ x: 1, y: 2 }, { x: 2, y: 2 }, { id: 11, kind: 'rod' }),
  link(
    { of: 7, anchor: 'auto' },
    { of: 6, anchor: 'north' },
    { id: 12, over: 8, label: 'T', side: 'right' }
  ),
  link(
    { x: 0, y: 5 },
    { of: 6, anchor: 'west' },
    { id: 13, kind: 'spring', coils: 3, label: 'k' }
  ),
  link(
    { x: 1, y: 0 },
    { x: 6, y: 0 },
    { id: 14, kind: 'dimension', label: 'L' }
  ),
  link({ x: 1, y: 3 }, { x: 6, y: 5 }, { id: 15, kind: 'dashes' }),
  force({ id: 16, at: { of: 6, anchor: 'center' } }),
  force({
    id: 17,
    at: { of: 7, anchor: 'east' },
    angle: 180,
    into: true,
    label: 'F = 5 N',
    ink: 'green',
    place: 'above',
  }),
  force({ id: 18, at: { x: 1.5, y: 2 }, angle: 33, dashed: true, label: '' }),
  {
    id: 19,
    kind: 'angle',
    at: { x: 4, y: 8 },
    start: 200,
    end: 400,
    radius: 0.7,
    arrow: true,
    label: '\\omega',
  },
  { id: 20, kind: 'dot', at: { x: 4, y: 8 }, label: 'O', place: 'right' },
  {
    id: 21,
    kind: 'text',
    at: { x: 7, y: 7 },
    label: 'Rough 50%',
    place: 'above',
  },
]

describe('force diagram code', function () {
  it('writes the slope, the block and its weight readably', function () {
    expect(
      statementsOf(
        slope(),
        block({ at: { x: 3, y: 2.25 }, angle: 30 }),
        force()
      )
    ).to.deep.equal([
      '\\draw[thick, fill=black!4] (0,0) -- (6,0) -- (6,{6*tan(30)}) -- cycle;',
      '\\draw (0,0) ++(0:1.1) arc[start angle=0, end angle=30, radius=1.1];',
      '\\path (0,0) ++(15:1.45) node {$\\theta$};',
      '\\node[body, minimum width=2cm, minimum height=1cm, rotate=30] (m1) at (3,2.25) {};',
      '\\node[left] at (m1.north west) {$m$};',
      '\\draw[force] (m1.center) -- ++(270:2) node[below] {$mg$};',
    ])
  })

  it('writes a push with its tip on the body', function () {
    expect(
      statementsOf(
        block(),
        force({ at: { of: 1, anchor: 'west' }, angle: 0, into: true })
      )[2]
    ).to.equal(
      '\\draw[force] (m1.west) ++(180:2) node[left] {$mg$} -- (m1.west);'
    )
  })

  it('writes a rope over a pulley with the angles where it touches', function () {
    const lines = statementsOf(
      pulley({ at: { x: 3, y: 5 } }),
      link({ x: 2.5, y: 1 }, { x: 3.5, y: 2 }, { over: 5 })
    )
    expect(lines).to.include(
      '\\draw[rope] (2.5,1) -- (p1.180) arc[start angle=180, end angle=0, radius=0.5] -- (3.5,2);'
    )
  })

  it('keeps the lines short, and the styles to those in use', function () {
    const code = pictureCode(EVERYTHING, { type: 'center' })
    for (const line of code.split('\n')) expect(line.length).to.be.below(130)
    const small = pictureCode([block(), force()], KEPT)
    expect(small).to.not.include('ground')
    expect(small).to.include(
      'force/.style={-Stealth, very thick, red!80!black}'
    )
    expect(neededLibraries(small)).to.deep.equal(['arrows.meta'])
    expect(neededLibraries(code)).to.have.length(3)
  })

  it('reads every example again and writes it the same', function () {
    for (const { name, items } of STARTERS) {
      const code = pictureCode(items, KEPT)
      const again = readPicture(code)
      expect(again, name).to.not.equal(null)
      expect(pictureCode(again!, KEPT), name).to.equal(code)
    }
  })

  it('reads one of everything again', function () {
    const code = writeCode(EVERYTHING, KEPT)
    const again = readPicture(code)
    expect(again).to.have.length(EVERYTHING.length)
    expect(writeCode(again!, KEPT)).to.equal(code)
    const kinds = (items: Item[]) => items.map(({ kind }) => kind).sort()
    expect(kinds(again!)).to.deep.equal(kinds(EVERYTHING))
    const rope = again!.find(item => item.kind === 'rope')
    expect(rope).to.include({ side: 'right', label: 'T' })
    expect(again!.find(item => item.kind === 'spring')).to.include({ coils: 3 })
  })

  it('reads numbers that somebody changed by hand', function () {
    const code = pictureCode([block(), force()], KEPT)
    const changed = code.replace('270:2', '240:3.50').replace('{$mg$}', '{$W$}')
    // the label would go elsewhere for this direction, so its place is kept
    const items = readPicture(changed)!
    expect(items.find(item => item.kind === 'force')).to.include({
      angle: 240,
      length: 3.5,
      label: 'W',
      place: 'below',
    })
  })

  it('leaves alone what it does not know', function () {
    const code = pictureCode([block(), force()], KEPT)
    for (const other of [
      code.replace('\\end{tikzpicture}', '    \\draw (0,0) circle (1);\n$&'),
      code.replace('very thick', 'ultra thick'),
      code.replace('(m1.center)', '(m9.center)'),
      code.replace('{$m$}', '{\\textbf{m}}'),
      '\\begin{tikzpicture}\\end{tikzpicture}',
      '\\begin{tikzpicture}[scale=2]\n\\node at (0,0) {$a$};\n\\end{tikzpicture}',
    ]) {
      expect(readPicture(other), other).to.equal(null)
    }
  })

  it('says what is wrong with a picture', function () {
    expect(pictureProblem([])).to.equal('empty')
    expect(pictureProblem([block({ label: 'm_{' })])).to.equal('text')
    expect(
      pictureProblem([
        pulley(),
        link({ x: 3, y: 3.1 }, { x: 9, y: 0 }, { over: 5 }),
      ])
    ).to.equal('pulley')
    expect(pictureProblem([block()])).to.equal(null)
  })
})

describe('force diagram in a document', function () {
  const apply = (
    doc: string,
    changes: { from: number; to: number; insert: string }[]
  ) =>
    [...changes]
      .sort((p, q) => q.from - p.from)
      .reduce(
        (text, { from, to, insert }) =>
          text.slice(0, from) + insert + text.slice(to),
        doc
      )
  const MAIN =
    '\\documentclass{article}\n\\begin{document}\nText\n\\end{document}\n'
  const code = pictureCode([block(), force()], {
    type: 'figure',
    caption: 'Forces & 50% of $m$',
    label: 'forces',
    placement: 'htbp',
  })

  it('goes on lines of its own, with the packages in the preamble', function () {
    const at = MAIN.indexOf('Text') + 2
    const { changes, cursor } = pictureInsertion(MAIN, at, code, null)
    const text = apply(MAIN, changes)
    expect(text).to.include('\\usepackage{tikz}')
    expect(text).to.include('\\usetikzlibrary{arrows.meta}')
    expect(text).to.include('Te\n\\begin{figure}[htbp]')
    expect(text.slice(0, cursor)).to.match(/\\end\{figure\}$/)
  })

  it('opens the picture at the cursor and replaces it where it is then', function () {
    const doc = apply(MAIN, pictureInsertion(MAIN, 50, code, null).changes)
    const found = findPicture(doc, doc.indexOf('m1.center'))!
    expect(found.items).to.have.length(2)
    expect(found.frame).to.deep.include({
      type: 'figure',
      caption: 'Forces & 50% of $m$',
      label: 'forces',
    })
    // a caption on two lines keeps its words apart in the field
    const wrapped = doc.replace('Forces \\& 50', 'Forces \\&\n50')
    expect(findPicture(wrapped, doc.indexOf('m1.center'))!.frame).to.include({
      caption: 'Forces & 50% of $m$',
    })
    // somebody types above it meanwhile
    const later = doc.replace('\\begin{document}\n', '$&A new line.\n')
    const next = code.replace('270:2', '90:2')
    const after = apply(later, pictureInsertion(later, 0, next, found).changes)
    expect(after).to.equal(later.replace('270:2', '90:2'))
  })

  it('never goes into a picture that it cannot read', function () {
    const other =
      '\\begin{tikzpicture}\n\\draw (0,0) -- (1,1);\n\\end{tikzpicture}'
    const doc = MAIN.replace('Text', other)
    const at = doc.indexOf('(1,1)')
    expect(findPicture(doc, at)?.items).to.equal(null)
    const text = apply(doc, pictureInsertion(doc, at, code, null).changes)
    expect(text).to.include(other)
    expect(text.indexOf('\\begin{figure}')).to.be.above(
      text.indexOf('\\end{tikzpicture}')
    )
  })

  it('does not open a picture in a comment, or with a comment in it', function () {
    const picture = pictureCode([block()], KEPT)
    const commented = picture.replace(/^/gm, '% ')
    expect(findPicture(commented, 20)).to.equal(null)
    const noted = picture.replace('\\node', '% my block\n\\node')
    expect(findPicture(noted, 20)?.items).to.equal(null)
  })

  it('leaves a figure with more in it as it is', function () {
    const picture = pictureCode([block()], KEPT)
    const doc = `\\begin{figure}[t]\n\\centering\n${picture}\n\\caption{\\emph{Mine}}\n\\end{figure}`
    const found = findPicture(doc, doc.indexOf('m1'))!
    expect(found.frame.type).to.equal('kept')
    expect(found.original).to.equal(picture)
  })

  it('works in a file without a preamble', function () {
    const { changes } = pictureInsertion('Chapter\n', 7, code, null)
    expect(changes).to.have.length(1)
  })
})
