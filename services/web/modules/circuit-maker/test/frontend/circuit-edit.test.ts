import { expect } from 'chai'
import {
  isLine,
  LineKind,
  LinePart,
  Part,
  pinsOf,
} from '../../frontend/js/circuit-model'
import {
  AREA,
  isConnected,
  moveEnd,
  movePart,
  newLine,
  newNode,
  nextLabel,
  nextName,
  nextQuantity,
  partAt,
  putPart,
  rotatePart,
  snap,
  step,
  swapEnds,
} from '../../frontend/js/circuit-edit'
import { useHistory } from '../../frontend/js/use-history'
import { act, renderHook } from '@testing-library/react'

const add = (
  parts: Part[],
  kind: LineKind,
  [ax, ay, bx, by]: number[]
): Part[] =>
  putPart(parts, newLine(kind, { x: ax, y: ay }, { x: bx, y: by }, parts))
const ends = (parts: Part[], kind: LineKind = 'wire') =>
  parts
    .filter((part): part is LinePart => part.kind === kind)
    .map(({ a, b }) => [a.x, a.y, b.x, b.y])

describe('circuit editing', function () {
  it('gives the first free name', function () {
    expect(nextName('R', [])).to.equal('R_1')
    expect(nextName('R', ['R_1', 'R_3', 'C_2'])).to.equal('R_2')
    expect(nextName('R', ['R_{1}', 'R_2'])).to.equal('R_3')
    expect(
      nextName(
        'R',
        Array.from({ length: 9 }, (_, i) => `R_${i + 1}`)
      )
    ).to.equal('R_{10}')
    expect(nextLabel('wire', [])).to.equal('')
    const parts = add([], 'resistor', [0, 0, 2, 0])
    expect(nextLabel('resistor', parts)).to.equal('R_2')
    expect(nextLabel('capacitor', parts)).to.equal('C_1')
    expect(nextQuantity('i', parts)).to.equal('i_1')
  })

  it('makes a part long enough for its symbol', function () {
    const end = (kind: LineKind, x: number, y: number) =>
      newLine(kind, { x: 5, y: 5 }, { x, y }, []).b
    expect(end('resistor', 6, 5)).to.deep.equal({ x: 7, y: 5 })
    expect(end('resistor', 5, 4)).to.deep.equal({ x: 5, y: 3 })
    expect(end('resistor', 6, 6)).to.deep.equal({ x: 6, y: 6 })
    expect(end('wire', 6, 5)).to.deep.equal({ x: 6, y: 5 })
    // not over the border
    expect(newLine('lamp', { x: 0, y: 0 }, { x: 1, y: 0 }, []).b).to.deep.equal(
      { x: 2, y: 0 }
    )
    expect(
      newLine('lamp', { x: AREA.width - 1, y: 0 }, { x: AREA.width, y: 0 }, [])
        .b
    ).to.deep.equal({ x: AREA.width - 3, y: 0 })
  })

  it('shows the direction of a source with an IEC symbol', function () {
    const from = { x: 0, y: 0 }
    const to = { x: 2, y: 0 }
    const arrow = { text: '', reversed: false }
    expect(
      newLine('voltage-source', from, to, [], 'european').voltage
    ).to.deep.equal(arrow)
    expect(
      newLine('current-source', from, to, [], 'european').current
    ).to.deep.equal(arrow)
    expect(newLine('voltage-source', from, to, []).voltage).to.equal(null)
    expect(newLine('resistor', from, to, [], 'european').voltage).to.equal(null)
  })

  it('cuts the wire under a new part', function () {
    const wire = add([], 'wire', [0, 0, 6, 0])
    expect(ends(add(wire, 'resistor', [2, 0, 4, 0]))).to.deep.equal([
      [0, 0, 2, 0],
      [4, 0, 6, 0],
    ])
    expect(ends(add(wire, 'resistor', [2, 0, 0, 0]))).to.deep.equal([
      [2, 0, 6, 0],
    ])
    expect(ends(add(wire, 'resistor', [0, 0, 6, 0]))).to.deep.equal([])
    expect(ends(add(wire, 'resistor', [2, 0, 2, 2]))).to.deep.equal([
      [0, 0, 6, 0],
    ])
  })

  it('takes a wire around the symbols on its way', function () {
    const part = add([], 'resistor', [2, 0, 4, 0])
    expect(ends(add(part, 'wire', [6, 0, 0, 0]))).to.deep.equal([
      [6, 0, 4, 0],
      [2, 0, 0, 0],
    ])
  })

  it('makes one wire of wires that lie on each other', function () {
    const wire = add([], 'wire', [0, 0, 3, 0])
    expect(ends(add(wire, 'wire', [5, 0, 1, 0]))).to.deep.equal([[5, 0, 0, 0]])
    expect(ends(add(wire, 'wire', [1, 0, 2, 0]))).to.deep.equal([[0, 0, 3, 0]])
    // end to end they stay two, for a part between them
    expect(ends(add(wire, 'wire', [3, 0, 5, 0]))).to.have.length(2)
  })

  it('gives every part a number of its own', function () {
    let parts = add([], 'wire', [0, 0, 9, 0])
    parts = add(parts, 'resistor', [2, 0, 4, 0])
    parts = add(parts, 'lamp', [5, 0, 7, 0])
    const ids = parts.map(({ id }) => id)
    expect(new Set(ids).size).to.equal(ids.length)
  })

  it('puts a part in place of one with the same ends', function () {
    const parts = add([], 'resistor', [0, 0, 2, 0])
    const next = add(parts, 'capacitor', [2, 0, 0, 0])
    expect(next.map(({ kind }) => kind)).to.deep.equal(['capacitor'])
  })

  it('snaps to the grid, and to the rows that parts use', function () {
    expect(snap({ x: 1.4, y: 2.6 }, [])).to.deep.equal({ x: 1, y: 3 })
    expect(snap({ x: -3, y: 99 }, [])).to.deep.equal({ x: 0, y: AREA.height })
    const parts = [newNode('op-amp', { x: 2, y: 3 }, [])]
    // the output is halfway between the inputs
    expect(pinsOf(parts[0]).map(({ x, y }) => [x, y])).to.deep.equal([
      [2, 3],
      [2, 2],
      [5, 2.5],
    ])
    expect(snap({ x: 5.1, y: 2.55 }, parts)).to.deep.equal({ x: 5, y: 2.5 })
    expect(step({ x: 5, y: 2 }, 0, 1, parts)).to.deep.equal({ x: 5, y: 2.5 })
    expect(step({ x: 5, y: 2.5 }, 0, 1, parts)).to.deep.equal({ x: 5, y: 3 })
    expect(step({ x: 5, y: 2.5 }, 0, -1, parts)).to.deep.equal({ x: 5, y: 2 })
    expect(step({ x: 0, y: 0 }, -1, 0, parts)).to.deep.equal({ x: 0, y: 0 })
  })

  it('moves, turns and swaps parts', function () {
    const part = newLine('diode', { x: 5, y: 5 }, { x: 7, y: 5 }, [])
    const moved = movePart(part, -9, 1)
    expect(isLine(moved) && [moved.a, moved.b]).to.deep.equal([
      { x: 0, y: 6 },
      { x: 2, y: 6 },
    ])
    const turned = rotatePart(part)
    expect(isLine(turned) && turned.b).to.deep.equal({ x: 5, y: 7 })
    let around: Part = part
    for (let i = 0; i < 4; i++) around = rotatePart(around)
    expect(around).to.deep.equal(part)
    expect(swapEnds(swapEnds(part))).to.deep.equal(part)
    expect(swapEnds(part).side).to.equal('right')
    expect(moveEnd(part, 'b', { x: 6, y: 5 })).to.equal(null)
    expect(moveEnd(part, 'b', { x: 6, y: 6 })?.b).to.deep.equal({ x: 6, y: 6 })
  })

  it('turns a transistor around its base', function () {
    const part = newNode('npn', { x: 5, y: 5 }, [])
    for (const kind of ['npn', 'op-amp'] as const) {
      let turned: Part = newNode(kind, { x: 5, y: 5 }, [])
      for (let i = 0; i < 4; i++) {
        const [first] = pinsOf(turned)
        expect([first.x, first.y]).to.deep.equal([5, 5])
        turned = rotatePart(turned)
      }
    }
    expect(part.at).to.deep.equal({ x: 6, y: 5 })
  })

  it('finds the part under the pointer', function () {
    let parts = add([], 'resistor', [0, 0, 2, 0])
    parts = add(parts, 'wire', [2, 0, 2, 2])
    parts = putPart(parts, newNode('terminal', { x: 2, y: 2 }, parts))
    expect(partAt({ x: 1, y: 0.2 }, parts)?.kind).to.equal('resistor')
    expect(partAt({ x: 2.1, y: 1 }, parts)?.kind).to.equal('wire')
    expect(partAt({ x: 2, y: 2.1 }, parts)?.kind).to.equal('terminal')
    expect(partAt({ x: 5, y: 5 }, parts)).to.equal(null)
    expect(isConnected({ x: 2, y: 1 }, parts)).to.equal(true)
    expect(isConnected({ x: 1, y: 0 }, parts)).to.equal(false)
  })

  it('takes changes back, with typed letters as one', function () {
    const { result } = renderHook(() => useHistory(() => ''))
    act(() => result.current.change(text => `${text}a`, 'typing'))
    act(() => result.current.change(text => `${text}b`, 'typing'))
    act(() => result.current.change(text => `${text}c`))
    expect(result.current.now).to.equal('abc')
    act(() => result.current.undo())
    expect(result.current.now).to.equal('ab')
    act(() => result.current.undo())
    expect(result.current.now).to.equal('')
    expect(result.current.canUndo).to.equal(false)
    act(() => result.current.redo())
    expect(result.current.now).to.equal('ab')
    act(() => result.current.change(text => `${text}!`))
    expect(result.current.canRedo).to.equal(false)
  })
})
