import { expect } from 'chai'
import { EditorState, Text, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  changesBetween,
  documentChanges,
  followCell,
  mapCell,
} from '@/features/source-editor/components/table-generator/document-changes'
import { TableData } from '@/features/source-editor/components/table-generator/tabular'

// A table with one row a line and "&" between the cells
function readTable(doc: Text) {
  const rows = []
  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number)
    let from = line.from
    const cells = line.text.split('&').map(content => {
      const cell = { content, from, to: from + content.length }
      from = cell.to + 1
      return cell
    })
    rows.push({ cells, borderTop: 0, borderBottom: 0 })
  }
  return new TableData(rows, [])
}

describe('table cells and the changes of other people', function () {
  let view: EditorView

  beforeEach(function () {
    view = new EditorView({
      state: EditorState.create({
        doc: 'a1&a2\nb1&b2\nc1&c2',
        extensions: documentChanges,
      }),
    })
  })

  afterEach(function () {
    view.destroy()
  })

  const change = (from: number, to: number, insert: string, remote = true) =>
    view.dispatch({
      changes: { from, to, insert },
      annotations: Transaction.remote.of(remote),
    })

  // Where the cell "b2" is after the changes
  const followB2 = (before: Text) => {
    const { doc } = view.state
    const { changes } = changesBetween(view, before, doc)!
    const position = { row: 1, cell: 1 }
    return followCell(position, readTable(before), readTable(doc), changes)
  }

  it('follows a cell when rows are added and deleted', function () {
    const before = view.state.doc
    change(0, 0, 'n1&n2\n')
    expect(followB2(before)).to.deep.equal({ row: 2, cell: 1 })
    change(6, 12, '')
    expect(followB2(before)).to.deep.equal({ row: 1, cell: 1 })
    change(0, 6, '')
    expect(followB2(before)).to.deep.equal({ row: 0, cell: 1 })
  })

  it('follows a cell when a column is added before it', function () {
    const before = view.state.doc
    change(6, 6, 'z&')
    expect(followB2(before)).to.deep.equal({ row: 1, cell: 2 })
  })

  it('follows a cell whose text changes', function () {
    const before = view.state.doc
    change(9, 11, 'new')
    expect(followB2(before)).to.deep.equal({ row: 1, cell: 1 })
  })

  it('gives no cell when its row is deleted', function () {
    const before = view.state.doc
    change(6, 12, '')
    expect(followB2(before)).to.equal(null)
  })

  it('tells the changes of other people from my own', function () {
    const before = view.state.doc
    change(0, 0, 'x')
    const between = view.state.doc
    change(0, 0, 'y', false)
    const { doc } = view.state
    expect(changesBetween(view, before, between)!.isRemote).to.equal(true)
    expect(changesBetween(view, before, doc)!.isRemote).to.equal(false)
    expect(changesBetween(view, doc, doc)!.changes.empty).to.equal(true)
    expect(changesBetween(view, Text.of(['other']), doc)).to.equal(null)
    expect(changesBetween(view, before, Text.of(['other']))).to.equal(null)
  })

  it('keeps an empty cell separate from a column added beside it', function () {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: 'a1&a2\nb1&&b3' },
    })
    const before = view.state.doc
    // insert a column right before the empty middle cell (position 9)
    change(9, 9, 'z&')
    let after = view.state.doc
    let since = changesBetween(view, before, after)!
    expect(mapCell({ from: 9, to: 9 }, since.changes, after)).to.deep.equal({
      from: 11,
      to: 11,
    })
    expect(
      followCell(
        { row: 1, cell: 1 },
        readTable(before),
        readTable(after),
        since.changes,
        after
      )
    ).to.deep.equal({ row: 1, cell: 2 })

    // insert a column right after an empty middle cell
    const beforeAfter = view.state.doc
    change(11, 11, '&w')
    after = view.state.doc
    since = changesBetween(view, beforeAfter, after)!
    expect(mapCell({ from: 11, to: 11 }, since.changes, after)).to.deep.equal({
      from: 11,
      to: 11,
    })
    expect(
      followCell(
        { row: 1, cell: 2 },
        readTable(beforeAfter),
        readTable(after),
        since.changes,
        after
      )
    ).to.deep.equal({ row: 1, cell: 2 })
  })

  it('still follows text typed into an empty cell', function () {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: 'a1&a2\nb1&&b3' },
    })
    const before = view.state.doc
    change(9, 9, 'hi\\&x')
    const after = view.state.doc
    const since = changesBetween(view, before, after)!
    expect(mapCell({ from: 9, to: 9 }, since.changes, after)).to.deep.equal({
      from: 9,
      to: 14,
    })
  })
})
