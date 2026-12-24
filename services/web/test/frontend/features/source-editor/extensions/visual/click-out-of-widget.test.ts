import { EditorState } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { fireEvent } from '@testing-library/react'
import { expect } from 'chai'
import { clickOutOfWidget } from '../../../../../../frontend/js/features/source-editor/extensions/visual/click-out-of-widget'

// Like a table cell: writes its text when it loses the focus
class CellWidget extends WidgetType {
  toDOM(view: EditorView) {
    const input = document.createElement('input')
    input.addEventListener('blur', () => {
      view.dispatch({ changes: { from: 0, to: 9, insert: 'new' } })
    })
    return input
  }

  ignoreEvent() {
    return true
  }
}

describe('click out of an open table cell', function () {
  let view: EditorView
  let seen: string[]

  beforeEach(function () {
    seen = []
    view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({
        doc: 'long cell\nthe text below',
        extensions: [
          EditorView.decorations.of(
            Decoration.set(
              Decoration.widget({ widget: new CellWidget() }).range(0)
            )
          ),
          clickOutOfWidget,
          EditorView.mouseSelectionStyle.of((view, event) => {
            seen.push(view.state.doc.toString())
            return {
              get: () => view.state.selection,
              update: () => false,
            }
          }),
        ],
      }),
    })
  })

  afterEach(function () {
    view.destroy()
  })

  it('writes the cell before the editor looks at the click', function () {
    view.dom.querySelector('input')!.focus()
    fireEvent.mouseDown(view.contentDOM.querySelectorAll('.cm-line')[1])
    expect(seen).to.deep.equal(['new\nthe text below'])
  })

  it('leaves the cell open after a click inside it', function () {
    const input = view.dom.querySelector('input')!
    input.focus()
    fireEvent.mouseDown(input)
    expect(seen).to.deep.equal([])
    expect(document.activeElement).to.equal(input)
    expect(view.state.doc.toString()).to.equal('long cell\nthe text below')
  })

  it('changes nothing for a click while no cell is open', function () {
    view.focus()
    fireEvent.mouseDown(view.contentDOM.querySelectorAll('.cm-line')[1])
    expect(seen).to.deep.equal(['long cell\nthe text below'])
  })
})
