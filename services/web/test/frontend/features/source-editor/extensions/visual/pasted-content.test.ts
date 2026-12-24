import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { expect } from 'chai'
import {
  insertPastedContent,
  pastedContent,
  storePastedContent,
} from '../../../../../../frontend/js/features/source-editor/extensions/visual/pasted-content'

const content = { latex: '\\textbf{bold}', text: 'bold' }

describe('formatted text pasted in the visual editor', function () {
  let view: EditorView

  beforeEach(function () {
    view = new EditorView({
      state: EditorState.create({ extensions: [history(), pastedContent] }),
    })
    view.dispatch({
      changes: { from: 0, insert: 'typed ' },
      selection: { anchor: 6 },
      userEvent: 'input.type',
    })
    view.dispatch(insertPastedContent(view, content))
    view.dispatch(storePastedContent(content, true))
  })

  afterEach(function () {
    view.destroy()
  })

  it('is undone without the text that was typed just before', function () {
    expect(view.state.doc.toString()).to.equal('typed \\textbf{bold}')
    undo(view)
    expect(view.state.doc.toString()).to.equal('typed ')
  })

  it('keeps its menu when somebody else types', function () {
    view.dispatch({
      changes: { from: 0, insert: 'new ' },
      annotations: Transaction.remote.of(true),
    })
    expect(view.state.field(pastedContent)?.selection.main.to).to.equal(23)
  })

  it('has no menu any more when I type', function () {
    view.dispatch({ changes: { from: 0, insert: 'new ' } })
    expect(view.state.field(pastedContent)).to.equal(null)
  })
})
