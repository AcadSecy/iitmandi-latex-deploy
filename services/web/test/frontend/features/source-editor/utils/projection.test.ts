import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import {
  getUpdatedProjection,
  ProjectionItem,
  ProjectionStatus,
  updatePosition,
} from '../../../../../frontend/js/features/source-editor/utils/tree-operations/projection'
import { LaTeXLanguage } from '../../../../../frontend/js/features/source-editor/languages/latex/latex-language'
import { enterNode as enterOutlineNode } from '../../../../../frontend/js/features/source-editor/utils/tree-operations/outline'
import { ensureSyntaxTree } from '@codemirror/language'

class TestItem extends ProjectionItem {}

const itemAt = (
  from: number,
  to: number,
  line: number,
  toLine: number
): TestItem => Object.assign(new TestItem(), { from, to, line, toLine })

describe('updatePosition', function () {
  it('returns the same instance when positions and lines are unchanged', function () {
    const state = EditorState.create({ doc: 'first line\nsecond line' })
    const tr = state.update({ changes: { from: 0, to: 0, insert: '' } })
    const item = itemAt(11, 22, 2, 2)
    expect(updatePosition(item, tr)).to.equal(item)
  })

  it('refreshes both line and toLine after an upstream insert adds lines', function () {
    const state = EditorState.create({ doc: 'first line\nsecond line' })
    const tr = state.update({
      changes: { from: 0, to: 0, insert: 'top\nmiddle\n' },
    })
    // Item originally covered "second line" (lines 2..2) at offsets 11..22.
    const item = itemAt(11, 22, 2, 2)
    const updated = updatePosition(item, tr)
    expect(updated).to.not.equal(item)
    expect(updated.from).to.equal(22)
    expect(updated.to).to.equal(33)
    expect(updated.line).to.equal(4)
    expect(updated.toLine).to.equal(4)
  })

  it('refreshes line and toLine independently for multi-line items', function () {
    const state = EditorState.create({
      doc: 'a\nbb\nccc\ndddd\neeeee',
    })
    // Item covers "bb\nccc" at offsets 2..8, on lines 2..3.
    const item = itemAt(2, 8, 2, 3)
    const tr = state.update({
      changes: { from: 0, to: 0, insert: 'X\n' },
    })
    const updated = updatePosition(item, tr)
    expect(updated.from).to.equal(4)
    expect(updated.to).to.equal(10)
    expect(updated.line).to.equal(3)
    expect(updated.toLine).to.equal(4)
  })
})

describe('getUpdatedProjection', function () {
  it('reuses items before a single edit and shifts later items accurately', function () {
    const doc = [
      '\\section{One}',
      'alpha beta',
      '\\section{Two}',
      'gamma delta',
      '\\section{Three}',
    ].join('\n')
    const state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
    ensureSyntaxTree(state, state.doc.length, 5000)
    const initial = getUpdatedProjection(
      state,
      0,
      state.doc.length,
      0,
      state.doc.length,
      true,
      enterOutlineNode
    )
    expect(initial.status).to.equal(ProjectionStatus.Complete)
    expect(initial.items).to.have.length(3)

    const insertPos = doc.indexOf('alpha')
    const tr = state.update({
      changes: { from: insertPos, to: insertPos, insert: 'NEW\nLINE\n' },
    })
    ensureSyntaxTree(tr.state, tr.state.doc.length, 5000)
    const next = getUpdatedProjection(
      tr.state,
      insertPos,
      insertPos,
      insertPos,
      insertPos + 9,
      false,
      enterOutlineNode,
      tr,
      initial
    )
    expect(next.items).to.have.length(3)
    expect(next.items[0]).to.equal(initial.items[0])
    expect(next.items[1]).to.deep.include({
      title: 'Two',
      from: initial.items[1].from + 9,
      to: initial.items[1].to + 9,
      line: 5,
      toLine: 5,
    })
    expect(next.items[2]).to.deep.include({
      title: 'Three',
      from: initial.items[2].from + 9,
      to: initial.items[2].to + 9,
      line: 7,
      toLine: 7,
    })
  })

  it('recomputes items when a caller passes a narrower fromA than transaction.changes', function () {
    const doc = 'hdr\n\\section{One}\nalpha\n\\section{Two}\nbeta\n'
    const state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
    ensureSyntaxTree(state, state.doc.length, 5000)
    const initial = getUpdatedProjection(
      state,
      0,
      state.doc.length,
      0,
      state.doc.length,
      true,
      enterOutlineNode
    )
    const tr = state.update({ changes: { from: 0, to: 0, insert: 'PRE\n' } })
    ensureSyntaxTree(tr.state, tr.state.doc.length, 5000)
    const narrowFrom = doc.indexOf('\\section{Two}')
    const next = getUpdatedProjection(
      tr.state,
      narrowFrom,
      narrowFrom,
      narrowFrom + 4,
      narrowFrom + 4,
      false,
      enterOutlineNode,
      tr,
      initial
    )
    expect(next.items.map(i => [i.title, i.from, i.line])).to.deep.equal([
      ['One', 8, 3],
      ['Two', initial.items[1].from + 4, 5],
    ])
  })

  it('matches the original projection update logic across randomized single and multi-range edits', function () {
    let doc = [
      '\\section{परिचय}',
      'हिन्दी पाठ 😀',
      '\\section{Alpha}',
      'line two',
      '\\subsection{Beta ' + 'z'.repeat(150) + '}',
      '\\section{Gamma}',
      'end line',
    ].join('\n')
    let state = EditorState.create({ doc, extensions: [LaTeXLanguage] })
    ensureSyntaxTree(state, state.doc.length, 5000)
    let proj = getUpdatedProjection(
      state,
      0,
      state.doc.length,
      0,
      state.doc.length,
      true,
      enterOutlineNode
    )
    const referenceUpdate = (
      prev: typeof proj,
      tr: ReturnType<typeof state.update>,
      fromA: number,
      toA: number,
      fromB: number,
      toB: number
    ) => {
      const kept = prev.items
        .filter(item => item.to < fromA || item.from > toA)
        .map(item => updatePosition(item, tr))
      ensureSyntaxTree(tr.state, tr.state.doc.length, 5000)!.iterate({
        from: fromB,
        to: toB,
        enter(node) {
          return enterOutlineNode(
            tr.state,
            node,
            kept,
            n => !(n.to < fromB || n.from > toB)
          )
        },
      })
      return kept.sort((a, b) => a.from - b.from)
    }
    let seed = 0xabcdef01
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const inserts = [
      '',
      'x',
      '\n',
      'हिन्दी ',
      '😁',
      '\n\\section{नया}\n',
      'abc\ndef',
    ]

    for (let step = 0; step < 50; step++) {
      const len = state.doc.length
      let changes: Array<{ from: number; to: number; insert: string }>
      if (step === 25) {
        changes = [{ from: 0, to: len, insert: '' }]
      } else if (nextRand() < 0.3 && len >= 6) {
        const a = Math.floor(nextRand() * Math.floor(len / 3))
        const b = a + Math.floor(nextRand() * 5)
        const c = b + 1 + Math.floor(nextRand() * Math.floor((len - b) / 2))
        const d = Math.min(len, c + Math.floor(nextRand() * 5))
        changes = [
          {
            from: a,
            to: b,
            insert: inserts[Math.floor(nextRand() * inserts.length)],
          },
          {
            from: c,
            to: d,
            insert: inserts[Math.floor(nextRand() * inserts.length)],
          },
        ]
      } else {
        const from = Math.floor(nextRand() * (len + 1))
        const to = Math.min(len, from + Math.floor(nextRand() * 12))
        changes = [
          {
            from,
            to,
            insert: inserts[Math.floor(nextRand() * inserts.length)],
          },
        ]
      }
      const tr = state.update({ changes })
      ensureSyntaxTree(tr.state, tr.state.doc.length, 5000)
      let fromA = Number.MAX_VALUE
      let toA = 0
      let fromB = Number.MAX_VALUE
      let toB = 0
      tr.changes.iterChangedRanges((cFromA, cToA, cFromB, cToB) => {
        fromA = Math.min(fromA, cFromA)
        toA = Math.max(toA, cToA)
        fromB = Math.min(fromB, cFromB)
        toB = Math.max(toB, cToB)
      })
      if (fromA === Number.MAX_VALUE) {
        state = tr.state
        continue
      }
      const expected = referenceUpdate(proj, tr, fromA, toA, fromB, toB)
      proj = getUpdatedProjection(
        tr.state,
        fromA,
        toA,
        fromB,
        toB,
        false,
        enterOutlineNode,
        tr,
        proj
      )
      const shape = (items: ProjectionItem[]) =>
        items.map(i => [i.from, i.to, i.line, i.toLine, (i as any).title])
      expect(shape(proj.items), `step ${step}`).to.deep.equal(shape(expected))
      state = tr.state
    }
  })
})
