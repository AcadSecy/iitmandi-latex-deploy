import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect } from 'chai'
import {
  insertPastedContent,
  pastedContent,
  storePastedContent,
} from '../../../../../../frontend/js/features/source-editor/extensions/visual/pasted-content'

const content = { latex: '\\textbf{bold}', text: 'bold' }

describe('formatted text pasted in the visual editor', function () {
  let parent: HTMLDivElement
  let view: EditorView

  beforeEach(function () {
    parent = document.body.appendChild(document.createElement('div'))
    view = new EditorView({
      parent,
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
    parent.remove()
  })

  it('is undone without the text that was typed just before', function () {
    expect(view.state.doc.toString()).to.equal('typed \\textbf{bold}')
    undo(view)
    expect(view.state.doc.toString()).to.equal('typed ')
  })

  it('loads the package of a link, which undo takes out again', function () {
    const before = '\\documentclass{article}\n'
    const body = '\\begin{document}\nText \n\\end{document}\n'
    const v = new EditorView({
      state: EditorState.create({
        doc: before + body,
        selection: { anchor: (before + body).indexOf('Text ') + 5 },
        extensions: [history(), pastedContent],
      }),
    })
    const link = { latex: '\\href{https://a.in}{link}', text: 'link' }
    v.dispatch(insertPastedContent(v, link))
    v.dispatch(storePastedContent(link, true))
    const after = before + '\\usepackage{hyperref}\n' + body
    expect(v.state.doc.toString()).to.equal(
      after.replace('Text ', `Text ${link.latex}`)
    )
    expect(v.state.selection.main.head).to.equal(
      v.state.doc.toString().indexOf(link.latex) + link.latex.length
    )
    expect(v.state.field(pastedContent)).not.to.equal(null)
    undo(v)
    expect(v.state.doc.toString()).to.equal(before + body)
    v.destroy()
  })

  it('keeps its menu when somebody else types before or after the paste', function () {
    view.dispatch({
      changes: { from: 0, insert: 'new ' },
      annotations: Transaction.remote.of(true),
    })
    expect(view.state.field(pastedContent)?.selection.main.to).to.equal(23)

    view.dispatch({
      changes: { from: 23, insert: ' after' },
      annotations: Transaction.remote.of(true),
    })
    expect(view.state.field(pastedContent)?.selection.main.to).to.equal(23)
  })

  it('closes its menu when somebody else changes, starts at, deletes, or replaces the paste', function () {
    const cases = [
      { from: 10, insert: 'X' },
      { from: 6, insert: 'PRE ' },
      { from: 6, to: 19 },
      { from: 6, to: 19, insert: 'other' },
    ]
    for (const changes of cases) {
      const v = new EditorView({
        state: EditorState.create({ extensions: [history(), pastedContent] }),
      })
      try {
        v.dispatch({
          changes: { from: 0, insert: 'typed ' },
          selection: { anchor: 6 },
          userEvent: 'input.type',
        })
        v.dispatch(insertPastedContent(v, content))
        v.dispatch(storePastedContent(content, true))
        v.dispatch({
          changes,
          annotations: [
            Transaction.remote.of(true),
            Transaction.addToHistory.of(false),
          ],
        })
        expect(v.state.field(pastedContent)).to.equal(null)
      } finally {
        v.destroy()
      }
    }
  })

  it('has no menu any more when I type', function () {
    view.dispatch({ changes: { from: 0, insert: 'new ' } })
    expect(view.state.field(pastedContent)).to.equal(null)
  })

  it('replaces the paste with plain Hindi text via the menu while keeping text typed before it', async function () {
    const hindiParent = document.body.appendChild(document.createElement('div'))
    const hindiView = new EditorView({
      parent: hindiParent,
      state: EditorState.create({ extensions: [history(), pastedContent] }),
    })
    try {
      const hindi = { latex: '\\textbf{हिंदी}', text: 'हिंदी' }
      hindiView.dispatch({
        changes: { from: 0, insert: 'नमस्ते ' },
        selection: { anchor: 'नमस्ते '.length },
        userEvent: 'input.type',
      })
      hindiView.dispatch(insertPastedContent(hindiView, hindi))
      hindiView.dispatch(storePastedContent(hindi, true))

      hindiView.dispatch({
        changes: { from: 0, insert: 'नया ' },
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      })

      const toggle = await within(hindiParent).findByRole(
        'button',
        { name: 'Paste options' },
        { timeout: 3000 }
      )
      act(() => {
        fireEvent.click(toggle)
      })
      const plainItem = await screen.findByRole('menuitem', {
        name: /Paste without formatting/i,
      })
      act(() => {
        fireEvent.click(plainItem)
      })

      expect(hindiView.state.doc.toString()).to.equal('नया नमस्ते हिंदी')
    } finally {
      hindiView.destroy()
      hindiParent.remove()
    }
  })

  it('does not show the menu when the paste was blocked or the view is read-only', function () {
    const readOnlyView = new EditorView({
      state: EditorState.create({
        doc: 'readonly',
        extensions: [history(), EditorState.readOnly.of(true), pastedContent],
      }),
    })
    try {
      readOnlyView.dispatch(insertPastedContent(readOnlyView, content))
      readOnlyView.dispatch(storePastedContent(content, true))
      expect(readOnlyView.state.doc.toString()).to.equal('readonly')
      expect(readOnlyView.state.field(pastedContent)).to.equal(null)
    } finally {
      readOnlyView.destroy()
    }

    const emptyView = new EditorView({
      state: EditorState.create({ extensions: [history(), pastedContent] }),
    })
    try {
      emptyView.dispatch(storePastedContent(content, true))
      expect(emptyView.state.field(pastedContent)).to.equal(null)
    } finally {
      emptyView.destroy()
    }
  })
})
