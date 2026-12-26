import { expect } from 'chai'
import { EditorSelection, EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, LanguageSupport } from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { openPickerIfInCite } from '../../frontend/extensions/reference-picker-keybinding'

function makeView(doc: string, anchor: number, head = anchor) {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.range(anchor, head),
      extensions: [new LanguageSupport(LaTeXLanguage)],
    }),
  })
  ensureSyntaxTree(view.state, doc.length, 5000)
  return view
}

describe('reference-picker-keybinding', function () {
  let views: EditorView[]
  let opened: CustomEvent[]
  const onOpen = (evt: Event) => opened.push(evt as CustomEvent)

  beforeEach(function () {
    views = []
    opened = []
    window.addEventListener('reference:openPicker', onOpen)
  })

  afterEach(function () {
    window.removeEventListener('reference:openPicker', onOpen)
    views.forEach(v => v.destroy())
  })

  function track(view: EditorView) {
    views.push(view)
    return view
  }

  it('moves cursor insertion to the end of the current key inside a citation', function () {
    const doc = '\\cite{smith2020, jones2021}'
    const view = track(makeView(doc, doc.indexOf('th2020')))
    expect(openPickerIfInCite(view)).to.equal(true)
    expect(opened).to.have.length(1)
    const detail = opened[0].detail
    expect(detail.insertFrom).to.equal(doc.indexOf(','))
    expect(detail.insertTo).to.equal(doc.indexOf(','))
    expect(detail.selectedTokens).to.deep.equal([])
  })

  it('expands a partial selection to cover every overlapping citation key', function () {
    const doc = '\\cite{smith2020, jones2021, lee2022}'
    const view = track(
      makeView(doc, doc.indexOf('2020'), doc.indexOf('es2021') + 2)
    )
    expect(openPickerIfInCite(view)).to.equal(true)
    expect(opened).to.have.length(1)
    const detail = opened[0].detail
    expect(detail.selectedTokens).to.deep.equal(['smith2020', 'jones2021'])
    expect(doc.slice(detail.insertFrom, detail.insertTo)).to.equal(
      'smith2020, jones2021'
    )
  })

  it('refuses stale modal insertion when a collaborator deletes a brace, edits the replaced key, or empties the cite', function () {
    // 1. Collaborator deletes the closing brace
    const doc1 = '\\cite{smith2020}'
    const view1 = track(
      makeView(doc1, doc1.indexOf('smith'), doc1.indexOf('}'))
    )
    openPickerIfInCite(view1)
    const insert1 = opened.pop()!.detail.insert
    view1.dispatch({
      changes: { from: doc1.indexOf('}'), to: doc1.indexOf('}') + 1 },
      annotations: Transaction.remote.of(true),
    })
    insert1((target: any) =>
      target.dispatch({ changes: { from: 6, to: 15, insert: 'other' } })
    )
    expect(view1.state.doc.toString()).to.equal('\\cite{smith2020')

    // 2. Collaborator edits the selected key being replaced
    const doc2 = '\\cite{smith2020, jones2021}'
    const view2 = track(
      makeView(doc2, doc2.indexOf('smith'), doc2.indexOf(','))
    )
    openPickerIfInCite(view2)
    const insert2 = opened.pop()!.detail.insert
    view2.dispatch({
      changes: {
        from: doc2.indexOf('2020'),
        to: doc2.indexOf(','),
        insert: '2024',
      },
      annotations: Transaction.remote.of(true),
    })
    insert2((target: any) =>
      target.dispatch({ changes: { from: 6, to: 15, insert: 'other' } })
    )
    expect(view2.state.doc.toString()).to.equal('\\cite{smith2024, jones2021}')

    // 3. Collaborator empties a non-empty cite while appending
    const doc3 = '\\cite{smith2020}'
    const view3 = track(makeView(doc3, doc3.indexOf('}')))
    openPickerIfInCite(view3)
    const insert3 = opened.pop()!.detail.insert
    view3.dispatch({
      changes: { from: doc3.indexOf('smith'), to: doc3.indexOf('}') },
      annotations: Transaction.remote.of(true),
    })
    insert3((target: any) =>
      target.dispatch({ changes: { from: 6, to: 6, insert: ', added' } })
    )
    expect(view3.state.doc.toString()).to.equal('\\cite{}')
  })

  it('still applies an append when a collaborator inserts another key elsewhere in the cite', function () {
    const doc = '\\cite{smith2020}'
    const view = track(makeView(doc, doc.indexOf('}')))
    openPickerIfInCite(view)
    const insert = opened[0].detail.insert
    view.dispatch({
      changes: { from: doc.indexOf('smith'), insert: 'first, ' },
      annotations: Transaction.remote.of(true),
    })
    insert((target: any) => {
      const end = target.state.doc.toString().indexOf('}')
      target.dispatch({ changes: { from: end, insert: ', lee2022' } })
    })
    expect(view.state.doc.toString()).to.equal(
      '\\cite{first, smith2020, lee2022}'
    )
  })

  it('falls back instead of opening picker outside a citation or on unclosed braces', function () {
    const view = track(makeView('Plain text \\cite{unclosed', 5))
    openPickerIfInCite(view)
    expect(opened).to.have.length(0)

    const unclosed = track(makeView('\\cite{unclosed', 10))
    openPickerIfInCite(unclosed)
    expect(opened).to.have.length(0)
  })
})
