import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { useState } from 'react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import {
  DetachCompileContext,
  useDetachCompileContext,
} from '@/shared/context/detach-compile-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import FirstStepsCard from '../../frontend/js/components/first-steps-card'
import FirstStepsController from '../../frontend/js/components/first-steps-controller'
import { KEY } from '../../frontend/js/progress'

const DOC = `\\documentclass{article}
\\title{Blank}
\\begin{document}
\\maketitle

\\end{document}
`

describe('<FirstStepsCard/>', function () {
  let view: EditorView
  let clock: sinon.SinonFakeTimers
  let setCompile: (value: Record<string, unknown>) => void
  let onClose: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    open(DOC)
    onClose = sinon.stub()
    clock = sinon.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    })
  })
  afterEach(function () {
    cleanup()
    clock.restore()
    view.destroy()
    sinon.restore()
    localStorage.clear()
  })

  const open = (doc: string) => {
    view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
  }

  function Around({ children }: { children: React.ReactNode }) {
    const compile = useDetachCompileContext()
    const [changes, setChanges] = useState({})
    setCompile = value => act(() => setChanges(value))
    return (
      <EditorViewContext.Provider value={{ view, setView: () => {} }}>
        <EditorOpenDocContext.Provider
          value={
            {
              currentDocumentId: 'main-id',
              currentDocument: {
                doc_id: 'main-id',
                getSnapshot: () => view.state.doc.toString(),
              },
            } as any
          }
        >
          <DetachCompileContext.Provider value={{ ...compile, ...changes }}>
            {children}
          </DetachCompileContext.Provider>
        </EditorOpenDocContext.Provider>
      </EditorViewContext.Provider>
    )
  }

  const show = () =>
    renderWithEditorContext(
      <Around>
        <FirstStepsCard opened={1} onClose={onClose} />
      </Around>
    )
  const pause = (ms = 1500) => act(() => clock.tick(ms))
  const press = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole('button', { name }))
  const type = (at: string, words: string) => {
    const from = view.state.doc.toString().indexOf(at)
    act(() => view.dispatch({ changes: { from, insert: words } }))
  }

  it('sees by itself that a title was typed, after a pause', function () {
    show()
    screen.getByRole('heading', { name: 'Give it a title' })
    type('}\n\\begin', ' page')
    clock.tick(100)
    expect(screen.queryByText(/^Good name/)).to.equal(null)
    pause()
    screen.getByText(/^Good name/)
    press('Next step')
    screen.getByRole('heading', { name: 'Make the PDF' })
    expect(JSON.parse(localStorage.getItem(KEY)!)).to.deep.equal({
      at: 1,
      done: ['title'],
      place: null,
    })
  })

  it('reads nothing while somebody types', function () {
    show()
    pause()
    const read = sinon.spy(view.state.doc.constructor.prototype, 'toString')
    for (let n = 0; n < 10; n++) {
      type('}\n\\begin', 'x')
      read.resetHistory()
      act(() => clock.tick(500))
      expect(read.callCount).to.equal(0)
    }
    read.restore()
  })

  it('puts in an example that one undo takes back', function () {
    localStorage.setItem(KEY, JSON.stringify({ at: 3, done: [] }))
    show()
    press('Put in an example')
    const text = view.state.doc.toString()
    expect(text).to.include(
      '\\maketitle\n\nMass and energy belong together:\n\\begin{equation}'
    )
    screen.getByText(/^Beautiful/)
    undo(view)
    expect(view.state.doc.toString()).to.equal(DOC)
  })

  it('is done with the PDF only when a compile has made one', function () {
    localStorage.setItem(KEY, JSON.stringify({ at: 1, done: [] }))
    const startCompile = sinon.stub()
    show()
    setCompile({ startCompile, compiling: false })
    press('Make the PDF now')
    expect(startCompile).to.have.been.calledOnce
    setCompile({ compiling: true })
    setCompile({ compiling: false, error: 'failure' })
    screen.getByText(/^The PDF could not be made/)
    setCompile({ compiling: true })
    setCompile({ compiling: false, error: undefined, pdfFile: {} })
    screen.getByText(/^There it is/)
  })

  it('goes on where it stopped, and ends with three places', function () {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        at: 5,
        done: ['title', 'compile', 'section', 'formula', 'list', 'x'],
      })
    )
    show()
    screen.getByText('6 of 6')
    press('Put in an example')
    press('Finish')
    screen.getByRole('heading', { name: 'You made your first document!' })
    expect(
      screen.getAllByRole('link').map(link => link.getAttribute('href'))
    ).to.deep.equal(['/templates', '/learn'])
    press('Start again')
    screen.getByRole('heading', { name: 'Give it a title' })
  })

  it('asks for the main file in another one, and changes nothing', function () {
    view.destroy()
    open('\\section{A chapter}')
    show()
    screen.getByText(/^This step needs the main file/)
    expect(
      (
        screen.getByRole('button', {
          name: 'Put in an example',
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('moves with the arrow keys, gets small and closes with Escape', function () {
    show()
    const card = screen.getByRole('region', { name: 'First steps' })
    fireEvent.keyDown(screen.getByRole('button', { name: /^Move this card/ }), {
      key: 'ArrowRight',
    })
    expect(card.style.left).to.equal('24px')
    expect(JSON.parse(localStorage.getItem(KEY)!).place).to.deep.equal({
      x: 24,
      y: 0,
    })
    press('Make the card small')
    expect(screen.queryByRole('heading')).to.equal(null)
    press('Show the whole card')
    fireEvent.keyDown(screen.getByRole('heading'), { key: 'Escape' })
    expect(onClose).to.have.been.calledOnce
  })

  describe('from the toolbox', function () {
    function Open() {
      const { registry } = useCommandRegistry()
      const command = registry.get('first-steps')
      return command ? (
        <button onClick={() => command.handler?.({})}>open it</button>
      ) : null
    }
    const render = (props = {}) =>
      renderWithEditorContext(
        <>
          <FirstStepsController />
          <Open />
        </>,
        props as any
      )

    it('opens, and never by itself', async function () {
      clock.restore()
      localStorage.setItem(KEY, JSON.stringify({ at: 2, done: [] }))
      render()
      expect(screen.queryByRole('region', { name: 'First steps' })).to.equal(
        null
      )
      press('open it')
      await screen.findByRole('region', { name: 'First steps' })
    })

    it('is not there for readers', function () {
      render({ permissionsLevel: 'readOnly' })
      expect(screen.queryByText('open it')).to.equal(null)
    })
  })
})
