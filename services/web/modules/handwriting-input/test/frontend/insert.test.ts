import { expect } from 'chai'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { insertLatex } from '../../frontend/js/components/handwriting-controller'

describe('handwriting insert', function () {
  let view: EditorView

  beforeEach(function () {
    view = new EditorView({
      state: EditorState.create({
        doc: 'Area $$ here',
        selection: { anchor: 6 },
        extensions: [history()],
      }),
    })
  })

  afterEach(function () {
    view.destroy()
  })

  it('inserts at the cursor and one Undo removes only the insertion', function () {
    insertLatex(view, '\\frac{a}{b}')
    expect(view.state.doc.toString()).to.equal('Area $\\frac{a}{b}$ here')

    // typing right after the insert must not join its undo step
    view.dispatch({
      ...view.state.replaceSelection('+'),
      userEvent: 'input.type',
    })
    undo(view)
    expect(view.state.doc.toString()).to.equal('Area $\\frac{a}{b}$ here')
    undo(view)
    expect(view.state.doc.toString()).to.equal('Area $$ here')
  })

  it('replaces a selection', function () {
    view.dispatch({ selection: { anchor: 0, head: 4 } })
    insertLatex(view, 'x^2')
    expect(view.state.doc.toString()).to.equal('x^2 $$ here')
  })
})
