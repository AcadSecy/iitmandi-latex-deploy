import { ChangeDesc, ChangeSet, Text, Transaction } from '@codemirror/state'
import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view'
import type { TableData } from './tabular'

type Range = { from: number; to: number }
export type TablePosition = { row: number; cell: number }

const MAX_ENTRIES = 200

/**
 * The latest changes of the document. A table is shown a moment after the
 * document changes, and it knows its cells by row and column. With these
 * changes, it can tell where a cell has gone when somebody else adds or deletes
 * a row above it.
 */
class DocumentChanges {
  entries: { before: Text; changes: ChangeDesc; isRemote: boolean }[] = []

  update(update: ViewUpdate) {
    if (!update.docChanged) return
    this.entries.push({
      before: update.startState.doc,
      changes: update.changes.desc,
      isRemote: update.transactions.every(
        tr => !tr.docChanged || tr.annotation(Transaction.remote)
      ),
    })
    if (this.entries.length > MAX_ENTRIES) this.entries.shift()
  }

  /** What changed from one text to a later one, or null if it isn't known */
  between(before: Text, after: Text) {
    let changes: ChangeDesc = ChangeSet.empty(before.length).desc
    let isRemote = true
    if (before === after) return { changes, isRemote }
    const start = this.entries.findIndex(entry => entry.before === before)
    if (start === -1) return null
    for (const entry of this.entries.slice(start)) {
      if (entry.before === after) break
      changes = changes.composeDesc(entry.changes)
      isRemote &&= entry.isRemote
    }
    return { changes, isRemote }
  }
}

export const documentChanges = ViewPlugin.fromClass(DocumentChanges)

export const changesBetween = (view: EditorView, before: Text, after: Text) =>
  view.plugin(documentChanges)?.between(before, after) ?? null

/** Where a cell is after some changes, or null if they deleted it */
export function mapCell({ from, to }: Range, changes: ChangeDesc) {
  let isDeleted = false
  changes.iterChangedRanges((fromA, toA) => {
    if (fromA <= from && toA >= to && toA - fromA > to - from) isDeleted = true
  })
  if (isDeleted) return null
  // A row added right before the cell isn't part of it
  const start = changes.mapPos(from, 1)
  const end = changes.mapPos(to, -1)
  return { from: Math.min(start, end), to: Math.max(start, end) }
}

/** The row and column in `after` of the cell at `position` in `before` */
export function followCell(
  position: TablePosition,
  before: TableData,
  after: TableData,
  changes: ChangeDesc
): TablePosition | null {
  if (!before.rows[position.row]?.cells.length) return null
  const range = mapCell(before.getCell(position.row, position.cell), changes)
  if (!range) return null
  const offset =
    position.cell - before.getCellBoundaries(position.row, position.cell).from
  for (const [row, { cells }] of after.rows.entries()) {
    let column = 0
    for (const cell of cells) {
      const span = cell.multiColumn?.columnSpan ?? 1
      if (cell.from <= range.from && cell.to >= range.to) {
        return { row, cell: column + Math.min(offset, span - 1) }
      }
      column += span
    }
  }
  return null
}
