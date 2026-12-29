import { EditorView } from '@codemirror/view'
import { ColumnDefinition, Positions, TableData } from '../tabular'
import { ChangeSpec, EditorSelection } from '@codemirror/state'
import {
  CellSeparator,
  RowSeparator,
  parseColumnSpecifications,
} from '../utils'
import { TableSelection } from '../contexts/selection-context'
import { ensureEmptyLine } from '../../../extensions/toolbar/commands'
import { TableEnvironmentData } from '../contexts/table-context'
import {
  extendBackwardsOverEmptyLines,
  extendForwardsOverEmptyLines,
} from '../../../extensions/visual/selection'
import { neededPackageChanges } from '../../../utils/needed-packages'
import { debugConsole } from '@/utils/debugging'
import { WidthSelection } from './column-width-modal/column-width'

/* eslint-disable no-unused-vars */
export enum BorderTheme {
  NO_BORDERS = 0,
  FULLY_BORDERED = 1,
  BOOKTABS = 2,
}
/* eslint-enable no-unused-vars */

type ThemeGenerator = {
  column: (
    number: number,
    numColumns: number
  ) => { left: boolean; right: boolean }
  row: (number: number, numRows: number) => string | false
  lastRow?: () => string | false
  multicolumn: () => { left: boolean; right: boolean }
}

const themeGenerators: Record<BorderTheme, ThemeGenerator> = {
  [BorderTheme.NO_BORDERS]: {
    column: () => ({ left: false, right: false }),
    row: () => false,
    multicolumn: () => ({ left: false, right: false }),
  },
  [BorderTheme.FULLY_BORDERED]: {
    column: (number: number, numColumns: number) => ({
      left: true,
      right: number === numColumns - 1,
    }),
    row: () => '\\hline',
    multicolumn: () => ({ left: true, right: true }),
    lastRow: () => '\\hline',
  },
  [BorderTheme.BOOKTABS]: {
    column: () => ({
      left: false,
      right: false,
    }),
    row: (number: number) => {
      if (number === 0) {
        return '\\toprule'
      }
      if (number === 1) {
        return '\\midrule'
      }
      return false
    },
    lastRow: () => '\\bottomrule',
    multicolumn: () => ({ left: false, right: false }),
  },
}

function applyBorderTheme(
  generator: ThemeGenerator,
  view: EditorView,
  table: TableData,
  positions: Positions,
  rowSeparators: RowSeparator[]
): ChangeSpec[] {
  const changes: ChangeSpec[] = []

  // Update specification
  const spec = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(spec)
  columnSpecification.forEach((column, index) => {
    const { left, right } = generator.column(index, columnSpecification.length)
    column.borderLeft = left ? 1 : 0
    column.borderRight = right ? 1 : 0
  })
  const newSpec = generateColumnSpecification(columnSpecification)
  if (newSpec !== spec) {
    changes.push({
      from: positions.columnDeclarations.from,
      to: positions.columnDeclarations.to,
      insert: newSpec,
    })
  }

  for (let i = 0; i < positions.rowPositions.length; i++) {
    const row = positions.rowPositions[i]
    const topBorder = generator.row(i, positions.rowPositions.length)
    if (topBorder) {
      let borderPresent = false
      for (const hline of row.hlines) {
        if (hline.from > rowSeparators[i]?.to) {
          continue
        }
        if (borderPresent) {
          // Remove extra border
          changes.push({
            from: hline.from,
            to: hline.to,
            insert: '',
          })
        } else {
          const type = view.state.sliceDoc(hline.from, hline.to)
          if (type.trim() !== topBorder) {
            // Replace with the correct border
            changes.push({
              from: hline.from,
              to: hline.to,
              insert: topBorder,
            })
          }
          borderPresent = true
        }
      }
      if (!borderPresent) {
        // Add the border
        changes.push({
          from: row.from,
          to: row.from,
          insert: topBorder,
        })
      }
    } else {
      for (const hline of row.hlines) {
        if (hline.from > rowSeparators[i]?.to) {
          continue
        }
        changes.push({
          from: hline.from,
          to: hline.to,
          insert: '',
        })
      }
    }
  }

  const lastRow = positions.rowPositions[positions.rowPositions.length - 1]
  const lastRowBorder = generator.lastRow?.()
  const hasLastRowSeparator =
    positions.rowPositions.length === rowSeparators.length
  if (hasLastRowSeparator) {
    if (lastRowBorder) {
      let borderPresent = false
      for (const hline of lastRow.hlines) {
        if (hline.from < rowSeparators[positions.rowPositions.length - 1].to) {
          continue
        }
        if (borderPresent) {
          // Remove extra border
          changes.push({
            from: hline.from,
            to: hline.to,
            insert: '',
          })
        } else {
          const type = view.state.sliceDoc(hline.from, hline.to)
          if (type.trim() !== lastRowBorder) {
            // Replace with the correct border
            changes.push({
              from: hline.from,
              to: hline.to,
              insert: lastRowBorder,
            })
          }
          borderPresent = true
        }
      }
      if (!borderPresent) {
        const rowSeparator = rowSeparators[positions.rowPositions.length - 1]

        // Add the border
        changes.push({
          from: rowSeparator.to,
          to: rowSeparator.to,
          insert: ` ${lastRowBorder}`,
        })
      }
    } else {
      for (const hline of lastRow.hlines) {
        if (hline.from < rowSeparators[positions.rowPositions.length - 1].to) {
          continue
        }
        changes.push({
          from: hline.from,
          to: hline.to,
          insert: '',
        })
      }
    }
  } else if (lastRowBorder) {
    changes.push({
      from: lastRow.to,
      to: lastRow.to,
      insert: `\\\\ ${lastRowBorder}`,
    })
  }

  // Update multicolumn
  for (const row of table.rows) {
    for (const cell of row.cells) {
      if (cell.multiColumn) {
        const { left, right } = generator.multicolumn()
        const spec = view.state.sliceDoc(
          cell.multiColumn.columns.from,
          cell.multiColumn.columns.to
        )
        const columnSpecification = parseColumnSpecifications(spec)
        columnSpecification.forEach(column => {
          column.borderLeft = left ? 1 : 0
          column.borderRight = right ? 1 : 0
        })
        const newSpec = generateColumnSpecification(columnSpecification)
        if (newSpec !== spec) {
          changes.push({
            from: cell.multiColumn.columns.from,
            to: cell.multiColumn.columns.to,
            insert: newSpec,
          })
        }
      }
    }
  }

  return changes
}

export const setBorders = (
  view: EditorView,
  theme: BorderTheme,
  positions: Positions,
  rowSeparators: RowSeparator[],
  table: TableData
) => {
  const generator = themeGenerators[theme]
  const changes = applyBorderTheme(
    generator,
    view,
    table,
    positions,
    rowSeparators
  )
  const packages = neededPackageChanges(
    view.state.doc.toString(),
    theme === BorderTheme.BOOKTABS ? '\\toprule' : ''
  )

  view.dispatch({ changes }, { changes: packages })
}

export const setAlignment = (
  view: EditorView,
  selection: TableSelection,
  alignment: ColumnDefinition['alignment'],
  positions: Positions,
  table: TableData
) => {
  if (selection.isMergedCellSelected(table)) {
    if (alignment === 'paragraph') {
      // shouldn't happen
      return
    }
    // change for mergedColumn
    const { minX, minY } = selection.normalized()
    const cell = table.getCell(minY, minX)
    if (!cell.multiColumn) {
      return
    }
    const specification = view.state.sliceDoc(
      cell.multiColumn.columns.from,
      cell.multiColumn.columns.to
    )
    const columnSpecification = parseColumnSpecifications(specification)
    for (const column of columnSpecification) {
      if (column.preserveSpec) {
        continue
      }
      if (column.alignment !== alignment) {
        column.alignment = alignment
        column.content = alignment[0]
      }
    }
    const newSpec = generateColumnSpecification(columnSpecification)
    view.dispatch({
      changes: {
        from: cell.multiColumn.columns.from,
        to: cell.multiColumn.columns.to,
        insert: newSpec,
      },
    })
    return
  }
  const specification = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(specification)
  const { minX, maxX } = selection.normalized()
  for (let i = minX; i <= maxX; i++) {
    if (selection.isColumnSelected(i, table)) {
      if (columnSpecification[i].preserveSpec) {
        continue
      }
      if (columnSpecification[i].alignment === alignment) {
        continue
      }
      columnSpecification[i].alignment = alignment
      if (columnSpecification[i].isParagraphColumn) {
        columnSpecification[i].customCellDefinition =
          generateParagraphColumnSpecification(alignment)
      } else {
        if (alignment === 'paragraph') {
          // shouldn't happen
          continue
        }
        columnSpecification[i].content = alignment[0]
      }
    }
  }
  const newSpecification = generateColumnSpecification(columnSpecification)
  view.dispatch({
    changes: [
      {
        from: positions.columnDeclarations.from,
        to: positions.columnDeclarations.to,
        insert: newSpecification,
      },
    ],
  })
}

const generateColumnSpecification = (columns: ColumnDefinition[]) => {
  return columns
    .map(
      ({
        borderLeft,
        borderRight,
        content,
        cellSpacingLeft,
        cellSpacingRight,
        customCellDefinition,
        postCellDefinition = '',
      }) =>
        `${'|'.repeat(
          borderLeft
        )}${cellSpacingLeft}${customCellDefinition}${content}${postCellDefinition}${cellSpacingRight}${'|'.repeat(
          borderRight
        )}`
    )
    .join('')
}

const updateMultiColumnSpan = (
  view: EditorView,
  preamble: { from: number; to: number },
  newSpan: number
): { from: number; to: number; insert: string } | null => {
  const text = view.state.sliceDoc(preamble.from, preamble.to)
  const match = /\\multicolumn\s*\{\s*(\d+)\s*\}/.exec(text)
  if (!match) return null
  const start =
    preamble.from + text.indexOf(match[1], match.index + '\\multicolumn'.length)
  return { from: start, to: start + match[1].length, insert: String(newSpan) }
}

export const removeRowOrColumns = (
  view: EditorView,
  selection: TableSelection,
  positions: Positions,
  cellSeparators: CellSeparator[][],
  table: TableData
) => {
  const {
    minX: startCell,
    maxX: endCell,
    minY: startRow,
    maxY: endRow,
  } = selection.normalized()
  const borderTheme = table.getBorderTheme()
  const changes: { from: number; to: number; insert: string }[] = []
  const specification = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(specification)
  const numberOfColumns = columnSpecification.length
  const numberOfRows = positions.rowPositions.length

  if (selection.spansEntireTable(table)) {
    emptyTable(view, columnSpecification, positions)
    return new TableSelection({ cell: 0, row: 0 })
  }
  const removedRows =
    Number(selection.isRowSelected(startRow, table)) * selection.height()
  const removedColumns =
    Number(selection.isColumnSelected(startCell, table)) * selection.width()

  const removingFromBeginning = selection.isColumnSelected(0, table)

  for (let row = startRow; row <= endRow; row++) {
    if (selection.isRowSelected(row, table)) {
      const rowPosition = positions.rowPositions[row]
      let insert = ''
      if (row === numberOfRows - 1) {
        if (borderTheme === BorderTheme.FULLY_BORDERED) {
          insert = '\\hline'
        } else if (borderTheme === BorderTheme.BOOKTABS) {
          insert = '\\bottomrule'
        }
      }
      changes.push({
        from: rowPosition.from,
        to: rowPosition.to,
        insert,
      })
    } else {
      for (let cell = startCell; cell <= endCell; ) {
        const cellIndex = table.getCellIndex(row, cell)
        const cellData = table.rows[row].cells[cellIndex]
        const cellPosition = positions.cells[row][cellIndex]
        const boundaries = table.getCellBoundaries(row, cell)
        if (cellData.multiColumn) {
          let removedInSpan = 0
          for (let col = boundaries.from; col <= boundaries.to; col++) {
            if (selection.isColumnSelected(col, table)) removedInSpan++
          }
          const remainingSpan = cellData.multiColumn.columnSpan - removedInSpan
          if (removedInSpan > 0 && remainingSpan > 0) {
            const change = updateMultiColumnSpan(
              view,
              cellData.multiColumn.preamble,
              remainingSpan
            )
            if (change) changes.push(change)
            cell = boundaries.to + 1
            continue
          }
        }
        if (selection.isColumnSelected(cell, table)) {
          // We should remove this column.
          if (removingFromBeginning) {
            // Deletes content in { }
            // [ cell x - 1 ] & { [ cell x ] & } [ cell x + 1 ]
            const from = cellPosition.from
            const to = cellSeparators[row][cellIndex]?.to
            if (from === undefined || to === undefined) {
              debugConsole.error('Failed to remove column')
              return selection
            }
            changes.push({
              from,
              to,
              insert: '',
            })
          } else {
            // Deletes content in { }
            // [ cell x - 1 ] { &  [ cell x ] } & [ cell x + 1 ]
            const from = cellSeparators[row][cellIndex - 1]?.from
            const to = cellPosition.to
            if (from === undefined || to === undefined) {
              debugConsole.error('Failed to remove column')
              return selection
            }
            changes.push({
              from,
              to,
              insert: '',
            })
          }
        }
        cell = boundaries.to + 1
      }
    }
  }
  const filteredColumns = columnSpecification.filter(
    (_, i) => !selection.isColumnSelected(i, table)
  )
  if (
    table.getBorderTheme() === BorderTheme.FULLY_BORDERED &&
    columnSpecification[0]?.borderLeft > 0 &&
    filteredColumns.length
  ) {
    filteredColumns[0].borderLeft = Math.max(1, filteredColumns[0].borderLeft)
  }
  const newSpecification = generateColumnSpecification(filteredColumns)
  changes.push({
    from: positions.columnDeclarations.from,
    to: positions.columnDeclarations.to,
    insert: newSpecification,
  })
  view.dispatch({ changes })
  const updatedNumberOfRows = numberOfRows - removedRows
  const updatedNumberOfColumns = numberOfColumns - removedColumns
  // Clamp selection to new table size
  return new TableSelection({
    cell: Math.max(0, Math.min(updatedNumberOfColumns - 1, startCell)),
    row: Math.max(0, Math.min(updatedNumberOfRows - 1, startRow)),
  })
}

const emptyTable = (
  view: EditorView,
  columnSpecification: ColumnDefinition[],
  positions: Positions
) => {
  const newColumns = columnSpecification.slice(0, 1)
  newColumns[0].borderLeft = 0
  newColumns[0].borderRight = 0
  const newSpecification = generateColumnSpecification(newColumns)
  const changes: ChangeSpec[] = []
  changes.push({
    from: positions.columnDeclarations.from,
    to: positions.columnDeclarations.to,
    insert: newSpecification,
  })
  const from = positions.rowPositions[0].from
  const to = positions.rowPositions[positions.rowPositions.length - 1].to
  changes.push({
    from,
    to,
    insert: '\\\\',
  })
  view.dispatch({ changes })
}

export const insertRow = (
  view: EditorView,
  selection: TableSelection,
  positions: Positions,
  below: boolean,
  rowSeparators: RowSeparator[],
  table: TableData
) => {
  const { maxY, minY } = selection.normalized()
  const rowsToInsert = selection.height()
  const numberOfColumns = table.columns.length
  const borderTheme = table.getBorderTheme()
  const rowBody = `${' &'.repeat(numberOfColumns - 1)}\\\\`
  const nextSelection = below
    ? new TableSelection(
        { cell: 0, row: maxY + 1 },
        { cell: numberOfColumns - 1, row: maxY + 1 }
      )
    : selection

  if (borderTheme === BorderTheme.FULLY_BORDERED) {
    if (!below) {
      const from = positions.rowPositions[minY].from
      const insert = `\n\\hline\n${rowBody}`.repeat(rowsToInsert)
      view.dispatch({ changes: { from, to: from, insert } })
      return nextSelection
    }
    const from = positions.rowPositions[maxY].to
    const isLastRow = maxY === table.rows.length - 1
    const insert = isLastRow
      ? `\n${rowBody}\\hline`.repeat(rowsToInsert)
      : `\n\\hline\n${rowBody}`.repeat(rowsToInsert)
    view.dispatch({ changes: { from, to: from, insert } })
    return nextSelection
  }

  if (borderTheme === BorderTheme.BOOKTABS) {
    if (!below && minY === 0) {
      const topHline = positions.rowPositions[0].hlines[0]
      const midHline = positions.rowPositions[1]?.hlines[0]
      if (topHline && midHline) {
        const midFrom =
          view.state.sliceDoc(Math.max(0, midHline.from - 1), midHline.from) ===
          '\n'
            ? midHline.from - 1
            : midHline.from
        view.dispatch({
          changes: [
            {
              from: topHline.to,
              to: topHline.to,
              insert: `\n${rowBody}\n\\midrule${`\n${rowBody}`.repeat(rowsToInsert - 1)}`,
            },
            {
              from: midFrom,
              to: midHline.to,
              insert: '',
            },
          ],
        })
        return nextSelection
      }
    } else if ((below && maxY === 0) || (!below && minY === 1)) {
      const midHline = positions.rowPositions[1]?.hlines[0]
      if (midHline) {
        view.dispatch({
          changes: {
            from: midHline.to,
            to: midHline.to,
            insert: `\n${rowBody}`.repeat(rowsToInsert),
          },
        })
        return nextSelection
      }
    } else if (below && maxY === table.rows.length - 1) {
      const lastRowSepTo = rowSeparators[maxY]?.to ?? 0
      const bottomHline = positions.rowPositions[maxY].hlines.find(
        hline => hline.from >= lastRowSepTo
      )
      if (bottomHline) {
        const charBefore = view.state.sliceDoc(
          Math.max(0, bottomHline.from - 1),
          bottomHline.from
        )
        const prefix = charBefore === '\n' ? '' : '\n'
        view.dispatch({
          changes: {
            from: bottomHline.from,
            to: bottomHline.from,
            insert: `${prefix}${`${rowBody}\n`.repeat(rowsToInsert)}`,
          },
        })
        return nextSelection
      }
    }
  }

  const from = below
    ? positions.rowPositions[maxY].to
    : positions.rowPositions[minY].from
  const initialRowSeparator =
    below &&
    maxY === table.rows.length - 1 &&
    rowSeparators.length === table.rows.length - 1
      ? '\\\\'
      : ''
  const insert = `${initialRowSeparator}${`\n${rowBody}`.repeat(rowsToInsert)}`
  view.dispatch({ changes: { from, to: from, insert } })
  return nextSelection
}

export const insertColumn = (
  view: EditorView,
  initialSelection: TableSelection,
  positions: Positions,
  after: boolean,
  table: TableData
) => {
  const selection = initialSelection.explode(table)
  const { maxX, minX } = selection.normalized()
  const columnsToInsert = selection.maximumCellWidth(table)
  const changes: ChangeSpec[] = []
  const targetColumn = after ? maxX : minX
  for (let row = 0; row < positions.rowPositions.length; row++) {
    const cell = table.getCell(row, targetColumn)
    const boundaries = table.getCellBoundaries(row, targetColumn)
    const spansBoundary =
      cell.multiColumn &&
      (after ? boundaries.to > targetColumn : boundaries.from < targetColumn)
    if (spansBoundary && cell.multiColumn) {
      const change = updateMultiColumnSpan(
        view,
        cell.multiColumn.preamble,
        cell.multiColumn.columnSpan + columnsToInsert
      )
      if (change) {
        changes.push(change)
        continue
      }
    }
    const target = cell.multiColumn ?? cell
    const from = after ? target.to : target.from
    changes.push({
      from,
      insert: ' &'.repeat(columnsToInsert),
    })
  }

  const specification = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(specification)
  const borderTheme = table.getBorderTheme()
  const borderRight = borderTheme === BorderTheme.FULLY_BORDERED ? 1 : 0
  const targetIndex = after ? maxX + 1 : minX
  columnSpecification.splice(
    targetIndex,
    0,
    ...Array.from({ length: columnsToInsert }, () => ({
      alignment: 'left' as const,
      borderLeft: 0,
      borderRight,
      content: 'l',
      cellSpacingLeft: '',
      cellSpacingRight: '',
      customCellDefinition: '',
      isParagraphColumn: false,
    }))
  )
  if (targetIndex === 0 && borderTheme === BorderTheme.FULLY_BORDERED) {
    const oldFirstCol = columnSpecification[columnsToInsert]
    columnSpecification[0].borderLeft = Math.max(
      1,
      oldFirstCol?.borderLeft ?? 0
    )
    if (oldFirstCol) {
      oldFirstCol.borderLeft = 0
    }
  }
  changes.push({
    from: positions.columnDeclarations.from,
    to: positions.columnDeclarations.to,
    insert: generateColumnSpecification(columnSpecification),
  })
  view.dispatch({ changes })
  if (!after) {
    return selection
  }
  return new TableSelection(
    { cell: maxX + 1, row: 0 },
    { cell: maxX + 1, row: positions.rowPositions.length - 1 }
  )
}

export const removeNodes = (
  view: EditorView,
  ...nodes: ({ from: number; to: number } | undefined)[]
) => {
  const changes: ChangeSpec[] = []
  for (const node of nodes) {
    if (node !== undefined) {
      changes.push({ from: node.from, to: node.to, insert: '' })
    }
  }
  view.dispatch({
    changes,
  })
}

const contains = (
  { from: outerFrom, to: outerTo }: { from: number; to: number },
  { from: innerFrom, to: innerTo }: { from: number; to: number }
) => {
  return outerFrom <= innerFrom && outerTo >= innerTo
}

export const moveCaption = (
  view: EditorView,
  positions: Positions,
  target: 'above' | 'below',
  tableEnvironment?: TableEnvironmentData
) => {
  const changes: ChangeSpec[] = []
  const position =
    target === 'above' ? positions.tabular.from : positions.tabular.to
  const cursor = EditorSelection.cursor(position)

  if (tableEnvironment?.caption) {
    const { caption: existingCaption } = tableEnvironment
    if (
      (existingCaption.from < positions.tabular.from && target === 'above') ||
      (existingCaption.from > positions.tabular.to && target === 'below')
    ) {
      // It's already in the right place
      return
    }
  }

  let { pos, prefix, suffix } = ensureEmptyLine(view.state, cursor, target)
  // Keep captions inside \begin{table}...\end{table} when tabular shares a line with it
  if (
    tableEnvironment &&
    (pos <= tableEnvironment.table.from || pos >= tableEnvironment.table.to)
  ) {
    pos = position
    prefix = target === 'below' ? '\n' : ''
    suffix = target === 'above' ? '\n' : ''
  }

  if (!tableEnvironment?.caption) {
    let labelText = '\\label{tab:my_table}'
    if (tableEnvironment?.label) {
      // We have a label, but no caption. Move the label after our caption
      changes.push({
        from: tableEnvironment.label.from,
        to: tableEnvironment.label.to,
        insert: '',
      })
      labelText = view.state.sliceDoc(
        tableEnvironment.label.from,
        tableEnvironment.label.to
      )
    }
    changes.push({
      ...gobbleEmptyLines(view, pos, 2, target),
      insert: `${prefix}\\caption{Caption}\n${labelText}${suffix}`,
    })
  } else {
    const { caption: existingCaption, label: existingLabel } = tableEnvironment
    // We have a caption, and we need to move it
    let currentCaption = view.state.sliceDoc(
      existingCaption.from,
      existingCaption.to
    )
    if (existingLabel && !contains(existingCaption, existingLabel)) {
      // Move label with it
      const labelText = view.state.sliceDoc(
        existingLabel.from,
        existingLabel.to
      )
      currentCaption += `\n${labelText}`
      changes.push({
        from: existingLabel.from,
        to: existingLabel.to,
        insert: '',
      })
    }
    changes.push({
      ...gobbleEmptyLines(view, pos, 2, target),
      insert: `${prefix}${currentCaption}${suffix}`,
    })
    // remove exsisting caption
    changes.push({
      from: existingCaption.from,
      to: existingCaption.to,
      insert: '',
    })
  }
  view.dispatch({ changes })
}

export const removeCaption = (
  view: EditorView,
  tableEnvironment?: TableEnvironmentData
) => {
  if (tableEnvironment?.caption && tableEnvironment.label) {
    if (contains(tableEnvironment.caption, tableEnvironment.label)) {
      return removeNodes(view, tableEnvironment.caption)
    }
  }
  return removeNodes(view, tableEnvironment?.caption, tableEnvironment?.label)
}

const gobbleEmptyLines = (
  view: EditorView,
  pos: number,
  lines: number,
  target: 'above' | 'below'
) => {
  const line = view.state.doc.lineAt(pos)
  if (line.length !== 0) {
    return { from: pos, to: pos }
  }
  if (target === 'above') {
    return {
      from: extendBackwardsOverEmptyLines(view.state.doc, line, lines),
      to: pos,
    }
  }
  return {
    from: pos,
    to: extendForwardsOverEmptyLines(view.state.doc, line, lines),
  }
}

export const unmergeCells = (
  view: EditorView,
  selection: TableSelection,
  table: TableData
) => {
  const cell = table.getCell(selection.from.row, selection.from.cell)
  if (!cell.multiColumn) {
    return
  }
  view.dispatch({
    changes: [
      {
        from: cell.multiColumn.preamble.from,
        to: cell.multiColumn.preamble.to,
        insert: '',
      },
      {
        from: cell.multiColumn.postamble.from,
        to: cell.multiColumn.postamble.to,
        insert: '&'.repeat(cell.multiColumn.columnSpan - 1),
      },
    ],
  })
}

export const mergeCells = (
  view: EditorView,
  selection: TableSelection,
  table: TableData
) => {
  const { minX, maxX, minY, maxY } = selection.normalized()
  if (minY !== maxY) {
    return
  }
  if (minX === maxX) {
    return
  }
  const cellContent = []
  for (let i = minX; i <= maxX; i++) {
    cellContent.push(table.getCell(minY, i).content.trim())
  }
  const content = cellContent.join(' ').trim()
  const isFullyBordered = table.getBorderTheme() === BorderTheme.FULLY_BORDERED
  const hasLeftBorder =
    isFullyBordered ||
    table.columns[minX].borderLeft > 0 ||
    (minX > 0 && table.columns[minX - 1].borderRight > 0)
  const hasRightBorder =
    isFullyBordered ||
    table.columns[maxX].borderRight > 0 ||
    (maxX + 1 < table.columns.length && table.columns[maxX + 1].borderLeft > 0)
  const leftBorder = hasLeftBorder ? '|' : ''
  const rightBorder = hasRightBorder ? '|' : ''
  const preamble = `\\multicolumn{${maxX - minX + 1}}{${leftBorder}c${rightBorder}}{`
  const postamble = '}'
  const { from } = table.getCell(minY, minX)
  const { to } = table.getCell(minY, maxX)
  const comments: string[] = []
  for (let i = minX; i < maxX; i++) {
    const left = table.getCell(minY, i)
    const right = table.getCell(minY, i + 1)
    if (left.to < right.from) {
      comments.push(
        ...extractCommentsBetween(view.state.sliceDoc(left.to, right.from))
      )
    }
  }
  const trailingSuffix =
    view.state.doc.sliceString(to, to + 1) === '\n' ? '' : '\n'
  const trailingComments = comments.length
    ? ` ${comments.join('\n')}${trailingSuffix}`
    : ''
  view.dispatch({
    changes: {
      from,
      to,
      insert: `${preamble}${content}${postamble}${trailingComments}`,
    },
  })
}

function extractCommentsBetween(text: string): string[] {
  const comments: string[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '%') {
      const newline = text.indexOf('\n', i)
      const end = newline === -1 ? text.length : newline
      comments.push(text.slice(i, end))
      i = end
    }
  }
  return comments
}

const getSuffixForUnit = (
  unit: WidthSelection['unit'],
  currentSize?: WidthSelection
) => {
  if (unit === 'custom') {
    return ''
  }
  if (unit === '%') {
    if (currentSize?.unit === '%' && currentSize.command) {
      return `\\${currentSize.command}`
    } else {
      return '\\linewidth'
    }
  }
  return unit
}

const COMMAND_FOR_PARAGRAPH_ALIGNMENT: Record<
  ColumnDefinition['alignment'],
  string
> = {
  left: '\\raggedright',
  right: '\\raggedleft',
  center: '\\centering',
  paragraph: '',
}

const transformColumnWidth = (width: WidthSelection) => {
  if (width.unit === '%') {
    return width.width / 100
  } else {
    return width.width
  }
}

const generateParagraphColumnSpecification = (
  alignment: ColumnDefinition['alignment']
) => {
  if (alignment === 'paragraph') {
    return ''
  }
  return `>{${COMMAND_FOR_PARAGRAPH_ALIGNMENT[alignment]}\\arraybackslash}`
}

function getParagraphAlignmentCharacter(
  column: ColumnDefinition
): 'p' | 'm' | 'b' {
  if (!column.isParagraphColumn) {
    return 'p'
  }
  const currentAlignmentCharacter = column.content[0]
  if (currentAlignmentCharacter === 'm' || currentAlignmentCharacter === 'b') {
    return currentAlignmentCharacter
  }
  return 'p'
}

export const setColumnWidth = (
  view: EditorView,
  selection: TableSelection,
  newWidth: WidthSelection,
  positions: Positions,
  table: TableData
) => {
  const { minX, maxX } = selection.normalized()
  const specification = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(specification)
  for (let i = minX; i <= maxX; i++) {
    if (selection.isColumnSelected(i, table)) {
      if (columnSpecification[i].preserveSpec) {
        continue
      }
      const suffix = getSuffixForUnit(newWidth.unit, table.columns[i].size)
      const widthValue = transformColumnWidth(newWidth)
      columnSpecification[i].customCellDefinition =
        generateParagraphColumnSpecification(columnSpecification[i].alignment)
      // Reuse paragraph alignment characters to preserve m and b columns
      const alignmentCharacter = getParagraphAlignmentCharacter(
        columnSpecification[i]
      )
      columnSpecification[i].content =
        `${alignmentCharacter}{${widthValue}${suffix}}`
    }
  }
  const newSpecification = generateColumnSpecification(columnSpecification)
  const columnChanges = {
    changes: [
      {
        from: positions.columnDeclarations.from,
        to: positions.columnDeclarations.to,
        insert: newSpecification,
      },
    ],
  }
  const packages = neededPackageChanges(
    view.state.doc.toString(),
    newSpecification
  )
  view.dispatch(columnChanges, { changes: packages })
}

export const removeColumnWidths = (
  view: EditorView,
  selection: TableSelection,
  positions: Positions,
  table: TableData
) => {
  const { minX, maxX } = selection.normalized()
  const specification = view.state.sliceDoc(
    positions.columnDeclarations.from,
    positions.columnDeclarations.to
  )
  const columnSpecification = parseColumnSpecifications(specification)
  for (let i = minX; i <= maxX; i++) {
    if (selection.isColumnSelected(i, table)) {
      if (columnSpecification[i].preserveSpec) {
        continue
      }
      columnSpecification[i].customCellDefinition = ''
      if (columnSpecification[i].alignment === 'paragraph') {
        columnSpecification[i].content = 'l'
        columnSpecification[i].alignment = 'left'
      } else {
        columnSpecification[i].content = columnSpecification[i].alignment[0]
      }
    }
  }
  const newSpecification = generateColumnSpecification(columnSpecification)
  view.dispatch({
    changes: [
      {
        from: positions.columnDeclarations.from,
        to: positions.columnDeclarations.to,
        insert: newSpecification,
      },
    ],
  })
}
