import { expect } from 'chai'
import { Text } from '@codemirror/state'
import { findValidPosition } from '@/features/source-editor/utils/position'

describe('findValidPosition', function () {
  const doc = Text.of(['first', 'second', 'third'])

  it('clamps a negative column to the start of the requested line', function () {
    expect(findValidPosition(doc, 1, -3)).to.equal(0)
    expect(findValidPosition(doc, 2, -3)).to.equal(doc.line(2).from)
    expect(findValidPosition(doc, 3, -1)).to.equal(doc.line(3).from)
  })

  it('clamps out-of-range lines and columns past end of line', function () {
    expect(findValidPosition(doc, 0, 2)).to.equal(0)
    expect(findValidPosition(doc, 9, 2)).to.equal(doc.length)
    expect(findValidPosition(doc, 2, 99)).to.equal(doc.line(2).to)
    expect(findValidPosition(doc, 2, 4)).to.equal(doc.line(2).from + 4)
  })
})
