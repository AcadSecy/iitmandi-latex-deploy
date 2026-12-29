import { expect } from 'chai'
import { render, fireEvent } from '@testing-library/react'
import { EventEmitter } from 'events'
import { EditorSelection, EditorState, SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, indentUnit, syntaxTree } from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import {
  AddCommentOperation,
  Range,
  StringFileData,
} from 'overleaf-editor-core'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { toggleRanges } from '@/features/source-editor/commands/ranges'
import {
  indentDecrease,
  indentIncrease,
  toggleBulletList,
  toggleNumberedList,
} from '@/features/source-editor/extensions/toolbar/commands'
import {
  findCurrentSectionHeadingLevel,
  setSectionHeadingLevel,
} from '@/features/source-editor/extensions/toolbar/sections'
import { visualKeymap } from '@/features/source-editor/extensions/visual/visual-keymap'
import { listItemMarker } from '@/features/source-editor/extensions/visual/list-item-marker'
import {
  displayTableCellContent,
  filterTableCellInput,
  formatTableCellContentForWrite,
  generateTable,
  parseTableEnvironment,
  validateParsedTable,
} from '@/features/source-editor/components/table-generator/utils'
import {
  BorderTheme,
  insertColumn,
  insertRow,
  mergeCells,
  moveCaption,
  removeCaption,
  removeColumnWidths,
  removeRowOrColumns,
  setAlignment,
  setBorders,
  setColumnWidth,
  unmergeCells,
} from '@/features/source-editor/components/table-generator/toolbar/commands'
import {
  SelectionContextProvider,
  TableSelection,
} from '@/features/source-editor/components/table-generator/contexts/selection-context'
import { Positions } from '@/features/source-editor/components/table-generator/tabular'
import { Table } from '@/features/source-editor/components/table-generator/table'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { TableProvider } from '@/features/source-editor/components/table-generator/contexts/table-context'
import { TabularProvider } from '@/features/source-editor/components/table-generator/contexts/tabular-context'
import { EditingContextProvider } from '@/features/source-editor/components/table-generator/contexts/editing-context'
import {
  historyOT,
  setTrackChangesUserId,
} from '@/features/source-editor/extensions/history-ot'
import { historyOTType } from '@/features/ide-react/editor/share-js-history-ot-type'

// Deterministic Mulberry32 PRNG for reproducible property runs
function makeRng(seed: number) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function countUnescapedBraces(s: string): number {
  let depth = 0
  let inComment = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inComment) {
      if (ch === '\n') inComment = false
      continue
    }
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '%') {
      inComment = true
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}') depth--
  }
  return depth
}

function extractComments(s: string): string[] {
  const comments: string[] = []
  let inComment = false
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (inComment) {
      if (ch === '\n') {
        comments.push(cur)
        cur = ''
        inComment = false
      } else {
        cur += ch
      }
    } else if (ch === '\\') {
      i++
    } else if (ch === '%') {
      inComment = true
      cur = '%'
    }
  }
  if (inComment) comments.push(cur)
  return comments
}

function withView(
  doc: string,
  selection: EditorSelection | SelectionRange,
  fn: (view: EditorView) => void,
  parseAll = true
) {
  const editorSelection =
    selection instanceof SelectionRange
      ? EditorSelection.create([selection])
      : selection
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: editorSelection,
      extensions: [LaTeXLanguage, visualKeymap, listItemMarker],
    }),
  })
  try {
    if (parseAll) {
      ensureSyntaxTree(view.state, doc.length, 5000)
    }
    fn(view)
    return view.state.doc.toString()
  } finally {
    view.destroy()
  }
}

function parseFirstTable(view: EditorView) {
  ensureSyntaxTree(view.state, view.state.doc.length, 5000)
  let foundTabular: SyntaxNode | null = null
  let foundTable: SyntaxNode | null = null
  syntaxTree(view.state).iterate({
    enter(ref) {
      if (ref.type.is('TableEnvironment')) foundTable = ref.node
      if (ref.type.is('TabularEnvironment')) {
        foundTabular = ref.node
        return false
      }
    },
  })
  const tabularNode = foundTabular as SyntaxNode | null
  const tableNode = foundTable as SyntaxNode | null
  if (!tabularNode) {
    throw new Error(
      `No TabularEnvironment found in:\n${view.state.doc.toString()}`
    )
  }
  const parsed = generateTable(tabularNode, view.state)
  const positions: Positions = {
    cells: parsed.cellPositions,
    columnDeclarations: parsed.specification,
    rowPositions: parsed.rowPositions,
    tabular: { from: tabularNode.from, to: tabularNode.to },
  }
  const tableEnv = tableNode ? parseTableEnvironment(tableNode) : undefined
  return { parsed, positions, tableEnv, tabularNode, tableNode }
}

const SENTINEL_PRE = '<<<KEEP_PRE हिंदी \\input{pre} $e=mc^2$ % pre\n>>>'
const SENTINEL_POST = '<<<KEEP_POST छात्रों \\input{post} % post\n>>>'

describe('Visual editor source preservation', function () {
  this.timeout(20000)

  describe('lists: toggling off preserves surrounding lines, comments, and Hindi', function () {
    it('does not eat previous newlines or comment out items in tab-indented lists', function () {
      const doc = [
        'keep line',
        '\\begin{itemize}',
        '\t\\item one',
        '\t\\item हिंदी दो',
        '\\end{itemize}',
        'after',
      ].join('\n')
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('one')),
        toggleBulletList
      )
      expect(after).to.equal('keep line\none\nहिंदी दो\nafter')
    })

    it('keeps comments on \\begin and \\item lines separate from item text', function () {
      const doc =
        '\\begin{enumerate} % begin comment\n\t\\item हिंदी % item note\n\t\\item \\input{sec1}\n\\end{enumerate} % end comment'
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('हिंदी')),
        toggleNumberedList
      )
      expect(extractComments(after)).to.deep.equal([
        '% begin comment',
        '% item note',
        '% end comment',
      ])
      expect(after).to.include('हिंदी')
      expect(after).to.include('\\input{sec1}')
    })

    it('keeps the newline after a nested list when toggling off a tab-indented outer list', function () {
      const doc = [
        '\\begin{itemize}',
        '\t\\item a % keep',
        '\t\\begin{itemize}',
        '\t\t\\item b',
        '\t\\end{itemize}',
        '\t\\item c',
        '\\end{itemize}',
      ].join('\n')
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('c')),
        toggleBulletList
      )
      expect(extractComments(after)).to.deep.equal(['% keep'])
      expect(after).to.include('\\end{itemize}\nc')
    })

    it('removes only one tab when indentUnit is 4 spaces', function () {
      const doc =
        'prev\n\\begin{itemize}\n\t\\item a\n\t\\item b\n\\end{itemize}'
      const view = new EditorView({
        state: EditorState.create({
          doc,
          selection: EditorSelection.cursor(doc.lastIndexOf('a')),
          extensions: [LaTeXLanguage, indentUnit.of('    ')],
        }),
      })
      try {
        ensureSyntaxTree(view.state, doc.length, 5000)
        toggleBulletList(view)
        expect(view.state.doc.toString()).to.equal('prev\na\nb')
      } finally {
        view.destroy()
      }
    })
  })

  describe('headings: setting a heading level never comments out the closing brace', function () {
    it('places the closing brace before a trailing comment when cursor is on the text', function () {
      const doc = 'Intro हिंदी % keep comment\nNext'
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('Intro') + 2),
        v => setSectionHeadingLevel(v, 'section')
      )
      expect(after).to.equal('\\section{Intro हिंदी} % keep comment\nNext')
      expect(extractComments(after)).to.deep.equal(['% keep comment'])
      expect(countUnescapedBraces(after)).to.equal(0)
    })

    it('leaves a comment-only line untouched', function () {
      const doc = '% just a comment हिंदी\nNext'
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('comment')),
        v => setSectionHeadingLevel(v, 'section')
      )
      expect(after).to.equal(doc)
    })

    it('leaves text untouched when the cursor is inside a trailing comment', function () {
      const doc = 'Intro % keep comment\nNext'
      const after = withView(
        doc,
        EditorSelection.cursor(doc.indexOf('keep')),
        v => setSectionHeadingLevel(v, 'subsection')
      )
      expect(after).to.equal(doc)
    })

    it('still includes escaped percent signs in the heading', function () {
      const doc = 'Score 50\\% done\nNext'
      const after = withView(doc, EditorSelection.cursor(2), v =>
        setSectionHeadingLevel(v, 'section')
      )
      expect(after).to.equal('\\section{Score 50\\% done}\nNext')
    })

    it('recognizes a heading past 3KB in a document not yet parsed to the cursor', function () {
      const prefix =
        '\\documentclass{article}\n\\begin{document}\n' +
        'x '.repeat(2000) +
        '\n'
      const raw = prefix + '\\section{Ti|tle}\n\\end{document}'
      const cursor = raw.indexOf('|')
      const doc = raw.replace('|', '')
      const after = withView(
        doc,
        EditorSelection.cursor(cursor),
        v => setSectionHeadingLevel(v, 'subsection'),
        false
      )
      expect(after.slice(prefix.length)).to.equal(
        '\\subsection{Title}\n\\end{document}'
      )
    })

    it('does not parse ahead on an unparsed document when reading the current heading level', function () {
      const prefix =
        '\\documentclass{article}\n\\begin{document}\n' +
        'छात्रों का अध्ययन $x^2$ \\% note\n'.repeat(3000)
      const raw = prefix + '\\section{Ti|tle}\n\\end{document}'
      const cursor = raw.indexOf('|')
      const doc = raw.replace('|', '')
      const state = EditorState.create({
        doc,
        selection: EditorSelection.cursor(cursor),
        extensions: [LaTeXLanguage],
      })
      const parsedBefore = syntaxTree(state).length
      expect(parsedBefore).to.be.lessThan(cursor)
      findCurrentSectionHeadingLevel(state)
      expect(syntaxTree(state).length).to.equal(parsedBefore)
    })

    it('leaves a multi-line selection spanning a comment untouched when setting a heading', function () {
      const cases = [
        'foo % keep note\nbar\nNext',
        'छात्र % टिप्पणी\nअध्ययन\nअगला',
        'foo\n% mid line\nbar',
        'foo\n\nbar',
        'foo\n \t \nbar',
      ]
      for (const doc of cases) {
        const end =
          doc.includes('\nNext') || doc.includes('\nअगला')
            ? doc.lastIndexOf('\n')
            : doc.length
        expect(
          withView(doc, EditorSelection.range(0, end), v =>
            setSectionHeadingLevel(v, 'section')
          ),
          doc
        ).to.equal(doc)
        // Backward selection behaves identically
        expect(
          withView(doc, EditorSelection.range(end, 0), v =>
            setSectionHeadingLevel(v, 'section')
          ),
          `backward: ${doc}`
        ).to.equal(doc)
      }
      // \verb|%| is not treated as a comment by rangeTouchesComment
      const verbDoc = '\\verb|%| hello\nworld'
      expect(
        withView(verbDoc, EditorSelection.range(0, verbDoc.length), v =>
          setSectionHeadingLevel(v, 'section')
        )
      ).to.equal('\\section{\\verb|%| hello\nworld}\n')
    })

    it('treats \\verb|%|, 100\\\\%, and comments accurately when setting headings', function () {
      const verbDoc = '\\verb|%| hello\nNext'
      expect(
        withView(verbDoc, EditorSelection.cursor(10), v =>
          setSectionHeadingLevel(v, 'section')
        )
      ).to.equal('\\section{\\verb|%| hello}\nNext')

      const breakDoc = 'Done 100\\\\% real comment\nNext'
      expect(
        withView(breakDoc, EditorSelection.cursor(2), v =>
          setSectionHeadingLevel(v, 'section')
        )
      ).to.equal('\\section{Done 100\\\\}% real comment\nNext')
    })
  })

  describe('tables: comments, captions, booktabs, multicolumn, and paste preserve unrelated source', function () {
    it('excludes trailing cell comments from cell edits so they are not escaped as \\%', function () {
      const doc =
        '\\begin{tabular}{cc}\na % cell note\n & हिंदी \\\\\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed } = parseFirstTable(view)
        const cell = parsed.table.getCell(0, 0)
        const shown = displayTableCellContent(
          cell.content,
          parsed.table.columns[0]
        )
        expect(shown).to.equal('a')
        const filtered = filterTableCellInput(shown + 'x').content
        const written = formatTableCellContentForWrite(
          filtered,
          cell.content,
          parsed.table.columns[0]
        )
        view.dispatch({
          changes: { from: cell.from, to: cell.to, insert: written },
        })
        const after = view.state.doc.toString()
        expect(after).to.equal(
          '\\begin{tabular}{cc}\nax % cell note\n & हिंदी \\\\\n\\end{tabular}'
        )
      } finally {
        view.destroy()
      }
    })

    it('falls back instead of exposing a comment written in the middle of a cell', function () {
      const doc =
        '\\begin{tabular}{cc}\na % mid note\nmore & b \\\\\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        expect(() => parseFirstTable(view)).to.throw()
      } finally {
        view.destroy()
      }
    })

    it('preserves comments outside \\multicolumn when merging cells', function () {
      const doc =
        '\\begin{tabular}{ccc}\na % note\n & b & c \\\\\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed } = parseFirstTable(view)
        mergeCells(
          view,
          new TableSelection({ row: 0, cell: 0 }, { row: 0, cell: 1 }),
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(extractComments(after)).to.deep.equal(['% note'])
        expect(countUnescapedBraces(after)).to.equal(0)
        expect(after).to.include('\\multicolumn{2}{c}{a b}')
      } finally {
        view.destroy()
      }
    })

    it('keeps caption and label inside \\begin{table}...\\end{table} when they share a line with tabular', function () {
      for (const target of ['above', 'below'] as const) {
        const doc = `${SENTINEL_PRE}\n\\begin{table}\\begin{tabular}{c}a\\\\\\end{tabular}\\end{table}\n${SENTINEL_POST}`
        const view = new EditorView({
          state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
        })
        try {
          const { positions, tableEnv } = parseFirstTable(view)
          moveCaption(view, positions, target, tableEnv)
          const after = view.state.doc.toString()
          expect(after.startsWith(SENTINEL_PRE + '\n')).to.equal(true)
          expect(after.endsWith('\n' + SENTINEL_POST)).to.equal(true)
          expect(after.indexOf('\\caption')).to.be.greaterThan(
            after.indexOf('\\begin{table}')
          )
          expect(after.indexOf('\\caption')).to.be.lessThan(
            after.indexOf('\\end{table}')
          )
        } finally {
          view.destroy()
        }
      }
    })

    it('keeps caption inside \\begin{table}...\\end{table} at file start and file end', function () {
      const startDoc =
        '\\begin{table}\\begin{tabular}{c}a\\\\\\end{tabular}\\end{table}'
      for (const target of ['above', 'below'] as const) {
        const view = new EditorView({
          state: EditorState.create({
            doc: startDoc,
            extensions: [LaTeXLanguage],
          }),
        })
        try {
          const { positions, tableEnv } = parseFirstTable(view)
          moveCaption(view, positions, target, tableEnv)
          const after = view.state.doc.toString()
          expect(after.indexOf('\\caption')).to.be.greaterThan(
            after.indexOf('\\begin{table}')
          )
          expect(after.indexOf('\\caption')).to.be.lessThan(
            after.indexOf('\\end{table}')
          )
        } finally {
          view.destroy()
        }
      }
    })

    it('keeps \\bottomrule when deleting the last row of a booktabs table', function () {
      const doc = [
        '\\begin{tabular}{cc}',
        '\\toprule',
        'a & b \\\\',
        '\\midrule',
        'c & d \\\\',
        'e & f \\\\',
        '\\bottomrule',
        '\\end{tabular}',
      ].join('\n')
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed, positions } = parseFirstTable(view)
        removeRowOrColumns(
          view,
          new TableSelection({ row: 2, cell: 0 }, { row: 2, cell: 1 }),
          positions,
          parsed.cellSeparators,
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(after).to.include('\\bottomrule')
        const { parsed: p2 } = parseFirstTable(view)
        expect(validateParsedTable(p2)).to.equal(true)
        expect(p2.table.getBorderTheme()).to.equal(BorderTheme.BOOKTABS)
      } finally {
        view.destroy()
      }
    })

    it('widens a \\multicolumn cell instead of shifting columns when inserting a column across it', function () {
      const doc =
        '\\begin{tabular}{ccc}\n\\multicolumn{2}{c}{AB} & C \\\\\na & b & c \\\\\n\\end{tabular}'
      // insert right of row 1 col 0 (between col 0 and col 1)
      let view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed, positions } = parseFirstTable(view)
        insertColumn(
          view,
          new TableSelection({ row: 1, cell: 0 }),
          positions,
          true,
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(after).to.include('\\multicolumn{3}{c}{AB} & C \\\\')
        const p2 = parseFirstTable(view).parsed
        expect(validateParsedTable(p2)).to.equal(true)
        expect(
          p2.table.rows.map(r => r.cells.map(c => c.content.trim()))
        ).to.deep.equal([
          ['AB', 'C'],
          ['a', '', 'b', 'c'],
        ])
      } finally {
        view.destroy()
      }

      // insert left of row 1 col 1 (also between col 0 and col 1)
      view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed, positions } = parseFirstTable(view)
        insertColumn(
          view,
          new TableSelection({ row: 1, cell: 1 }),
          positions,
          false,
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(after).to.include('\\multicolumn{3}{c}{AB} & C \\\\')
        const p2 = parseFirstTable(view).parsed
        expect(validateParsedTable(p2)).to.equal(true)
        expect(
          p2.table.rows.map(r => r.cells.map(c => c.content.trim()))
        ).to.deep.equal([
          ['AB', 'C'],
          ['a', '', 'b', 'c'],
        ])
      } finally {
        view.destroy()
      }
    })

    it('does not wipe the next row when pasting spreadsheet text with a trailing newline', function () {
      const doc = '\\begin{tabular}{cc}\na & b \\\\\nc & d \\\\\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      const { parsed, tabularNode, tableNode } = parseFirstTable(view)
      const { container } = render(
        <CodeMirrorViewContext.Provider value={view}>
          <TabularProvider>
            <TableProvider
              tabularNode={tabularNode}
              tableData={parsed}
              doc={view.state.doc}
              tableNode={tableNode}
              view={view}
            >
              <SelectionContextProvider>
                <EditingContextProvider>
                  <Table />
                </EditingContextProvider>
              </SelectionContextProvider>
            </TableProvider>
          </TabularProvider>
        </CodeMirrorViewContext.Provider>
      )
      try {
        const firstCell = container.querySelector('.table-generator-cell')!
        fireEvent.mouseDown(firstCell, { button: 0 })
        fireEvent.mouseUp(firstCell)
        const pasteEvent = new window.Event('paste', {
          bubbles: true,
          cancelable: true,
        }) as ClipboardEvent
        Object.defineProperty(pasteEvent, 'clipboardData', {
          value: { getData: () => 'new\r\n' },
        })
        firstCell.dispatchEvent(pasteEvent)
        const after = view.state.doc.toString()
        expect(after).to.equal(
          '\\begin{tabular}{cc}\nnew & b \\\\\nc & d \\\\\n\\end{tabular}'
        )
      } finally {
        view.destroy()
      }
    })

    it('preserves row boundaries on multi-row CRLF spreadsheet paste', function () {
      const doc =
        '\\begin{tabular}{cc}\na & b \\\\\nc & d \\\\\ne & f \\\\\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      const { parsed, tabularNode, tableNode } = parseFirstTable(view)
      const { container } = render(
        <CodeMirrorViewContext.Provider value={view}>
          <TabularProvider>
            <TableProvider
              tabularNode={tabularNode}
              tableData={parsed}
              doc={view.state.doc}
              tableNode={tableNode}
              view={view}
            >
              <SelectionContextProvider>
                <EditingContextProvider>
                  <Table />
                </EditingContextProvider>
              </SelectionContextProvider>
            </TableProvider>
          </TabularProvider>
        </CodeMirrorViewContext.Provider>
      )
      try {
        const firstCell = container.querySelector('.table-generator-cell')!
        fireEvent.mouseDown(firstCell, { button: 0 })
        fireEvent.mouseUp(firstCell)
        const pasteEvent = new window.Event('paste', {
          bubbles: true,
          cancelable: true,
        }) as ClipboardEvent
        Object.defineProperty(pasteEvent, 'clipboardData', {
          value: { getData: () => 'r1c1\tr1c2\r\nr2c1\tr2c2\r\n' },
        })
        firstCell.dispatchEvent(pasteEvent)
        expect(view.state.doc.toString()).to.equal(
          '\\begin{tabular}{cc}\nr1c1 & r1c2 \\\\\nr2c1 & r2c2 \\\\\ne & f \\\\\n\\end{tabular}'
        )
      } finally {
        view.destroy()
      }

      // Also verify CR-only, trailing double newline, empty CRLF, and Hindi
      for (const [payload, expected] of [
        [
          'x\ry\r',
          '\\begin{tabular}{cc}\nx & b \\\\\ny & d \\\\\ne & f \\\\\n\\end{tabular}',
        ],
        [
          'x\n\n',
          '\\begin{tabular}{cc}\nx & b \\\\\n & d \\\\\ne & f \\\\\n\\end{tabular}',
        ],
        [
          '\r\n',
          '\\begin{tabular}{cc}\n & b \\\\\nc & d \\\\\ne & f \\\\\n\\end{tabular}',
        ],
        [
          'हिंदी\tक्षेत्र\r\nज़िन्दगी\tनहीं\r\n',
          '\\begin{tabular}{cc}\nहिंदी & क्षेत्र \\\\\nज़िन्दगी & नहीं \\\\\ne & f \\\\\n\\end{tabular}',
        ],
      ] as const) {
        const v = new EditorView({
          state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
        })
        const p = parseFirstTable(v)
        const r = render(
          <CodeMirrorViewContext.Provider value={v}>
            <TabularProvider>
              <TableProvider
                tabularNode={p.tabularNode}
                tableData={p.parsed}
                doc={v.state.doc}
                tableNode={p.tableNode}
                view={v}
              >
                <SelectionContextProvider>
                  <EditingContextProvider>
                    <Table />
                  </EditingContextProvider>
                </SelectionContextProvider>
              </TableProvider>
            </TabularProvider>
          </CodeMirrorViewContext.Provider>
        )
        try {
          const fc = r.container.querySelector('.table-generator-cell')!
          fireEvent.mouseDown(fc, { button: 0 })
          fireEvent.mouseUp(fc)
          const ev = new window.Event('paste', {
            bubbles: true,
            cancelable: true,
          }) as ClipboardEvent
          Object.defineProperty(ev, 'clipboardData', {
            value: { getData: () => payload },
          })
          fc.dispatchEvent(ev)
          expect(v.state.doc.toString()).to.equal(expected)
        } finally {
          r.unmount()
          v.destroy()
        }
      }
    })

    it('falls back for comments nested inside a cell command or \\multicolumn, while allowing \\%', function () {
      const nestedCmdDoc =
        '\\begin{tabular}{cc}\n\\textbf{a % note\nb} & c \\\\\n\\end{tabular}'
      const cmdView = new EditorView({
        state: EditorState.create({
          doc: nestedCmdDoc,
          extensions: [LaTeXLanguage],
        }),
      })
      try {
        expect(() => parseFirstTable(cmdView)).to.throw()
      } finally {
        cmdView.destroy()
      }

      const nestedMultiDoc =
        '\\begin{tabular}{cc}\n\\multicolumn{2}{c}{a % note\nb} \\\\\n\\end{tabular}'
      const multiView = new EditorView({
        state: EditorState.create({
          doc: nestedMultiDoc,
          extensions: [LaTeXLanguage],
        }),
      })
      try {
        expect(() => parseFirstTable(multiView)).to.throw()
      } finally {
        multiView.destroy()
      }

      const trailingMultiDoc =
        '\\begin{tabular}{cc}\n\\multicolumn{2}{c}{a % note\n} \\\\\n\\end{tabular}'
      const trailingMultiView = new EditorView({
        state: EditorState.create({
          doc: trailingMultiDoc,
          extensions: [LaTeXLanguage],
        }),
      })
      try {
        expect(() => parseFirstTable(trailingMultiView)).to.throw()
      } finally {
        trailingMultiView.destroy()
      }

      const escapedDoc =
        '\\begin{tabular}{cc}\n\\textbf{50\\%} % keep\n & \\verb|%| \\\\\n\\end{tabular}'
      const escView = new EditorView({
        state: EditorState.create({
          doc: escapedDoc,
          extensions: [LaTeXLanguage],
        }),
      })
      try {
        const { parsed } = parseFirstTable(escView)
        expect(validateParsedTable(parsed)).to.equal(true)
        expect(parsed.table.getCell(0, 0).content).to.equal('\\textbf{50\\%}')
        expect(parsed.table.getCell(0, 1).content).to.equal('\\verb|%|')
      } finally {
        escView.destroy()
      }
    })

    it('does not insert an extra blank line when merging the last row without \\\\', function () {
      const doc = '\\begin{tabular}{cc}\na % c1\n & b\n\\end{tabular}'
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed } = parseFirstTable(view)
        mergeCells(
          view,
          new TableSelection({ row: 0, cell: 0 }, { row: 0, cell: 1 }),
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(after).to.equal(
          '\\begin{tabular}{cc}\n\\multicolumn{2}{c}{a b} % c1\n\\end{tabular}'
        )
      } finally {
        view.destroy()
      }
    })

    it('widens spaced and staggered \\multicolumn spans when inserting a column', function () {
      const doc = [
        '\\begin{tabular}{cccc}',
        '\\multicolumn{ 2 }{c}{AB} & \\multicolumn{2}{c}{CD} \\\\',
        '1 & \\multicolumn{2}{c}{23} & 4 \\\\',
        'a & b & c & d \\\\',
        '\\end{tabular}',
      ].join('\n')
      const view = new EditorView({
        state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
      })
      try {
        const { parsed, positions } = parseFirstTable(view)
        insertColumn(
          view,
          new TableSelection({ row: 2, cell: 1 }),
          positions,
          true,
          parsed.table
        )
        const after = view.state.doc.toString()
        expect(after).to.include(
          '\\multicolumn{ 2 }{c}{AB} & & \\multicolumn{2}{c}{CD}'
        )
        expect(after).to.include('\\multicolumn{3}{c}{23}')
        const p2 = parseFirstTable(view).parsed
        expect(validateParsedTable(p2)).to.equal(true)
      } finally {
        view.destroy()
      }
    })
  })

  describe('formatting: toggleRanges parses to the selection and refuses blank lines', function () {
    it('unbolds \\textbf past 3KB in a document not yet parsed to the cursor', function () {
      const prefix =
        '\\documentclass{article}\n\\begin{document}\n' +
        'x '.repeat(2000) +
        '\n'
      const raw = prefix + '\\textbf{<foo>}\n\\end{document}'
      const lo = raw.indexOf('<')
      const hi = raw.indexOf('>') - 1
      const doc = raw.replace(/[<>]/g, '')
      const after = withView(
        doc,
        EditorSelection.range(lo, hi),
        toggleRanges('\\textbf'),
        false
      )
      expect(after.slice(prefix.length)).to.equal('foo\n\\end{document}')
      expect(after.slice(0, prefix.length)).to.equal(prefix)
    })

    it('does not join two \\textbf commands across a blank line', function () {
      const raw = 'PRE \\textbf{a<b}\n\n\\textbf{c>d} POST'
      const lo = raw.indexOf('<')
      const hi = raw.indexOf('>') - 1
      const doc = raw.replace(/[<>]/g, '')
      const after = withView(
        doc,
        EditorSelection.range(lo, hi),
        toggleRanges('\\textbf')
      )
      expect(after).to.equal(doc)
    })

    it('does not wrap across a blank line containing spaces', function () {
      const raw = 'PRE <a\n   \nb> POST'
      const lo = raw.indexOf('<')
      const hi = raw.indexOf('>') - 1
      const doc = raw.replace(/[<>]/g, '')
      const after = withView(
        doc,
        EditorSelection.range(lo, hi),
        toggleRanges('\\textbf')
      )
      expect(after).to.equal(doc)
    })

    it('does not extend \\textbf right or left across a blank line', function () {
      const rightRaw = '\\textbf{a<b}\n \nc>'
      const rightDoc = rightRaw.replace(/[<>]/g, '')
      expect(
        withView(
          rightDoc,
          EditorSelection.range(
            rightRaw.indexOf('<'),
            rightRaw.indexOf('>') - 1
          ),
          toggleRanges('\\textbf')
        )
      ).to.equal(rightDoc)

      const leftRaw = '<a\n \n\\textbf{b>c}'
      const leftDoc = leftRaw.replace(/[<>]/g, '')
      expect(
        withView(
          leftDoc,
          EditorSelection.range(leftRaw.indexOf('<'), leftRaw.indexOf('>') - 1),
          toggleRanges('\\textbf')
        )
      ).to.equal(leftDoc)
    })

    it('handles empty documents, \\verb|%|, 100\\\\%, Hindi conjuncts, and 100KB documents safely', function () {
      expect(() =>
        withView('', EditorSelection.cursor(0), toggleRanges('\\textbf'))
      ).to.not.throw()
      expect(() =>
        withView('', EditorSelection.cursor(0), v =>
          setSectionHeadingLevel(v, 'section')
        )
      ).to.not.throw()
      expect(() =>
        withView('', EditorSelection.cursor(0), toggleBulletList)
      ).to.not.throw()
      expect(() =>
        withView('', EditorSelection.cursor(0), indentDecrease)
      ).to.not.throw()

      const verbRaw = '\\verb|a % b| <hello>'
      const verbDoc = verbRaw.replace(/[<>]/g, '')
      expect(
        withView(
          verbDoc,
          EditorSelection.range(verbRaw.indexOf('<'), verbRaw.indexOf('>') - 1),
          toggleRanges('\\textbf')
        )
      ).to.equal('\\verb|a % b| \\textbf{hello}')

      const hindiRaw = 'परीक्षा <नहीं क्षेत्र ज़िन्दगी> समाप्त'
      const hindiDoc = hindiRaw.replace(/[<>]/g, '')
      expect(
        withView(
          hindiDoc,
          EditorSelection.range(
            hindiRaw.indexOf('<'),
            hindiRaw.indexOf('>') - 1
          ),
          toggleRanges('\\textbf')
        )
      ).to.equal('परीक्षा \\textbf{नहीं क्षेत्र ज़िन्दगी} समाप्त')

      const bigPrefix =
        '\\documentclass{article}\n\\begin{document}\n' +
        'छात्रों का अध्ययन $x^2$ \\input{ch1} % cmt\n'.repeat(2500)
      const bigRaw = bigPrefix + '\\textbf{<हिंदी>}\n\\end{document}'
      const bigDoc = bigRaw.replace(/[<>]/g, '')
      const bigAfter = withView(
        bigDoc,
        EditorSelection.range(bigRaw.indexOf('<'), bigRaw.indexOf('>') - 1),
        toggleRanges('\\textbf'),
        false
      )
      expect(bigAfter.slice(bigPrefix.length)).to.equal(
        'हिंदी\n\\end{document}'
      )
    })

    it('leaves a multi-line selection spanning a comment untouched', function () {
      const doc = 'foo % keep note\nbar'
      expect(
        withView(
          doc,
          EditorSelection.range(0, doc.length),
          toggleRanges('\\textbf')
        )
      ).to.equal(doc)
      expect(
        withView(
          doc,
          EditorSelection.range(doc.length, 0),
          toggleRanges('\\textbf')
        )
      ).to.equal(doc)

      const hindiDoc = 'छात्र % टिप्पणी\nअध्ययन'
      expect(
        withView(
          hindiDoc,
          EditorSelection.range(0, hindiDoc.length),
          toggleRanges('\\textbf')
        )
      ).to.equal(hindiDoc)

      const endsAtPercent = 'foo %'
      expect(
        withView(
          endsAtPercent,
          EditorSelection.range(0, endsAtPercent.length),
          toggleRanges('\\textbf')
        )
      ).to.equal(endsAtPercent)

      const joinDoc = '\\textbf{a} % keep note\n\\textbf{b}'
      expect(
        withView(
          joinDoc,
          EditorSelection.range('\\textbf{'.length, joinDoc.length - 1),
          toggleRanges('\\textbf')
        )
      ).to.equal(joinDoc)

      // Multi-cursor: one valid range still formats while the comment-spanning range stays untouched
      const multiDoc = 'ok\nfoo % keep note\nbar'
      const multiAfter = withView(
        multiDoc,
        EditorSelection.create([
          EditorSelection.range(0, 2),
          EditorSelection.range(3, multiDoc.length),
        ]),
        toggleRanges('\\textbf')
      )
      expect(multiAfter).to.equal('\\textbf{ok}\nfoo % keep note\nbar')

      // \verb|%| has a different parent node from following text, so toggleRanges bails out safely
      const verbDoc = '\\verb|%| hello\nworld'
      expect(
        withView(
          verbDoc,
          EditorSelection.range(0, verbDoc.length),
          toggleRanges('\\textbf')
        )
      ).to.equal(verbDoc)

      // Escaped percent and line break before comment
      const escapedDoc = '50\\% done\nnext'
      expect(
        withView(
          escapedDoc,
          EditorSelection.range(0, escapedDoc.length),
          toggleRanges('\\textbf')
        )
      ).to.equal('\\textbf{50\\% done\nnext}')

      const breakCommentDoc = '100\\\\% note\nnext'
      expect(
        withView(
          breakCommentDoc,
          EditorSelection.range(0, breakCommentDoc.length),
          toggleRanges('\\textbf')
        )
      ).to.equal(breakCommentDoc)
    })

    it('unbolds <\\textbf{foo}> past 3KB when the braces are included in the selection', function () {
      const prefix =
        '\\documentclass{article}\n\\begin{document}\n' +
        'x '.repeat(2000) +
        '\n'
      const raw = prefix + '<\\textbf{foo}>\n\\end{document}'
      const doc = raw.replace(/[<>]/g, '')
      const after = withView(
        doc,
        EditorSelection.range(raw.indexOf('<'), raw.indexOf('>') - 1),
        toggleRanges('\\textbf'),
        false
      )
      expect(after.slice(prefix.length)).to.equal('foo\n\\end{document}')
    })
  })

  describe('property tests on random student documents', function () {
    const rng = makeRng(20261226)
    const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)]
    const randInt = (lo: number, hi: number) =>
      lo + Math.floor(rng() * (hi - lo + 1))

    function randomList(depth = 0): string {
      const env = pick(['itemize', 'enumerate', 'description'])
      const indent = pick(['  ', '\t']).repeat(depth)
      const unit = pick(['  ', '    ', '\t'])
      const items = randInt(1, 3)
      const lines: string[] = []
      const beginExtra = pick(['', ' % begin cmt'])
      const endExtra = pick(['', ' % end cmt'])
      lines.push(`${indent}\\begin{${env}}${beginExtra}`)
      for (let i = 0; i < items; i++) {
        const opt = env === 'description' ? `[Term ${i}]` : ''
        const body = pick([
          'Item text',
          'हिंदी मद',
          'a $x+1$ b',
          '\\input{sec1}',
          'text % item cmt',
          '',
        ])
        lines.push(`${indent}${unit}\\item${opt}${body ? ' ' + body : ''}`)
        if (depth === 0 && rng() < 0.35) {
          lines.push(randomList(1))
        }
      }
      lines.push(`${indent}\\end{${env}}${endExtra}`)
      return lines.join('\n')
    }

    function randomTable(): string {
      const cols = randInt(2, 4)
      const rows = randInt(2, 4)
      const theme = pick([
        'plain',
        'bordered',
        'booktabs',
        'noTrailing',
        'multicolumn',
        'siunitx',
      ])
      let spec = ''
      if (theme === 'bordered') spec = '|' + 'c|'.repeat(cols)
      else if (theme === 'siunitx')
        spec = 'l' + 'S[table-format=1.2]'.repeat(cols - 1)
      else
        spec = Array.from({ length: cols }, () =>
          pick(['l', 'c', 'r', 'p{2cm}'])
        ).join('')

      const cellPool = ['a', 'हिंदी', '$x_1$', '\\input{t}', '']
      const lines: string[] = []
      const wrapped = rng() < 0.7
      const sameLineWrap = wrapped && rng() < 0.3
      if (wrapped && !sameLineWrap) {
        lines.push('\\begin{table}[htbp]')
        lines.push('\\centering')
        if (rng() < 0.5) {
          lines.push('\\caption{शीर्षक Table}')
          if (rng() < 0.6) lines.push('\\label{tab:1}')
        }
      }
      lines.push(
        `${sameLineWrap ? '\\begin{table}' : ''}\\begin{tabular}{${spec}}`
      )
      if (theme === 'bordered') lines.push('\\hline')
      if (theme === 'booktabs') lines.push('\\toprule')
      for (let r = 0; r < rows; r++) {
        if (theme === 'booktabs' && r === 1) lines.push('\\midrule')
        const cellSuffix = () => (rng() < 0.2 ? ' % cell cmt\n' : '')
        if (theme === 'multicolumn' && r === 0 && cols >= 2) {
          const rest = Array.from(
            { length: cols - 2 },
            () => pick(cellPool) + cellSuffix()
          )
          lines.push(['\\multicolumn{2}{c}{AB}', ...rest].join(' & ') + ' \\\\')
        } else {
          const rowCells = Array.from(
            { length: cols },
            () => pick(cellPool) + cellSuffix()
          ).join(' & ')
          const sep = theme === 'noTrailing' && r === rows - 1 ? '' : ' \\\\'
          const hline = theme === 'bordered' && sep ? ' \\hline' : ''
          const rowCmt = rng() < 0.3 && sep ? ' % row cmt' : ''
          lines.push(`${rowCells}${sep}${hline}${rowCmt}`)
        }
      }
      if (theme === 'booktabs') lines.push('\\bottomrule')
      lines.push(`\\end{tabular}${sameLineWrap ? '\\end{table}' : ''}`)
      if (wrapped && !sameLineWrap) {
        if (rng() < 0.4) lines.push('\\caption{Below cap}')
        if (rng() < 0.4) lines.push('\\label{tab:b}')
        lines.push('\\end{table}')
      }
      return lines.join('\n')
    }

    it('preserves sentinels, comments, Hindi, and braces across 150 random list edits', function () {
      for (let i = 0; i < 150; i++) {
        const list = randomList(0)
        const doc = `${SENTINEL_PRE}\n\n${list}\n\n${SENTINEL_POST}`
        const listStart = doc.indexOf(list)
        const listEnd = listStart + list.length
        const anchor = randInt(listStart, listEnd)
        const head = rng() < 0.5 ? anchor : randInt(listStart, listEnd)
        const op = pick(['bullet', 'number', 'indent', 'outdent'])
        const baseComments = extractComments(doc)
        const baseHindi = (doc.match(/[\u0900-\u097F]+/g) || []).join('|')
        const after = withView(
          doc,
          EditorSelection.range(anchor, head),
          view => {
            if (op === 'bullet') toggleBulletList(view)
            else if (op === 'number') toggleNumberedList(view)
            else if (op === 'indent') indentIncrease(view)
            else indentDecrease(view)
          }
        )
        expect(
          after.startsWith(SENTINEL_PRE + '\n\n'),
          `op=${op} doc=${doc}`
        ).to.equal(true)
        expect(
          after.endsWith('\n\n' + SENTINEL_POST),
          `op=${op} doc=${doc}`
        ).to.equal(true)
        expect(countUnescapedBraces(after), `op=${op} doc=${doc}`).to.equal(0)
        const afterComments = extractComments(after)
        for (const c of baseComments) {
          expect(
            afterComments,
            `op=${op} lost ${c}\nBEFORE=${doc}\nAFTER=${after}`
          ).to.include(c)
        }
        const afterHindi = (after.match(/[\u0900-\u097F]+/g) || []).join('|')
        expect(
          afterHindi,
          `op=${op} hindi\nBEFORE=${doc}\nAFTER=${after}`
        ).to.equal(baseHindi)
      }
    })

    it('preserves sentinels, comments, table bounds, and validity across 150 random table edits', function () {
      for (let i = 0; i < 150; i++) {
        const tbl = randomTable()
        const doc = `${SENTINEL_PRE}\n\n${tbl}\n\n${SENTINEL_POST}`
        const op = pick([
          'insertRowAbove',
          'insertRowBelow',
          'insertColLeft',
          'insertColRight',
          'removeRow',
          'removeCol',
          'merge',
          'unmerge',
          'bordersAll',
          'bordersNone',
          'bordersBooktabs',
          'alignCenter',
          'setWidth',
          'removeWidth',
          'captionAbove',
          'captionBelow',
          'removeCaption',
          'editCell',
        ])
        const baseComments = extractComments(doc)
        const view = new EditorView({
          state: EditorState.create({ doc, extensions: [LaTeXLanguage] }),
        })
        try {
          const { parsed, positions, tableEnv } = parseFirstTable(view)
          if (!validateParsedTable(parsed)) continue
          const rows = parsed.table.rows.length
          const cols = parsed.table.columns.length
          const r = randInt(0, rows - 1)
          const c = randInt(0, cols - 1)
          if (op === 'insertRowAbove')
            insertRow(
              view,
              new TableSelection({ row: r, cell: c }),
              positions,
              false,
              parsed.rowSeparators,
              parsed.table
            )
          else if (op === 'insertRowBelow')
            insertRow(
              view,
              new TableSelection({ row: r, cell: c }),
              positions,
              true,
              parsed.rowSeparators,
              parsed.table
            )
          else if (op === 'insertColLeft')
            insertColumn(
              view,
              new TableSelection({ row: r, cell: c }),
              positions,
              false,
              parsed.table
            )
          else if (op === 'insertColRight')
            insertColumn(
              view,
              new TableSelection({ row: r, cell: c }),
              positions,
              true,
              parsed.table
            )
          else if (op === 'removeRow')
            removeRowOrColumns(
              view,
              new TableSelection(
                { row: r, cell: 0 },
                { row: r, cell: cols - 1 }
              ),
              positions,
              parsed.cellSeparators,
              parsed.table
            )
          else if (op === 'removeCol') {
            const sel = new TableSelection(
              { row: 0, cell: c },
              { row: rows - 1, cell: c }
            ).explode(parsed.table)
            if (sel.spansEntireTable(parsed.table)) continue
            removeRowOrColumns(
              view,
              sel,
              positions,
              parsed.cellSeparators,
              parsed.table
            )
          } else if (op === 'merge' && cols >= 2) {
            const c2 = Math.min(cols - 1, c + 1)
            const c1 = Math.max(0, c2 - 1)
            const sel = new TableSelection(
              { row: r, cell: c1 },
              { row: r, cell: c2 }
            )
            if (!sel.isMergeableCells(parsed.table)) continue
            mergeCells(view, sel, parsed.table)
          } else if (op === 'unmerge')
            unmergeCells(
              view,
              new TableSelection({ row: r, cell: c }),
              parsed.table
            )
          else if (op === 'bordersAll')
            setBorders(
              view,
              BorderTheme.FULLY_BORDERED,
              positions,
              parsed.rowSeparators,
              parsed.table
            )
          else if (op === 'bordersNone')
            setBorders(
              view,
              BorderTheme.NO_BORDERS,
              positions,
              parsed.rowSeparators,
              parsed.table
            )
          else if (op === 'bordersBooktabs')
            setBorders(
              view,
              BorderTheme.BOOKTABS,
              positions,
              parsed.rowSeparators,
              parsed.table
            )
          else if (op === 'alignCenter')
            setAlignment(
              view,
              new TableSelection(
                { row: 0, cell: c },
                { row: rows - 1, cell: c }
              ),
              'center',
              positions,
              parsed.table
            )
          else if (op === 'setWidth')
            setColumnWidth(
              view,
              new TableSelection(
                { row: 0, cell: c },
                { row: rows - 1, cell: c }
              ),
              { unit: 'cm', width: 3 },
              positions,
              parsed.table
            )
          else if (op === 'removeWidth')
            removeColumnWidths(
              view,
              new TableSelection(
                { row: 0, cell: c },
                { row: rows - 1, cell: c }
              ),
              positions,
              parsed.table
            )
          else if (op === 'captionAbove' && tableEnv)
            moveCaption(view, positions, 'above', tableEnv)
          else if (op === 'captionBelow' && tableEnv)
            moveCaption(view, positions, 'below', tableEnv)
          else if (op === 'removeCaption' && tableEnv)
            removeCaption(view, tableEnv)
          else if (op === 'editCell') {
            const cell = parsed.table.getCell(r, c)
            const col = cell.multiColumn
              ? cell.multiColumn.columns.specification[0]
              : parsed.table.columns[c]
            const shown = displayTableCellContent(cell.content, col)
            const edited = formatTableCellContentForWrite(
              filterTableCellInput(shown + 'x').content,
              cell.content,
              col
            )
            view.dispatch({
              changes: { from: cell.from, to: cell.to, insert: edited },
            })
          }

          const after = view.state.doc.toString()
          expect(
            after.startsWith(SENTINEL_PRE + '\n\n'),
            `op=${op}\n${tbl}\n=>\n${after}`
          ).to.equal(true)
          expect(
            after.endsWith('\n\n' + SENTINEL_POST),
            `op=${op}\n${tbl}\n=>\n${after}`
          ).to.equal(true)
          if ((op === 'captionAbove' || op === 'captionBelow') && tableEnv) {
            const tbStart = after.indexOf('\\begin{table}')
            const tbEnd = after.indexOf('\\end{table}')
            const capIdx = after.indexOf('\\caption')
            if (capIdx !== -1) {
              expect(capIdx, `op=${op}\n${after}`).to.be.greaterThan(tbStart)
              expect(capIdx, `op=${op}\n${after}`).to.be.lessThan(tbEnd)
            }
          }
          if (!['removeRow', 'removeCol', 'removeCaption'].includes(op)) {
            const afterComments = extractComments(after)
            for (const cmt of baseComments) {
              expect(
                afterComments,
                `op=${op} lost ${cmt}\nBEFORE=${tbl}\nAFTER=${after}`
              ).to.include(cmt)
            }
          }
          const { parsed: p2 } = parseFirstTable(view)
          expect(
            validateParsedTable(p2),
            `op=${op} invalid\nBEFORE=${tbl}\nAFTER=${after}`
          ).to.equal(true)
        } finally {
          view.destroy()
        }
      }
    })

    it('preserves comments, Hindi, \\input, equations, and reviewer comment ranges across 100 random headings and formatting edits', function () {
      for (let i = 0; i < 100; i++) {
        const line = pick([
          'छात्रों का अध्ययन % keep note',
          '% standalone टिप्पणी',
          'See \\input{ch1} and $x_1^2$ % math note',
          '\\textbf{हिंदी} \\textbf{पाठ}',
          '\\section{शीर्षक} % sec note',
          'plain text 50\\% done',
        ])
        const doc = `${SENTINEL_PRE}\n${line}\n${SENTINEL_POST}`
        const lineStart = doc.indexOf(line)
        const lineEnd = lineStart + line.length
        const anchor = randInt(lineStart, lineEnd)
        const head = rng() < 0.5 ? anchor : randInt(lineStart, lineEnd)
        const op = pick(['section', 'subsection', 'text', 'bold', 'italic'])

        const commentText = 'KEEP_PRE'
        const commentPos = SENTINEL_PRE.indexOf(commentText)
        let snapshot = new StringFileData(doc)
        snapshot = historyOTType.apply(snapshot, [
          new AddCommentOperation('c1', [
            new Range(commentPos, commentText.length),
          ]),
        ])
        const shareDoc: any = Object.assign(new EventEmitter(), {
          otType: 'history-ot',
          snapshot,
          getText: () =>
            shareDoc.snapshot.getContent({ filterTrackedDeletes: true }),
          submitOp: (ops: any[]) => {
            shareDoc.snapshot = historyOTType.apply(shareDoc.snapshot, ops)
          },
        })
        const currentDoc: any = {
          isHistoryOT: () => true,
          historyOTShareDoc: shareDoc,
          doc: { _doc: shareDoc },
        }
        const view = new EditorView({
          state: EditorState.create({
            doc,
            selection: EditorSelection.range(anchor, head),
            extensions: [LaTeXLanguage, historyOT(currentDoc)],
          }),
        })
        try {
          ensureSyntaxTree(view.state, doc.length, 5000)
          view.dispatch(setTrackChangesUserId('reviewer-1'))
          if (op === 'bold') toggleRanges('\\textbf')(view)
          else if (op === 'italic') toggleRanges('\\textit')(view)
          else setSectionHeadingLevel(view, op)

          const after = view.state.doc.toString()
          expect(
            after.startsWith(SENTINEL_PRE + '\n'),
            `op=${op}\n${after}`
          ).to.equal(true)
          expect(
            after.endsWith('\n' + SENTINEL_POST),
            `op=${op}\n${after}`
          ).to.equal(true)
          expect(countUnescapedBraces(after), `op=${op}\n${after}`).to.equal(0)
          const cmts = shareDoc.snapshot.getComments().toArray()
          const c1 = cmts.find((c: any) => c.id === 'c1')
          expect(c1.ranges).to.have.length(1)
          expect(
            shareDoc.snapshot
              .getContent()
              .slice(c1.ranges[0].pos, c1.ranges[0].pos + c1.ranges[0].length)
          ).to.equal(commentText)
        } finally {
          view.destroy()
        }
      }
    })
  })
})
