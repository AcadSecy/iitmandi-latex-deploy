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
    const since = changesBetween(view, before.doc, doc)
    if (!since?.isRemote || since.changes.empty) return
    const follow = (row: number, cell: number) =>
      followCell({ row, cell }, before.table, table, since.changes)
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
      const cell = table.getCell(rowIndex, cellIndex)
      const since = changesBetween(view, doc, view.state.doc)
      return since ? mapCell(cell, since.changes) : cell
    },
    [table, doc, view]
  )

  const write = useCallback(
    ({ rowIndex, cellIndex, content, original }: EditingContextData) => {
      const cell = table.getCell(rowIndex, cellIndex)
      const range = currentRange(rowIndex, cellIndex)
      if (!range) return
      const { from, to } = range
      const currentText = view.state.sliceDoc(from, to)
      const column = cell.multiColumn
        ? cell.multiColumn.columns.specification[0]
        : table.columns[cellIndex]
      if (currentText !== original) {
        // Somebody else changed this cell too: keep both texts
        const theirs = column
          ? displayTableCellContent(currentText, column)
          : currentText.trim()
        if (theirs && theirs !== content.trim()) {
          content = `${theirs} ${content}`
        }
      }
      const nextContent = column
        ? formatTableCellContentForWrite(content, currentText, column)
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
      const column = cell.multiColumn
        ? cell.multiColumn.columns.specification[0]
        : table.columns[cellIndex]
      const content = column
        ? displayTableCellContent(cell.content, column)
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
          const { from, to } = table.getCell(row, cell)
          changes.push({ from, to, insert: '' })
        }
      }
      view.dispatch({ changes })
    },
    [view, table]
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
