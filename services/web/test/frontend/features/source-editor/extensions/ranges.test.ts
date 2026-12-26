import { EditorState } from '@codemirror/state'
import { DecorationSet, EditorView } from '@codemirror/view'
import { expect } from 'chai'
import {
  highlightRanges,
  ranges,
  updateRanges,
} from '../../../../../frontend/js/features/source-editor/extensions/ranges'

const DOC = 'Some words here.\n'.repeat(5)

describe('marks of suggested changes and comments', function () {
  let view: EditorView

  // the ranges stay as they are until they are read again, up to half a second
  // after the text changes
  const createView = (changes: any[], comments: any[] = []) => {
    view = new EditorView({
      state: EditorState.create({ doc: DOC, extensions: [ranges()] }),
      parent: document.body.appendChild(document.createElement('div')),
    })
    readRanges(changes, comments)
    view.dispatch({ selection: { anchor: DOC.length } })
  }

  const readRanges = (changes: any[], comments: any[] = []) =>
    view.dispatch(
      updateRanges({
        ranges: { changes, comments, docId: 'doc' },
        threads: { thread: { messages: [], resolved: false } },
      } as any)
    )

  const marks = () => {
    const found: string[] = []
    for (const value of view.state.facet(EditorView.decorations)) {
      const set = typeof value === 'function' ? value(view) : value
      const cursor = (set as DecorationSet).iter()
      while (cursor.value) {
        const { widget, class: className } = cursor.value.spec
        const name = widget
          ? ['d', widget.highlightType].filter(Boolean).join(' ')
          : className.split(' ').pop().replace('ol-cm-change-', '')
        found.push(`${name} ${cursor.from}-${cursor.to}`)
        cursor.next()
      }
    }
    return found
  }

  const deletion = { id: '1', op: { p: DOC.length, d: 'gone' }, metadata: {} }
  const insertion = { id: '2', op: { p: 0, i: DOC }, metadata: {} }
  const comment = {
    id: '3',
    op: { p: DOC.length - 10, c: 'ds here.', t: 'thread' },
    metadata: {},
  }

  afterEach(function () {
    view.destroy()
  })

  for (const [name, change] of Object.entries({ deletion, insertion })) {
    it(`goes on after all text with a suggested ${name} is deleted`, function () {
      createView([change])
      view.dispatch({
        changes: { from: 0, to: DOC.length },
        selection: { anchor: 0 },
      })
      view.dispatch({ changes: { from: 0, insert: 'New' } })
      readRanges([{ id: '4', op: { p: 0, i: 'New' }, metadata: {} }])
      expect(marks()).to.include('i 0-3')
    })
  }

  it('keeps a suggested deletion in its place when text above is added', function () {
    createView([deletion])
    expect(marks()).to.deep.equal(['d focus 85-85'])
    view.dispatch({
      changes: { from: 0, insert: 'More words.\n' },
      selection: { anchor: 12 },
    })
    expect(marks()).to.deep.equal(['d 97-97'])
  })

  it('keeps the mark of the suggestion at the cursor in its place', function () {
    createView([insertion])
    expect(marks()).to.deep.equal(['i 0-85', 'focus-i 0-85'])
    view.dispatch({
      changes: { from: 0, insert: 'More words.\n' },
      selection: { anchor: 20 },
    })
    expect(marks()).to.deep.equal(['i 12-97', 'focus-i 12-97'])
  })

  it('keeps the mark of a comment at the cursor in its place', function () {
    createView([], [comment])
    view.dispatch({
      changes: { from: 0, to: 17 },
      selection: { anchor: 60 },
    })
    expect(marks()).to.deep.equal(['c 58-66', 'focus-c 58-66'])
  })

  it('leaves out marks that are older than the text', function () {
    createView([])
    view.dispatch({ changes: { from: 0, to: DOC.length } })
    readRanges([insertion, deletion])
    view.dispatch(highlightRanges(insertion.op))
    view.dispatch({ changes: { from: 0, insert: 'New' } })
    readRanges([{ id: '4', op: { p: 0, i: 'New' }, metadata: {} }])
    expect(marks()).to.include('i 0-3')
  })

  it('keeps the focus mark of a remaining suggestion when an earlier one was deleted', function () {
    createView([
      { id: '1', op: { p: 0, i: 'Some ' }, metadata: {} },
      { id: '2', op: { p: 5, i: 'words' }, metadata: {} },
    ])
    view.dispatch({
      changes: { from: 0, to: 5 },
      selection: { anchor: 0 },
    })
    expect(marks()).to.include('focus-i 0-5')
  })

  it('cancels the pending viewport-changed event timer on destroy', async function () {
    let fired = 0
    const onViewportChanged = () => fired++
    window.addEventListener('editor:viewport-changed', onViewportChanged)
    try {
      const parent = document.body.appendChild(document.createElement('div'))
      view = new EditorView({
        state: EditorState.create({
          doc: 'line\n'.repeat(200),
          extensions: [ranges()],
        }),
        parent,
      })
      view.dispatch({ changes: { from: 0, insert: 'x\n'.repeat(50) } })
      view.destroy()
      await new Promise(resolve => setTimeout(resolve, 50))
      expect(fired).to.equal(0)
      // Keep afterEach safe
      view = new EditorView({ state: EditorState.create({ doc: '' }) })
    } finally {
      window.removeEventListener('editor:viewport-changed', onViewportChanged)
    }
  })
})
