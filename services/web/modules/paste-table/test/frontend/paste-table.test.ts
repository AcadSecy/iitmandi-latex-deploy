import { expect } from 'chai'
import {
  Compartment,
  EditorSelection,
  EditorState,
  Extension,
  Transaction,
} from '@codemirror/state'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import { history, undo, undoDepth } from '@codemirror/commands'
import {
  ensureSyntaxTree,
  indentUnit,
  LanguageSupport,
} from '@codemirror/language'
import i18n from 'i18next'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { toggleVisualEffect } from '@/features/source-editor/extensions/visual/visual'
import {
  CONVERT_USER_EVENT,
  convertPastedTable,
  extension,
  pasteTableOfferField,
} from '../../frontend/js/extensions/paste-table'

const CELLS = 'Name\tAge\nAlice\t30\nBob\t25\n'

const TABLE = [
  '\\begin{table}[h]',
  '    \\centering',
  '    \\begin{tabular}{l r}',
  '        Name & Age \\\\',
  '        \\hline',
  '        Alice & 30 \\\\',
  '        Bob & 25 \\\\',
  '    \\end{tabular}',
  '    \\caption{}',
  '    \\label{tab:}',
  '\\end{table}',
].join('\n')

const views: EditorView[] = []

function createView(
  doc: string,
  cursor: number | EditorSelection,
  {
    showVisual = false,
    latex = true,
    extensions = [],
  }: { showVisual?: boolean; latex?: boolean; extensions?: Extension } = {}
) {
  const state = EditorState.create({
    doc,
    selection:
      typeof cursor === 'number' ? EditorSelection.cursor(cursor) : cursor,
    extensions: [
      EditorState.allowMultipleSelections.of(true),
      latex ? new LanguageSupport(LaTeXLanguage) : [],
      indentUnit.of('    '),
      history({ newGroupDelay: 250 }),
      extension({ showVisual }),
      extensions,
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  const view = new EditorView({ state, parent: document.body })
  views.push(view)
  return view
}

// a paste event as the browser sends it, handled by CodeMirror's own paste
// handler
function paste(view: EditorView, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      types: ['text/plain', 'text/html'],
      getData: (type: string) =>
        type === 'text/plain' ? text : type === 'text/html' ? '<table/>' : '',
    },
  })
  view.contentDOM.dispatchEvent(event)
}

const offer = (view: EditorView) => view.state.field(pasteTableOfferField)

const offerElement = () =>
  document.querySelector<HTMLElement>('.ol-cm-paste-table-offer')

describe('paste table in the code editor', function () {
  let originalGetClientRects: Range['getClientRects']

  before(function () {
    // jsdom has no layout; the editor measures text to place the tooltip
    originalGetClientRects = window.Range.prototype.getClientRects
    window.Range.prototype.getClientRects = () => [] as any as DOMRectList
  })

  after(function () {
    window.Range.prototype.getClientRects = originalGetClientRects
  })

  afterEach(function () {
    while (views.length) {
      views.pop()!.destroy()
    }
  })

  it('pastes the plain text as usual and offers to convert it', function () {
    const view = createView('Before\n\nAfter', 7)
    paste(view, CELLS)

    expect(view.state.doc.toString()).to.equal(`Before\n${CELLS}\nAfter`)
    expect(offer(view)).to.include({ from: 7, to: 7 + CELLS.length })

    const element = offerElement()
    expect(element).to.exist
    expect(element!.textContent).to.include(
      i18n.t('pasted_cells_as_text_convert_to_latex_table')
    )
    expect(element!.querySelector('button.btn')!.textContent).to.equal(
      i18n.t('convert_to_table')
    )
  })

  it('replaces exactly the pasted range, and one undo brings the text back', function () {
    const doc = 'Before\n\nAfter'
    const view = createView(doc, 7)
    paste(view, CELLS)
    const pasted = view.state.doc.toString()

    // a transaction that changes nothing keeps the offer
    view.dispatch({})
    expect(offer(view)).not.to.be.null

    const depth = undoDepth(view.state)
    expect(convertPastedTable(view)).to.equal(true)

    expect(view.state.doc.toString()).to.equal(`Before\n${TABLE}\n\nAfter`)
    expect(undoDepth(view.state)).to.equal(depth + 1)
    expect(offer(view)).to.be.null
    expect(offerElement()).not.to.exist

    // the cursor waits in the caption
    const head = view.state.selection.main.head
    expect(view.state.sliceDoc(head - '\\caption{'.length, head + 1)).to.equal(
      '\\caption{}'
    )

    undo(view)
    expect(view.state.doc.toString()).to.equal(pasted)
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
  })

  it('converts with a paste user event, from the button in the offer', function () {
    const userEvents: (string | undefined)[] = []
    const view = createView('\n', 0, {
      extensions: EditorView.updateListener.of(update => {
        for (const tr of update.transactions) {
          if (tr.docChanged) {
            userEvents.push(tr.annotation(Transaction.userEvent))
          }
        }
      }),
    })
    paste(view, 'a\tb\n1\t2')

    offerElement()!.querySelector<HTMLButtonElement>('button.btn')!.click()

    expect(userEvents).to.deep.equal(['input.paste', CONVERT_USER_EVENT])
    expect(view.state.doc.toString()).to.equal(
      [
        '\\begin{table}[h]',
        '    \\centering',
        '    \\begin{tabular}{r r}',
        '        a & b \\\\',
        '        \\hline',
        '        1 & 2 \\\\',
        '    \\end{tabular}',
        '    \\caption{}',
        '    \\label{tab:}',
        '\\end{table}',
        '',
      ].join('\n')
    )
  })

  it('replaces only the pasted text when the paste replaced a selection', function () {
    const doc = 'keep REPLACE keep'
    const view = createView(doc, EditorSelection.single(5, 12))
    paste(view, 'x\ty')
    expect(view.state.doc.toString()).to.equal('keep x\ty keep')
    convertPastedTable(view)
    const lines = view.state.doc.toString().split('\n')
    expect(lines[0]).to.equal('keep ')
    expect(lines[1]).to.equal('\\begin{table}[h]')
    expect(lines.at(-2)).to.equal('\\end{table}')
    // the spaces around the selection were not pasted, so they stay
    expect(lines.at(-1)).to.equal(' keep')
    undo(view)
    expect(view.state.doc.toString()).to.equal('keep x\ty keep')
  })

  it('indents the table like the line it is pasted into', function () {
    const doc = '\\begin{itemize}\n    \\item \n\\end{itemize}'
    const cursor = doc.indexOf('\\item ') + '\\item '.length
    const view = createView(doc, cursor)
    paste(view, 'a\tb\n')
    convertPastedTable(view)
    expect(view.state.doc.toString()).to.equal(
      [
        '\\begin{itemize}',
        '    \\item ',
        '    \\begin{table}[h]',
        '        \\centering',
        '        \\begin{tabular}{l l}',
        '            a & b \\\\',
        '        \\end{tabular}',
        '        \\caption{}',
        '        \\label{tab:}',
        '    \\end{table}',
        '',
        '\\end{itemize}',
      ].join('\n')
    )
  })

  it('does not offer anything for text that is not a table', function () {
    const view = createView('\n', 0)
    paste(view, 'first line\nsecond line\n')
    expect(offer(view)).to.be.null
    paste(view, 'a\tb\n1\t2\t3\n')
    expect(offer(view)).to.be.null
    paste(view, '\tindented\n\tcode\n')
    expect(offer(view)).to.be.null
    expect(offerElement()).not.to.exist
    expect(convertPastedTable(view)).to.equal(false)
  })

  it('does not offer anything for a paste into several cursors', function () {
    const view = createView(
      'one\ntwo\n',
      EditorSelection.create([
        EditorSelection.cursor(3),
        EditorSelection.cursor(7),
      ])
    )
    paste(view, 'a\tb\n1\t2')
    expect(offer(view)).to.be.null
  })

  for (const [where, doc, cursor] of [
    ['a comment', '% note: \nText', 8],
    ['a comment at the end', 'Text % note: ', 13],
    ['a verbatim environment', '\\begin{verbatim}\n\n\\end{verbatim}', 17],
    ['a comment environment', '\\begin{comment}\n\n\\end{comment}', 16],
    ['inline math', 'Text $x  y$ text', 8],
    ['an equation', '\\begin{equation}\n\n\\end{equation}', 17],
    ['a tabular', '\\begin{tabular}{ll}\n\n\\end{tabular}', 20],
    ['a table float', '\\begin{table}\n\n\\end{table}', 14],
  ] as const) {
    it(`does not offer anything in ${where}`, function () {
      const view = createView(doc, cursor)
      paste(view, CELLS)
      expect(view.state.sliceDoc(cursor, cursor + CELLS.length)).to.equal(CELLS)
      expect(offer(view)).to.be.null
    })
  }

  for (const [where, doc, cursor] of [
    ['the line after a comment', '% note\n\nText', 7],
    [
      'the line after a verbatim environment',
      '\\begin{verbatim}\nx\n\\end{verbatim}\n',
      33,
    ],
    ['just after inline math', 'Text $x$ text', 8],
  ] as const) {
    it(`offers to convert on ${where}`, function () {
      const view = createView(doc, cursor)
      paste(view, CELLS)
      expect(offer(view)).not.to.be.null
    })
  }

  it('does not offer anything in a file that is not LaTeX', function () {
    const view = createView('\n', 0, { latex: false })
    paste(view, CELLS)
    expect(offer(view)).to.be.null
  })

  it('does nothing in the visual editor, until the code editor is shown', function () {
    const view = createView('\n', 0, { showVisual: true })
    expect(view.state.field(pasteTableOfferField, false)).to.be.undefined
    paste(view, CELLS)
    expect(convertPastedTable(view)).to.equal(false)

    view.dispatch({ effects: toggleVisualEffect.of(false) })
    paste(view, CELLS)
    expect(offer(view)).not.to.be.null
  })

  it('does not paste or offer anything when the editor is read-only', function () {
    const view = createView('\n', 0, {
      extensions: EditorState.readOnly.of(true),
    })
    paste(view, CELLS)
    expect(view.state.doc.toString()).to.equal('\n')
    expect(offer(view)).to.be.null
  })

  it('does not convert once the editor has become read-only', function () {
    const readOnly = new Compartment()
    const view = createView('\n', 0, {
      extensions: readOnly.of(EditorState.readOnly.of(false)),
    })
    paste(view, CELLS)
    view.dispatch({
      effects: readOnly.reconfigure(EditorState.readOnly.of(true)),
    })
    expect(convertPastedTable(view)).to.equal(false)
    expect(view.state.doc.toString()).to.equal(`${CELLS}\n`)
    expect(offer(view)).to.be.null
  })

  it('closes the offer when the user types, moves away or presses Escape', function () {
    const view = createView('Text\n\n', 5)

    paste(view, CELLS)
    view.dispatch({
      changes: { from: view.state.selection.main.head, insert: 'x' },
      selection: { anchor: view.state.selection.main.head + 1 },
      userEvent: 'input.type',
    })
    expect(offer(view)).to.be.null

    paste(view, CELLS)
    view.dispatch({ selection: { anchor: 0 }, userEvent: 'select' })
    expect(offer(view)).to.be.null

    view.dispatch({ selection: { anchor: view.state.doc.length } })
    paste(view, CELLS)
    expect(offer(view)).not.to.be.null
    const handled = runScopeHandlers(
      view,
      new KeyboardEvent('keydown', { key: 'Escape' }),
      'editor'
    )
    expect(handled).to.equal(false)
    expect(offer(view)).to.be.null
  })

  it('closes the offer from its close button', function () {
    const view = createView('\n', 0)
    paste(view, CELLS)
    const close = offerElement()!.querySelector<HTMLButtonElement>(
      '.ol-cm-paste-table-offer-close'
    )!
    expect(close.getAttribute('aria-label')).to.equal(i18n.t('close'))
    close.click()
    expect(offer(view)).to.be.null
    expect(view.state.doc.toString()).to.equal(`${CELLS}\n`)
  })

  it("follows a collaborator's edit elsewhere and converts the right text", function () {
    const view = createView('Intro\n\nOutro', 6)
    paste(view, CELLS)
    view.dispatch({
      changes: [
        { from: 0, insert: 'New ' },
        { from: view.state.doc.length, insert: '!' },
      ],
      annotations: Transaction.remote.of(true),
    })
    expect(offer(view)).to.include({ from: 10, to: 10 + CELLS.length })

    convertPastedTable(view)
    expect(view.state.doc.toString()).to.equal(`New Intro\n${TABLE}\n\nOutro!`)
  })

  it('closes the offer when a collaborator edits the pasted text', function () {
    const view = createView('\n', 0)
    paste(view, CELLS)
    view.dispatch({
      changes: { from: 2, insert: 'x' },
      annotations: Transaction.remote.of(true),
    })
    expect(offer(view)).to.be.null
  })

  it('does not offer to convert the table it has just written', function () {
    const view = createView('\n', 0)
    paste(view, CELLS)
    convertPastedTable(view)
    undo(view)
    expect(offer(view)).to.be.null
    paste(view, TABLE)
    expect(offer(view)).to.be.null
  })
})
