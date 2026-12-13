import { expect } from 'chai'
import sinon from 'sinon'
import { EditorSelection, EditorState, Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo, undoDepth } from '@codemirror/commands'
import { LanguageSupport, indentUnit } from '@codemirror/language'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  applyTidy,
  previewTidy,
  selectedLines,
} from '../../frontend/js/tidy-in-view'
import TidyIndentationModal, {
  MAX_PREVIEW_LINES,
} from '../../frontend/js/components/tidy-indentation-modal'
import { NESTED, NESTED_TIDY, VERBATIM } from './fixtures/messy-files'

function createView(
  doc: string,
  selection:
    | EditorSelection
    | { anchor: number; head?: number } = EditorSelection.cursor(0),
  extensions: Extension[] = [],
  unit = '    '
) {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection,
      extensions: [
        new LanguageSupport(LaTeXLanguage),
        indentUnit.of(unit),
        history(),
        extensions,
      ],
    }),
  })
}

describe('tidying in the editor', function () {
  it('applies all changes as one step that a single Undo reverts', function () {
    const view = createView(NESTED)
    expect(applyTidy(view, previewTidy(view.state))).to.equal(true)
    expect(view.state.doc.toString()).to.equal(NESTED_TIDY)
    expect(undoDepth(view.state)).to.equal(1)
    undo(view)
    expect(view.state.doc.toString()).to.equal(NESTED)
    view.destroy()
  })

  it("uses the editor's indent unit", function () {
    const view = createView(
      '\\begin{center}\nx\n\\end{center}',
      undefined,
      [],
      '\t'
    )
    applyTidy(view, previewTidy(view.state))
    expect(view.state.doc.toString()).to.equal(
      '\\begin{center}\n\tx\n\\end{center}'
    )
    view.destroy()
  })

  it('tidies only the selected lines when text is selected', function () {
    const lines = NESTED.split('\n')
    const from = NESTED.indexOf('\\item First')
    const to = NESTED.indexOf('\\caption')
    const view = createView(NESTED, EditorSelection.single(from, to))
    expect(selectedLines(view.state)).to.deep.equal({
      fromLine: 7,
      toLine: 13,
    })
    applyTidy(view, previewTidy(view.state))
    const after = view.state.doc.toString().split('\n')
    expect(after.slice(0, 6)).to.deep.equal(lines.slice(0, 6))
    expect(after.slice(6, 13)).to.deep.equal(
      NESTED_TIDY.split('\n').slice(6, 13)
    )
    expect(after.slice(13)).to.deep.equal(lines.slice(13))
    view.destroy()
  })

  it('works out the changes again if the file changed meanwhile', function () {
    const view = createView(NESTED)
    const preview = previewTidy(view.state)
    view.dispatch({ changes: { from: 0, insert: '% new first line\n' } })
    expect(applyTidy(view, preview)).to.equal(true)
    expect(view.state.doc.toString()).to.equal(
      `% new first line\n${NESTED_TIDY}`
    )
    view.destroy()
  })

  it('changes nothing when the file no longer matches', function () {
    const view = createView(NESTED)
    const preview = previewTidy(view.state)
    view.dispatch({ changes: { from: 0, insert: '\\begin{itemize}\n' } })
    const before = view.state.doc.toString()
    expect(applyTidy(view, preview)).to.equal(false)
    expect(view.state.doc.toString()).to.equal(before)
    view.destroy()
  })

  it('reports braces that do not match, with the line', function () {
    const view = createView('a\nb}\n')
    expect(previewTidy(view.state).error?.line).to.equal(2)
    view.destroy()
  })

  it('changes nothing in a read-only editor', function () {
    const view = createView(VERBATIM, undefined, [
      EditorState.readOnly.of(true),
    ])
    expect(applyTidy(view, previewTidy(view.state))).to.equal(false)
    expect(view.state.doc.toString()).to.equal(VERBATIM)
    view.destroy()
  })
})

describe('TidyIndentationModal', function () {
  afterEach(cleanup)

  it('shows the lines that change and applies them', function () {
    const view = createView(NESTED)
    const onApply = sinon.stub()
    render(
      <TidyIndentationModal
        preview={previewTidy(view.state)}
        onApply={onApply}
        onHide={() => {}}
      />
    )
    screen.getByText('11 lines get new indentation.')
    const table = screen.getByRole('table', { name: 'Lines that change' })
    // a header row and one row per changed line
    expect(table.querySelectorAll('tr')).to.have.length(12)
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onApply.calledOnce).to.equal(true)
    view.destroy()
  })

  it('shows at most a set number of lines', function () {
    const doc = `\\begin{center}\n${'x\n'.repeat(MAX_PREVIEW_LINES + 5)}\\end{center}`
    const view = createView(doc)
    render(
      <TidyIndentationModal
        preview={previewTidy(view.state)}
        onApply={() => {}}
        onHide={() => {}}
      />
    )
    screen.getByText('… and 5 more lines.')
    view.destroy()
  })

  it('says when there is nothing to change', function () {
    const view = createView(NESTED_TIDY)
    render(
      <TidyIndentationModal
        preview={previewTidy(view.state)}
        onApply={() => {}}
        onHide={() => {}}
      />
    )
    screen.getByText(/already tidy/)
    expect(screen.queryByRole('button', { name: 'Apply' })).to.equal(null)
    view.destroy()
  })

  it('says which line does not match', function () {
    const view = createView('\\begin{itemize}\n\\item x\n')
    render(
      <TidyIndentationModal
        preview={previewTidy(view.state)}
        onApply={() => {}}
        onHide={() => {}}
      />
    )
    screen.getByText(/near line 1 do not match/)
    view.destroy()
  })
})
