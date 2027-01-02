import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { useEffect, useState } from 'react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { DocId } from '@ol-types/project-settings'
import WritingHintsModal from '../../frontend/js/components/writing-hints-modal'
import WritingHintsController from '../../frontend/js/components/writing-hints-controller'

const MAIN =
  '\\documentclass{article}\n\\begin{document}\nWe saw the the cat. In order to win, we ran.\n\\input{other}\n\\end{document}\n'
const OTHER = 'The dog is is here.'

const ROOT = '5e74f1a7ce17ae0041dfd056'
const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [
      { _id: ROOT, name: 'main.tex' },
      { _id: 'other-id', name: 'other.tex' },
    ],
    folders: [],
    fileRefs: [],
  },
]

/** Puts an editor with the main file beside the dialog */
function WithEditor({
  view,
  children,
}: {
  view: EditorView
  children: React.ReactNode
}) {
  const { setCurrentDocumentId } = useEditorOpenDocContext()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    setCurrentDocumentId(ROOT as DocId)
    setReady(true)
  }, [setCurrentDocumentId])
  return (
    <EditorViewContext.Provider value={{ view, setView: () => {} }}>
      {ready && children}
    </EditorViewContext.Provider>
  )
}

describe('<WritingHintsModal/>', function () {
  let view: EditorView

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    view = new EditorView({
      state: EditorState.create({ doc: MAIN, extensions: [history()] }),
      parent: document.body,
    })
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .returns(['main.tex', 'other.tex'])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .callsFake(path => (path === 'main.tex' ? MAIN : OTHER))
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
    localStorage.clear()
  })

  const show = (props = {}) =>
    renderWithEditorContext(
      <WithEditor view={view}>
        <WritingHintsModal onClose={() => {}} />
      </WithEditor>,
      { rootFolder, rootDocId: ROOT, ...props } as any
    )

  it('lists the hints with their place, before and after', async function () {
    show()
    await screen.findByRole('heading', { name: 'Repeated words' })
    expect(
      screen.getByText('main.tex, line 3', {
        selector: 'section:first-of-type button',
      })
    ).to.exist
    screen.getByText('other.tex, line 1')
    screen.getByRole('button', { name: 'Change the the to the' })
    // the other file is only opened
    expect(
      screen.queryByRole('button', { name: 'Change is is to is' })
    ).to.equal(null)
    screen.getByRole('button', { name: 'Open other.tex, line 1' })
  })

  it('makes one change that one undo takes back', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Change the the to the' })
    )
    await screen.findByText(/^Changed\. Undo/)
    expect(view.state.doc.toString()).to.equal(MAIN.replace('the the', 'the'))
    expect(
      screen.queryByRole('button', { name: 'Change the the to the' })
    ).to.equal(null)
    undo(view)
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('refuses when somebody changed the place, and looks again', async function () {
    show()
    const button = await screen.findByRole('button', {
      name: 'Change the the to the',
    })
    const at = MAIN.indexOf('saw the the')
    view.dispatch({ changes: { from: at, to: at + 11, insert: 'see a big' } })
    const now = view.state.doc.toString()
    fireEvent.click(button)
    await screen.findByText(/Somebody changed this part/)
    expect(view.state.doc.toString()).to.equal(now)
    expect(screen.queryByText('the the')).to.equal(null)
  })

  it('finds the place again when somebody typed above', async function () {
    show()
    const button = await screen.findByRole('button', {
      name: 'Change In order to to To',
    })
    view.dispatch({ changes: { from: 0, insert: '% new line\n' } })
    fireEvent.click(button)
    await screen.findByText(/^Changed\. Undo/)
    expect(view.state.doc.toString()).to.equal(
      `% new line\n${MAIN.replace('In order to', 'To')}`
    )
  })

  it('does not apply the old selection to a file opened after the click', async function () {
    show()
    const button = await screen.findByText('main.tex, line 3', {
      selector: 'section:first-of-type button',
    })
    const schedule = sinon.stub(window, 'setTimeout')
    fireEvent.click(button)
    const jump = schedule.firstCall.args[0] as () => void
    view.setState(EditorState.create({ doc: 'Other file' }))
    jump()
    expect(view.state.selection.main.head).to.equal(0)
  })

  it('keeps the selected hint when someone types above it before focus returns', async function () {
    show()
    const button = await screen.findByText('main.tex, line 3', {
      selector: 'section:first-of-type button',
    })
    const schedule = sinon.stub(window, 'setTimeout')
    fireEvent.click(button)
    view.dispatch({
      changes: { from: 0, insert: '% A new line\n' },
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    })
    const jump = schedule.firstCall.args[0] as () => void
    const focus = sinon.spy(view, 'focus')
    jump()
    const { from, to } = view.state.selection.main
    expect(view.state.sliceDoc(from, to)).to.equal('the the')
    sinon.assert.calledOnce(focus)
  })

  it('switches a kind off and remembers it', async function () {
    const { unmount } = show()
    await screen.findByRole('heading', { name: 'Long phrases' })
    fireEvent.click(
      screen.getByRole('switch', { name: 'Show hints: Long phrases' })
    )
    expect(screen.queryByText('In order to')).to.equal(null)
    unmount()
    show()
    await screen.findByRole('heading', { name: 'Repeated words' })
    expect(screen.queryByText('In order to')).to.equal(null)
    const kinds = screen.getByRole('navigation', { name: 'Kinds of hints' })
    within(kinds).getByRole('button', { name: 'Long phrases off' })
    within(kinds).getByRole('button', { name: 'All hints 2' })
  })

  it('has no buttons to change the text for readers', async function () {
    show({ permissionsLevel: 'readOnly' })
    await screen.findByRole('heading', { name: 'Repeated words' })
    expect(screen.queryByRole('button', { name: /^Change/ })).to.equal(null)
  })

  it('skips overlapping edits on Change all and keeps one undo', async function () {
    const overlapping =
      '\\documentclass{article}\n\\begin{document}\nA low-pass filter works. A pass-filter node works. Here we test low pass filter node.\n\\end{document}\n'
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: overlapping },
    })
    sinon.restore()
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['main.tex'])
    sinon.stub(ProjectSnapshot.prototype, 'getDocContents').returns(overlapping)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Change these 2' })
    )
    await screen.findByText(/^Changed\. Undo/)
    expect(view.state.doc.toString()).to.equal(
      overlapping.replace('low pass filter node', 'low-pass filter node')
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(overlapping)
  })
})

function OpenButton() {
  const command = useCommandRegistry().registry.get('writing-hints')
  return command ? <button>there</button> : null
}

describe('<WritingHintsController/>', function () {
  afterEach(function () {
    cleanup()
    resetMeta()
  })
  const show = (props = {}) =>
    renderWithEditorContext(
      <>
        <WritingHintsController />
        <OpenButton />
      </>,
      props
    )

  it('has a command', async function () {
    resetMeta()
    show()
    await screen.findByRole('button', { name: 'there' })
  })

  it('is not there for visitors with a link, or switched off', function () {
    resetMeta()
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByRole('button', { name: 'there' })).to.equal(null)
    cleanup()
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['writing-hints'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'there' })).to.equal(null)
  })
})
