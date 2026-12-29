import { EditorState } from '@codemirror/state'
import { SyntaxNode } from '@lezer/common'
import { CellData, ColumnDefinition, TableData } from './tabular'
import { TableEnvironmentData } from './contexts/table-context'
import {
  ABSOLUTE_SIZE_REGEX,
  AbsoluteWidthUnits,
  RELATIVE_SIZE_REGEX,
  RelativeWidthCommand,
  WidthSelection,
} from './toolbar/column-width-modal/column-width'

const COMMIT_CHARACTERS = [
  'c',
  'l',
  'r',
  'p',
  'm',
  'b',
  'S',
  'X',
  'L',
  'C',
  'R',
  '>',
]

const MAX_REPEAT_COUNT = 1000
const MAX_REPEAT_EXPANSIONS = 1000
const MAX_EXPANDED_SPEC_LENGTH = 10_000

// A cell accepts LaTeX, including macros and math. Escape only the characters
// that would create another cell, comment out the row or, for "#", stop the
// compile in any table. Keep the existing policy of removing pasted row
// separators, before escaping their neighbours.
// Offsets map DOM selection positions through the inserted/removed characters.
export function filterTableCellInput(input: string) {
  let content = ''
  const offsets = [0]
  for (let i = 0; i < input.length; i++) {
    const char = input[i]
    const next = input[i + 1]
    if (char === '\\' && next === '\\') {
      offsets.push(content.length, content.length)
      i++
    } else if (char === '\\' && next && '&%#'.includes(next)) {
      content += char
      offsets.push(content.length)
      content += next
      offsets.push(content.length)
      i++
    } else {
      content += '&%#'.includes(char) ? `\\${char}` : char
      offsets.push(content.length)
    }
  }
  return { content, offsets }
}

export type CellPosition = { from: number; to: number }
export type RowPosition = {
  from: number
  to: number
  hlines: { from: number; to: number }[]
}

function skipWhitespace(spec: string, startIndex: number): number {
  let i = startIndex
  while (i < spec.length && /[\s\r\n\t]/.test(spec.charAt(i))) {
    i++
  }
  return i
}

function parseArgument(spec: string, startIndex: number): number {
  if (spec.charAt(startIndex) !== '{') {
    throw new Error('Missing opening brace')
  }
  let depth = 0
  for (let i = startIndex; i < spec.length; i++) {
    const ch = spec.charAt(i)
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
    }
    if (depth === 0) {
      return i
    }
  }
  throw new Error('Missing closing brace')
}

function parseOptionalBracketArgument(
  spec: string,
  startIndex: number
): number {
  if (spec.charAt(startIndex) !== '[') {
    throw new Error('Missing opening bracket')
  }
  let bracketDepth = 0
  let braceDepth = 0
  for (let i = startIndex; i < spec.length; i++) {
    const ch = spec.charAt(i)
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '{') {
      braceDepth++
    } else if (ch === '}') {
      braceDepth--
      if (braceDepth < 0) {
        throw new Error('Unexpected closing brace')
      }
    } else if (braceDepth === 0) {
      if (ch === '[') {
        bracketDepth++
      } else if (ch === ']') {
        bracketDepth--
        if (bracketDepth === 0) {
          return i
        }
      }
    }
  }
  throw new Error(
    braceDepth > 0 ? 'Missing closing brace' : 'Missing closing bracket'
  )
}

function alignmentFromCustomCellDefinition(
  customCellDefinition: string
): ColumnDefinition['alignment'] | undefined {
  const match = customCellDefinition.match(
    />\{\s*\\(raggedleft|raggedright|centering)\s*\\arraybackslash\s*\}/
  )
  if (!match) {
    return undefined
  }
  switch (match[1]) {
    case 'raggedleft':
      return 'right'
    case 'raggedright':
      return 'left'
    case 'centering':
      return 'center'
  }
}

export function isWrappedInSingleBraceGroup(text: string): boolean {
  if (text.length < 2 || text[0] !== '{' || text[text.length - 1] !== '}') {
    return false
  }
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return i === text.length - 1
      }
    }
  }
  return false
}

export function displayTableCellContent(
  content: string,
  column: ColumnDefinition,
  protectRowStart = false
): string {
  const trimmed = content.trim()
  if (column.isSiunitxColumn && isWrappedInSingleBraceGroup(trimmed)) {
    return trimmed.slice(1, -1)
  }
  if (protectRowStart && /^\{\}[[*]/.test(trimmed)) {
    return trimmed.slice(2)
  }
  return trimmed
}

export function formatTableCellContentForWrite(
  newContent: string,
  previousRawContent: string,
  column: ColumnDefinition,
  protectRowStart = false
): string {
  if (
    column.isSiunitxColumn &&
    isWrappedInSingleBraceGroup(previousRawContent.trim()) &&
    newContent.trim() !== '' &&
    !isWrappedInSingleBraceGroup(newContent.trim())
  ) {
    return `{${newContent}}`
  }
  if (protectRowStart && /^[[*]/.test(newContent.trimStart())) {
    return `{}${newContent}`
  }
  return newContent
}

export function parseColumnSpecifications(
  specification: string
): ColumnDefinition[] {
  const columns: ColumnDefinition[] = []
  let spec = specification
  let repeatExpansions = 0
  let currentAlignment: ColumnDefinition['alignment'] | undefined
  let currentBorderLeft = 0
  let currentBorderRight = 0
  let currentContent = ''
  let currentCellSpacingLeft = ''
  let currentCellSpacingRight = ''
  let currentCustomCellDefinition = ''
  let currentPostCellDefinition = ''
  let currentIsParagraphColumn = false
  let currentIsSiunitxColumn = false
  let currentPreserveSpec = false
  let currentSize: WidthSelection | undefined
  function maybeCommit() {
    if (currentAlignment !== undefined) {
      columns.push({
        alignment: currentAlignment,
        borderLeft: currentBorderLeft,
        borderRight: currentBorderRight,
        content: currentContent,
        cellSpacingLeft: currentCellSpacingLeft,
        cellSpacingRight: currentCellSpacingRight,
        customCellDefinition: currentCustomCellDefinition,
        postCellDefinition: currentPostCellDefinition,
        isParagraphColumn: currentIsParagraphColumn,
        isSiunitxColumn: currentIsSiunitxColumn,
        preserveSpec: currentPreserveSpec,
        size: currentSize,
      })
      currentAlignment = undefined
      currentBorderLeft = 0
      currentBorderRight = 0
      currentContent = ''
      currentCellSpacingLeft = ''
      currentCellSpacingRight = ''
      currentCustomCellDefinition = ''
      currentPostCellDefinition = ''
      currentIsParagraphColumn = false
      currentIsSiunitxColumn = false
      currentPreserveSpec = false
      currentSize = undefined
    }
  }
  for (let i = 0; i < spec.length; i++) {
    if (COMMIT_CHARACTERS.includes(spec.charAt(i))) {
      maybeCommit()
    }
    const hasAlignment = currentAlignment !== undefined
    const char = spec.charAt(i)
    switch (char) {
      case '|': {
        if (hasAlignment) {
          currentBorderRight++
        } else {
          currentBorderLeft++
        }
        break
      }
      case 'c':
        currentAlignment = 'center'
        currentContent += 'c'
        break
      case 'l':
        currentAlignment = 'left'
        currentContent += 'l'
        break
      case 'r':
        currentAlignment = 'right'
        currentContent += 'r'
        break
      case 'S': {
        currentAlignment = 'right'
        currentIsSiunitxColumn = true
        currentPreserveSpec = true
        currentContent += 'S'
        const optionStart = skipWhitespace(spec, i + 1)
        if (spec.charAt(optionStart) === '[') {
          const bracketEnd = parseOptionalBracketArgument(spec, optionStart)
          currentContent += spec.slice(i + 1, bracketEnd + 1)
          i = bracketEnd
        }
        break
      }
      case 'X': {
        currentAlignment =
          alignmentFromCustomCellDefinition(currentCustomCellDefinition) ??
          'paragraph'
        currentPreserveSpec = true
        currentContent += 'X'
        break
      }
      case 'L':
      case 'C':
      case 'R': {
        currentAlignment =
          char === 'L' ? 'left' : char === 'C' ? 'center' : 'right'
        currentPreserveSpec = true
        currentContent += char
        const argStart = skipWhitespace(spec, i + 1)
        if (spec.charAt(argStart) === '{') {
          const argumentEnd = parseArgument(spec, argStart)
          currentContent += spec.slice(i + 1, argumentEnd + 1)
          i = argumentEnd
        }
        break
      }
      case 'p':
      case 'm':
      case 'b': {
        currentIsParagraphColumn = true
        currentAlignment =
          alignmentFromCustomCellDefinition(currentCustomCellDefinition) ??
          'paragraph'
        currentContent += char
        const argumentEnd = parseArgument(spec, i + 1)
        const columnDefinition = spec.slice(i, argumentEnd + 1)
        const absoluteSizeMatch = columnDefinition.match(ABSOLUTE_SIZE_REGEX)
        const relativeSizeMatch = columnDefinition.match(RELATIVE_SIZE_REGEX)
        if (absoluteSizeMatch) {
          currentSize = {
            unit: absoluteSizeMatch[2] as AbsoluteWidthUnits,
            width: parseFloat(absoluteSizeMatch[1]),
          }
        } else if (relativeSizeMatch) {
          const widthAsFraction = parseFloat(relativeSizeMatch[1]) || 0
          currentSize = {
            unit: '%',
            width: widthAsFraction * 100,
            command: relativeSizeMatch[2] as RelativeWidthCommand,
          }
        } else {
          currentSize = {
            unit: 'custom',
            width: columnDefinition.slice(2, -1),
          }
        }
        // Don't include the p twice
        currentContent += columnDefinition.slice(1)
        i = argumentEnd
        break
      }
      case '@':
      case '!': {
        const argumentEnd = parseArgument(spec, i + 1)
        // Include the @/!
        const argument = spec.slice(i, argumentEnd + 1)
        i = argumentEnd
        if (currentAlignment !== undefined) {
          // We have a cell, so this is right cell spacing
          currentCellSpacingRight += argument
        } else {
          currentCellSpacingLeft += argument
        }
        break
      }
      case '>': {
        const argumentEnd = parseArgument(spec, i + 1)
        // Include the >
        const argument = spec.slice(i, argumentEnd + 1)
        i = argumentEnd
        currentCustomCellDefinition += argument
        break
      }
      case '<': {
        if (!hasAlignment) {
          throw new Error('Unexpected <{...} before column specification')
        }
        const argumentEnd = parseArgument(spec, i + 1)
        // Include the <
        const argument = spec.slice(i, argumentEnd + 1)
        i = argumentEnd
        currentPostCellDefinition += argument
        break
      }
      case '*': {
        repeatExpansions++
        if (repeatExpansions > MAX_REPEAT_EXPANSIONS) {
          throw new Error('Too many repeated column specifications')
        }
        const countEnd = parseArgument(spec, i + 1)
        const countRaw = spec.slice(i + 2, countEnd).trim()
        if (!/^\d+$/.test(countRaw)) {
          throw new Error(
            `Invalid repeat count in column specification: ${countRaw}`
          )
        }
        const count = parseInt(countRaw, 10)
        if (count > MAX_REPEAT_COUNT) {
          throw new Error(`Repeat count too large: ${count}`)
        }
        const bodyStart = skipWhitespace(spec, countEnd + 1)
        const bodyEnd = parseArgument(spec, bodyStart)
        const body = spec.slice(bodyStart + 1, bodyEnd)
        const expanded = body.repeat(count)
        const nextSpec = spec.slice(0, i) + expanded + spec.slice(bodyEnd + 1)
        if (nextSpec.length > MAX_EXPANDED_SPEC_LENGTH) {
          throw new Error('Expanded column specification is too long')
        }
        spec = nextSpec
        i--
        break
      }
      case ' ':
      case '\n':
      case '\r':
      case '\t':
        currentContent += char
        break
      default:
        throw new Error(`Unsupported column specification character: ${char}`)
    }
  }
  maybeCommit()
  return columns
}

const isRowSeparator = (node: SyntaxNode) =>
  node.type.is('Command') &&
  Boolean(node.getChild('KnownCtrlSym')?.getChild('LineBreak'))

const isHLine = (node: SyntaxNode) =>
  node.type.is('Command') &&
  Boolean(node.getChild('KnownCommand')?.getChild('HorizontalLine'))

const isMultiColumn = (node: SyntaxNode) =>
  node.type.is('Command') &&
  Boolean(node.getChild('KnownCommand')?.getChild('MultiColumn'))

type Position = {
  from: number
  to: number
}

type HLineData = {
  position: Position
  atBottom: boolean
}

type ParsedCell = {
  content: string
  position: Position
  multiColumn?: {
    columnSpecification: {
      position: Position
      specification: ColumnDefinition[]
    }
    span: number
    position: Position
    preamble: Position
    postamble: Position
  }
}

export type CellSeparator = Position
export type RowSeparator = Position

type ParsedRow = {
  position: Position
  cells: ParsedCell[]
  cellSeparators: CellSeparator[]
  hlines: HLineData[]
}

type ParsedTableBody = {
  rows: ParsedRow[]
  rowSeparators: RowSeparator[]
}

function hasCommentDescendant(node: SyntaxNode): boolean {
  let found = false
  node.cursor().iterate(ref => {
    if (ref.type.is('Comment')) {
      found = true
      return false
    }
  })
  return found
}

function parseTabularBody(
  node: SyntaxNode,
  state: EditorState
): ParsedTableBody {
  const firstChild = node.firstChild
  const body: ParsedTableBody = {
    rows: [
      {
        cells: [],
        hlines: [],
        cellSeparators: [],
        position: { from: node.from, to: node.from },
      },
    ],
    rowSeparators: [],
  }
  getLastRow().cells.push({
    content: '',
    position: { from: node.from, to: node.from },
  })
  function getLastRow() {
    return body.rows[body.rows.length - 1]
  }
  function getLastCell(): ParsedCell | undefined {
    return getLastRow().cells[getLastRow().cells.length - 1]
  }
  // Buffer whitespace and comments after cell content so trailing comments
  // stay outside cell.position.to (and are not escaped as \% on edit).
  let pendingTrailing = ''
  let pendingTrailingHasComment = false
  const resetPendingTrailing = () => {
    pendingTrailing = ''
    pendingTrailingHasComment = false
  }
  for (
    let currentChild: SyntaxNode | null = firstChild;
    currentChild;
    currentChild = currentChild.nextSibling
  ) {
    if (isRowSeparator(currentChild)) {
      resetPendingTrailing()
      const lastRow = getLastRow()
      body.rows.push({
        cells: [],
        hlines: [],
        cellSeparators: [],
        position: { from: currentChild.to, to: currentChild.to },
      })
      lastRow.position.to = currentChild.to
      body.rowSeparators.push({ from: currentChild.from, to: currentChild.to })
      getLastRow().cells.push({
        content: '',
        position: { from: currentChild.to, to: currentChild.to },
      })
      continue
    } else if (currentChild.type.is('Ampersand')) {
      resetPendingTrailing()
      // Add another cell
      getLastRow().cells.push({
        content: '',
        position: { from: currentChild.to, to: currentChild.to },
      })
      getLastRow().cellSeparators.push({
        from: currentChild.from,
        to: currentChild.to,
      })
    } else if (isMultiColumn(currentChild)) {
      resetPendingTrailing()
      // do stuff
      const multiColumn = currentChild
        .getChild('KnownCommand')!
        .getChild('MultiColumn')!
      const columnArgument = multiColumn
        .getChild('ColumnArgument')
        ?.getChild('ShortTextArgument')
        ?.getChild('ShortArg')
      const spanArgument = multiColumn
        .getChild('SpanArgument')
        ?.getChild('ShortTextArgument')
        ?.getChild('ShortArg')
      const tabularArgument = multiColumn
        .getChild('TabularArgument')
        ?.getChild('TabularContent')
      if (!columnArgument) {
        throw new Error(
          'Invalid multicolumn definition: missing column specification argument'
        )
      }
      if (!spanArgument) {
        throw new Error(
          'Invalid multicolumn definition: missing colspan argument'
        )
      }
      if (!tabularArgument) {
        throw new Error('Invalid multicolumn definition: missing cell content')
      }
      if (getLastCell()?.content.trim()) {
        throw new Error(
          'Invalid multicolumn definition: multicolumn must be at the start of a cell'
        )
      }
      const columnSpecification = parseColumnSpecifications(
        state.sliceDoc(columnArgument.from, columnArgument.to)
      )
      const span = parseInt(state.sliceDoc(spanArgument.from, spanArgument.to))
      const cellContent = state.sliceDoc(
        tabularArgument.from,
        tabularArgument.to
      )
      if (
        state.sliceDoc(currentChild.from, currentChild.to).includes('%') &&
        hasCommentDescendant(currentChild)
      ) {
        throw new Error('Comments inside a table cell are not supported')
      }
      if (!getLastCell()) {
        getLastRow().cells.push({
          content: '',
          position: { from: currentChild.from, to: currentChild.from },
        })
      }
      const lastCell = getLastCell()!
      lastCell.multiColumn = {
        columnSpecification: {
          position: { from: columnArgument.from, to: columnArgument.to },
          specification: columnSpecification,
        },
        span,
        preamble: {
          from: currentChild.from,
          to: tabularArgument.from,
        },
        postamble: {
          from: tabularArgument.to,
          to: currentChild.to,
        },
        position: { from: currentChild.from, to: currentChild.to },
      }
      lastCell.content = cellContent
      lastCell.position.from = tabularArgument.from
      lastCell.position.to = tabularArgument.to
    } else if (
      currentChild.type.is('NewLine') ||
      currentChild.type.is('Whitespace') ||
      currentChild.type.is('Comment') ||
      currentChild.type.is('BlankLine')
    ) {
      const lastCell = getLastCell()
      if (!lastCell?.multiColumn) {
        if (lastCell) {
          if (lastCell.content.trim() === '') {
            lastCell.position.from = currentChild.to
            lastCell.position.to = currentChild.to
          } else {
            pendingTrailing += state.sliceDoc(
              currentChild.from,
              currentChild.to
            )
            if (currentChild.type.is('Comment')) {
              pendingTrailingHasComment = true
            }
          }
        }
      }
      // Try to preserve whitespace by skipping past it when locating cells
    } else if (isHLine(currentChild)) {
      resetPendingTrailing()
      const lastCell = getLastCell()
      if (lastCell?.content.trim()) {
        throw new Error('\\hline must be at the start of a row')
      }
      // push start of cell past the hline
      if (lastCell) {
        lastCell.position.from = currentChild.to
        lastCell.position.to = currentChild.to
      }
      const lastRow = getLastRow()
      lastRow.hlines.push({
        position: { from: currentChild.from, to: currentChild.to },
        // They will always be at the top, we patch the bottom border later.
        atBottom: false,
      })
    } else {
      // Add to the last cell
      if (pendingTrailingHasComment) {
        throw new Error('Comments inside a table cell are not supported')
      }
      if (!getLastCell()) {
        getLastRow().cells.push({
          content: '',
          position: { from: currentChild.from, to: currentChild.from },
        })
      }
      const lastCell = getLastCell()!
      if (pendingTrailing) {
        lastCell.content += pendingTrailing
        resetPendingTrailing()
      }
      const tokenText = state.sliceDoc(currentChild.from, currentChild.to)
      if (tokenText.includes('%') && hasCommentDescendant(currentChild)) {
        throw new Error('Comments inside a table cell are not supported')
      }
      const trimmedLen = tokenText.trimEnd().length
      if (trimmedLen === 0) {
        if (lastCell.content.trim() === '') {
          lastCell.position.from = currentChild.to
          lastCell.position.to = currentChild.to
        } else {
          pendingTrailing += tokenText
        }
      } else {
        lastCell.content += tokenText.slice(0, trimmedLen)
        lastCell.position.to = currentChild.from + trimmedLen
        if (trimmedLen < tokenText.length) {
          pendingTrailing = tokenText.slice(trimmedLen)
        }
      }
    }
    getLastRow().position.to = currentChild.to
  }
  const lastRow = getLastRow()
  if (
    body.rows.length > 1 &&
    lastRow.cells.length === 1 &&
    lastRow.cells[0].content.trim() === ''
  ) {
    // Remove the last row if it's empty, but move hlines up to previous row
    const hlines = lastRow.hlines.map(hline => ({ ...hline, atBottom: true }))
    body.rows.pop()
    getLastRow().hlines.push(...hlines)
    const lastLineContents = state.sliceDoc(
      lastRow.position.from,
      lastRow.position.to
    )
    const lastLineOffset =
      lastLineContents.length - lastLineContents.trimEnd().length
    getLastRow().position.to = lastRow.position.to - lastLineOffset
  }
  return body
}

export type ParsedTableData = {
  table: TableData
  cellPositions: CellPosition[][]
  specification: { from: number; to: number }
  rowPositions: RowPosition[]
  rowSeparators: RowSeparator[]
  cellSeparators: CellSeparator[][]
}

export function generateTable(
  node: SyntaxNode,
  state: EditorState
): ParsedTableData {
  const specification = node
    .getChild('BeginEnv')
    ?.getChild('TextArgument')
    ?.getChild('LongArg')

  if (!specification) {
    throw new Error('Missing column specification')
  }
  const columns = parseColumnSpecifications(
    state.sliceDoc(specification.from, specification.to)
  )
  const body = node.getChild('Content')?.getChild('TabularContent')
  if (!body) {
    throw new Error('Missing table body')
  }
  const tableData = parseTabularBody(body, state)
  const cellPositions = tableData.rows.map(row =>
    row.cells.map(cell => cell.multiColumn?.position ?? cell.position)
  )
  const cellSeparators = tableData.rows.map(row => row.cellSeparators)
  const rowPositions = tableData.rows.map(row => ({
    ...row.position,
    hlines: row.hlines.map(hline => hline.position),
  }))
  const rows = tableData.rows.map(row => ({
    cells: row.cells.map(cell => {
      const cellData: CellData = {
        content: cell.content,
        from: cell.position.from,
        to: cell.position.to,
      }
      if (cell.multiColumn) {
        cellData.multiColumn = {
          columns: {
            specification: cell.multiColumn.columnSpecification.specification,
            from: cell.multiColumn.columnSpecification.position.from,
            to: cell.multiColumn.columnSpecification.position.to,
          },
          columnSpan: cell.multiColumn.span,
          from: cell.multiColumn.position.from,
          to: cell.multiColumn.position.to,
          preamble: {
            from: cell.multiColumn.preamble.from,
            to: cell.multiColumn.preamble.to,
          },
          postamble: {
            from: cell.multiColumn.postamble.from,
            to: cell.multiColumn.postamble.to,
          },
        }
      }
      return cellData
    }),
    borderTop: row.hlines.filter(hline => !hline.atBottom).length,
    borderBottom: row.hlines.filter(hline => hline.atBottom).length,
  }))
  const table = new TableData(rows, columns)
  return {
    table,
    cellPositions,
    specification,
    rowPositions,
    rowSeparators: tableData.rowSeparators,
    cellSeparators,
  }
}

export const validateParsedTable = (parseResult: ParsedTableData) => {
  for (const row of parseResult.table.rows) {
    const rowLength = row.cells.reduce(
      (acc, cell) => acc + (cell.multiColumn?.columnSpan ?? 1),
      0
    )
    for (const cell of row.cells) {
      if (
        cell.multiColumn?.columns.specification &&
        cell.multiColumn.columns.specification.length !== 1
      ) {
        return false
      }
    }
    if (rowLength !== parseResult.table.columns.length) {
      return false
    }
  }
  return true
}

export function parseTableEnvironment(tableNode: SyntaxNode) {
  const tableEnvironment: TableEnvironmentData = {
    table: { from: tableNode.from, to: tableNode.to },
  }
  tableNode.cursor().iterate(({ type, from, to }) => {
    if (tableEnvironment.caption && tableEnvironment.label) {
      // Stop looking once we've found both caption and label
      return false
    }
    if (type.is('Caption')) {
      tableEnvironment.caption = { from, to }
    } else if (type.is('Label')) {
      tableEnvironment.label = { from, to }
    }
  })
  return tableEnvironment
}
