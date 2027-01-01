import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import ReadAloudController from '../../frontend/js/components/read-aloud-controller'
import { FakeSynth, HINDI, installSpeech, ONLINE } from './fake-speech'

const DOC =
  '\\begin{document}\n\\section{A}\nFirst one. Second \\emph{one}. Third one.\n\\section{B}\nOther.\n\\end{document}\n'

const makeState = (doc: string, cursor: number, head = cursor) =>
  EditorState.create({
    doc,
    selection: { anchor: cursor, head },
    extensions: [LaTeXLanguage],
  })

describe('read aloud: in the editor', function () {
  let view: EditorView
  let registry: Map<string, Command>
  let synth: FakeSynth
  let restore: () => void
  let redraw: (layout?: string) => void
  let unmount: () => void

  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }

  function setup(state = makeState(DOC, DOC.indexOf('irst one'))) {
    const tree = (layout: string): ReactNode => {
      const contexts: [Context<any>, unknown][] = [
        [LayoutContext, { view: layout }],
        [CodeMirrorViewContext, view],
        [CodeMirrorStateContext, view.state],
      ]
      return (
        <CommandRegistryProvider>
          {contexts.reduceRight<ReactNode>(
            (children, [{ Provider }, value]) => (
              <Provider value={value}>{children}</Provider>
            ),
            <>
              <Registry />
              <ReadAloudController />
            </>
          )}
        </CommandRegistryProvider>
      )
    }
    view = new EditorView({
      state,
      parent: document.body,
      dispatchTransactions: trs => {
        view.update(trs)
        redraw?.()
      },
    })
    const result = render(tree('editor'))
    redraw = (layout = 'editor') => result.rerender(tree(layout))
    unmount = result.unmount
  }

  const open = async () => {
    await act(async () => registry.get('read-aloud')!.handler!({} as any))
    await screen.findByRole('region', { name: 'Read aloud' })
  }
  const marked = () =>
    [...view.dom.querySelectorAll('.ol-cm-read-aloud')]
      .map(element => element.textContent)
      .join('')
  const press = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }))
  const speaks = (text: string) =>
    waitFor(() => expect(synth.last?.text).to.equal(text))
  const finish = () => act(() => synth.finish())

  beforeEach(function () {
    window.localStorage.clear()
    // jsdom has no layout
    sinon.stub(EditorView.prototype, 'coordsAtPos').returns(null)
    synth = new FakeSynth()
    restore = installSpeech(synth)
  })

  afterEach(function () {
    redraw = () => {}
    unmount?.()
    view.destroy()
    restore()
    resetMeta()
    sinon.restore()
  })

  it('reads from the cursor to the end of the section, marking each sentence', async function () {
    setup()
    await open()
    await speaks('First one.')
    expect(marked()).to.equal('First one.')
    screen.getByText('1 of 3')
    finish()
    await speaks('Second one.')
    expect(marked()).to.equal('Second \\emph{one}.')
    finish()
    await speaks('Third one.')
    finish()
    await waitFor(() => expect(marked()).to.equal(''))
    expect(synth.spoken).to.have.length(3)
    expect(view.state.doc.toString()).to.equal(DOC)
    screen.getByRole('button', { name: 'Play' })
  })

  it('reads the selection', async function () {
    const from = DOC.indexOf('Second')
    setup(makeState(DOC, from, from + 'Second \\emph{one}.'.length))
    await open()
    await speaks('Second one.')
    screen.getByText('1 of 1')
  })

  it('pauses, moves and stops with the buttons', async function () {
    setup()
    await open()
    await speaks('First one.')
    const next = screen.getByRole('button', { name: 'Next sentence' })
    next.focus()
    press('Next sentence')
    await speaks('Second one.')
    expect(document.activeElement === next).to.equal(true)
    press('Pause')
    expect(synth.speaking).to.equal(false)
    press('Previous sentence')
    expect(marked()).to.equal('First one.')
    press('Play')
    await waitFor(() => expect(synth.spoken).to.have.length(3))
    press('Stop')
    expect(synth.speaking).to.equal(false)
    expect(marked()).to.equal('')
  })

  it('offers the voices of the device and remembers voice and speed', async function () {
    setup()
    await open()
    await speaks('First one.')
    const voices = screen.getByLabelText<HTMLSelectElement>('Voice')
    expect([...voices.options].map(({ text }) => text)).to.deep.equal([
      'Zira',
      'Ravi',
      'Hemant',
    ])
    expect(voices.value).to.equal('Ravi')
    fireEvent.change(voices, { target: { value: 'Hemant' } })
    await waitFor(() => expect(synth.last.voice).to.equal(HINDI))
    fireEvent.change(screen.getByLabelText('Speed'), {
      target: { value: '1.5' },
    })
    await waitFor(() => expect(synth.last.rate).to.equal(1.5))
    press('Close the player')
    await open()
    await waitFor(() =>
      expect(screen.getByLabelText<HTMLSelectElement>('Voice').value).to.equal(
        'Hemant'
      )
    )
    expect(screen.getByLabelText<HTMLSelectElement>('Speed').value).to.equal(
      '1.5'
    )
  })

  it('explains that there is no voice on the device, and sends nothing', async function () {
    this.timeout(8000)
    synth.voices = [ONLINE]
    setup()
    await open()
    await screen.findByText(
      'This device has no voice that can read your text.',
      {},
      { timeout: 5000 }
    )
    expect(synth.spoken).to.deep.equal([])
    expect(screen.queryByRole('button', { name: 'Play' })).to.equal(null)
  })

  it('explains it also in a browser that can not speak at all', async function () {
    restore()
    restore = installSpeech(undefined)
    setup()
    await open()
    await screen.findByText('This device has no voice that can read your text.')
  })

  it('says when there is nothing to read', async function () {
    setup(makeState('\\maketitle\n% only a comment', 3))
    await open()
    await screen.findByText(/There is nothing to read here/)
    expect(synth.spoken).to.deep.equal([])
  })

  it('keeps its place when somebody else types meanwhile', async function () {
    setup()
    await open()
    await speaks('First one.')
    act(() => {
      view.dispatch({ changes: { from: 0, insert: '% a new line\n' } })
      const at = view.state.doc.toString().indexOf('Second')
      view.dispatch({ changes: { from: at, insert: 'New one. ' } })
    })
    expect(marked()).to.equal('First one.')
    finish()
    await speaks('New one.')
    expect(marked()).to.equal('New one.')
    screen.getByText('2 of 4')
  })

  it('reads the text as it is now after a pause or a stop', async function () {
    setup()
    await open()
    await speaks('First one.')
    finish()
    await speaks('Second one.')
    press('Pause')
    const change = (from: string, insert: string) =>
      act(() => {
        const at = view.state.doc.toString().indexOf(from)
        view.dispatch({ changes: { from: at, to: at + from.length, insert } })
      })
    change('\\section{A}', '\\section{A longer title}')
    change('Second', 'Next')
    press('Play')
    await speaks('Next one.')
    expect(marked()).to.equal('Next \\emph{one}.')
    press('Stop')
    change('First', 'My first')
    press('Play')
    await speaks('My first one.')
    expect(marked()).to.equal('My first one.')
    change('first one', 'very first one')
    fireEvent.change(screen.getByLabelText('Speed'), {
      target: { value: '1.5' },
    })
    await speaks('My very first one.')
    press('Stop')
    change('very ', '')
    press('Next sentence')
    expect(marked()).to.equal('Next \\emph{one}.')
  })

  it('does not take the focus from the text when the voices change', async function () {
    setup()
    await open()
    await speaks('First one.')
    await act(() => new Promise(resolve => setTimeout(resolve, 450)))
    act(() => view.focus())
    act(() => {
      synth.dispatchEvent(new Event('voiceschanged'))
    })
    await act(() => new Promise(resolve => setTimeout(resolve, 450)))
    expect(view.hasFocus).to.equal(true)
  })

  it('goes silent when it is closed, with Escape too', async function () {
    setup()
    await open()
    await speaks('First one.')
    fireEvent.keyDown(screen.getByRole('button', { name: 'Pause' }), {
      key: 'Escape',
    })
    expect(synth.speaking).to.equal(false)
    expect(screen.queryByRole('region', { name: 'Read aloud' })).to.equal(null)
    expect(marked()).to.equal('')
  })

  it('goes silent when another file opens', async function () {
    setup()
    await open()
    await speaks('First one.')
    act(() => {
      view.setState(makeState('Another file.', 0))
      redraw()
    })
    expect(synth.speaking).to.equal(false)
    expect(screen.queryByRole('region', { name: 'Read aloud' })).to.equal(null)
  })

  it('goes silent when the page is left or the editor goes away', async function () {
    setup()
    await open()
    await speaks('First one.')
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(synth.speaking).to.equal(false)
    press('Play')
    await waitFor(() => expect(synth.speaking).to.equal(true))
    act(() => redraw('pdf'))
    expect(synth.speaking).to.equal(false)
    expect(registry.has('read-aloud')).to.equal(false)
  })

  it('is not there when the server switches it off', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['read-aloud'],
    } as any)
    setup()
    expect(registry.has('read-aloud')).to.equal(false)
  })
})
