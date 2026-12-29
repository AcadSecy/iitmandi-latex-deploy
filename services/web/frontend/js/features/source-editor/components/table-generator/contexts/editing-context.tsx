import {
  FC,
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useCodeMirrorViewContext } from '../../codemirror-context'
import { useTableContext } from './table-context'
import { TableSelection, useSelectionContext } from './selection-context'
import { changesBetween, followCell, mapCell } from '../document-changes'
import {
  displayTableCellContent,
  formatTableCellContentForWrite,
} from '../utils'

type EditingContextData = {
  rowIndex: number
  cellIndex: number
  content: string
  dirty: boolean
  // what the document had in the cell when editing started
  original: string
}

const EditingContext = createContext<
  | {
      cellData: EditingContextData | null
      updateCellData: (content: string) => void
      cancelEditing: () => void
      commitCellData: () => void
      clearCells: (selection: TableSelection) => void
      startEditing: (rowIndex: number, cellIndex: number) => void
    }
  | undefined
>(undefined)

export const useEditingContext = () => {
  const context = useContext(EditingContext)
  if (context === undefined) {
    throw new Error(
      'useEditingContext is only available inside EditingContext.Provider'
    )
  }

  return context
}

export const EditingContextProvider: FC<React.PropsWithChildren> = ({
  children,
}) => {
  const { table, doc } = useTableContext()
  const { setSelection } = useSelectionContext()
  const [cellData, setCellData] = useState<EditingContextData | null>(null)
  const view = useCodeMirrorViewContext()

  // When somebody else adds or deletes rows or columns, stay on the same cell
  const shown = useRef({ table, doc })
  useLayoutEffect(() => {
    const before = shown.current
    shown.current = { table, doc }
    if (before.doc === doc) return
    const inBounds = (row: number, cell: number) =>
      row >= 0 &&
      row < table.rows.length &&
      table.rows[row].cells.length > 0 &&
      cell >= 0 &&
      cell < table.columns.length
    const since = changesBetween(view, before.doc, doc)
    if (!since) {
      setSelection(null)
      setCellData(null)
      return
    }
    if (!since.isRemote) {
      setSelection(selection =>
        selection &&
        inBounds(selection.from.row, selection.from.cell) &&
        inBounds(selection.to.row, selection.to.cell)
          ? selection
          : null
      )
      setCellData(data =>
        data && inBounds(data.rowIndex, data.cellIndex) ? data : null
      )
      return
    }
    if (since.changes.empty) return
    const follow = (row: number, cell: number) =>
      followCell({ row, cell }, before.table, table, since.changes, doc)
    setSelection(selection => {
      if (!selection) return null
      const from = follow(selection.from.row, selection.from.cell)
      const to = follow(selection.to.row, selection.to.cell)
      return from && to ? new TableSelection(from, to) : null
    })
    setCellData(data => {
      const position = data && follow(data.rowIndex, data.cellIndex)
      return position
        ? { ...data, rowIndex: position.row, cellIndex: position.cell }
        : null
    })
  }, [table, doc, view, setSelection])

  // Where the cell is in the document now, which the table may not show yet
  const currentRange = useCallback(
    (rowIndex: number, cellIndex: number) => {
      if (
        rowIndex < 0 ||
        rowIndex >= table.rows.length ||
        !table.rows[rowIndex].cells.length ||
        cellIndex < 0 ||
        cellIndex >= table.columns.length
      ) {
        return null
      }
      const cell = table.getCell(rowIndex, cellIndex)
      if (doc === view.state.doc) return cell
      const since = changesBetween(view, doc, view.state.doc)
      return since ? mapCell(cell, since.changes, view.state.doc) : null
    },
    [table, doc, view]
  )

  const write = useCallback(
    ({ rowIndex, cellIndex, content, original }: EditingContextData) => {
      const range = currentRange(rowIndex, cellIndex)
      if (!range) return
      const cell = table.getCell(rowIndex, cellIndex)
      const protectRowStart =
        rowIndex > 0 &&
        table.getCellIndex(rowIndex, cellIndex) === 0 &&
        !cell.multiColumn &&
        !table.rows[rowIndex].borderTop
      const { from, to } = range
      const currentText = view.state.sliceDoc(from, to)
      const column = cell.multiColumn
        ? cell.multiColumn.columns.specification[0]
        : table.columns[cellIndex]
      if (currentText !== original) {
        // Somebody else changed this cell too: keep both texts
        const theirs = column
          ? displayTableCellContent(currentText, column, protectRowStart)
          : currentText.trim()
        if (theirs && theirs !== content.trim()) {
          content = content.trim() ? `${theirs} ${content}` : theirs
        }
      }
      const nextContent = column
        ? formatTableCellContentForWrite(
            content,
            currentText,
            column,
            protectRowStart
          )
        : content
      view.dispatch({
        changes: { from, to, insert: nextContent },
      })
      view.requestMeasure()
    },
    [view, table, currentRange]
  )

  const commitCellData = useCallback(() => {
    if (!cellData) {
      return
    }
    if (cellData.dirty) {
      write(cellData)
    }
    setCellData(null)
  }, [setCellData, cellData, write])

  const cancelEditing = useCallback(() => {
    setCellData(null)
  }, [setCellData])

  const startEditing = useCallback(
    (rowIndex: number, cellIndex: number) => {
      if (cellData?.dirty) {
        // We're already editing something else
        commitCellData()
      }
      const cell = table.getCell(rowIndex, cellIndex)
      const protectRowStart =
        rowIndex > 0 &&
        table.getCellIndex(rowIndex, cellIndex) === 0 &&
        !cell.multiColumn &&
        !table.rows[rowIndex].borderTop
      const column = cell.multiColumn
        ? cell.multiColumn.columns.specification[0]
        : table.columns[cellIndex]
      const content = column
        ? displayTableCellContent(cell.content, column, protectRowStart)
        : cell.content.trim()
      setCellData({
        cellIndex,
        rowIndex,
        content,
        dirty: false,
        original: cell.content,
      })
    },
    [setCellData, cellData, commitCellData, table]
  )

  const updateCellData = useCallback(
    (content: string) => {
      setCellData(prev => prev && { ...prev, content, dirty: true })
    },
    [setCellData]
  )

  const clearCells = useCallback(
    (selection: TableSelection) => {
      const changes: { from: number; to: number; insert: '' }[] = []
      const { minX, minY, maxX, maxY } = selection.normalized()
      for (let row = minY; row <= maxY; row++) {
        for (let cell = minX; cell <= maxX; cell++) {
          const range = currentRange(row, cell)
          if (range) {
            changes.push({ from: range.from, to: range.to, insert: '' })
          }
        }
      }
      if (changes.length > 0) {
        view.dispatch({ changes })
      }
    },
    [view, currentRange]
  )

  return (
    <EditingContext.Provider
      value={{
        cellData,
        updateCellData,
        cancelEditing,
        commitCellData,
        startEditing,
        clearCells,
      }}
    >
      {children}
    </EditingContext.Provider>
  )
}
