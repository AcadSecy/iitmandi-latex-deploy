import type { Context, ReactNode } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  Command,
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import SlideHelperController from '../../frontend/js/components/slide-helper-controller'

const DECK = `\\documentclass{beamer}
\\begin{document}

\\begin{frame}{One}
  Te¦xt
\\end{frame}

\\begin{frame}
  \\tiny some words that nobody reads here
\\end{frame}

\\end{document}
`

describe('SlideHelperController', function () {
  let view: EditorView
  let registry: Map<string, Command>
  let makeSlides: sinon.SinonStub
  let openDocWithId: sinon.SinonStub

  function Registry() {
    useCommandProvider(
      () => [
        { id: 'slides-from-report', label: 'Slides', handler: makeSlides },
      ],
      []
    )
    registry = useCommandRegistry().registry
    return null
  }

  async function setup(marked: string, texts: Record<string, string> = {}) {
    const cursor = marked.indexOf('¦')
    const doc = marked.replace('¦', '')
    view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: Math.max(0, cursor) },
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
    const files: Record<string, string> = { 'open.tex': doc, ...texts }
    const contexts: [Context<any>, unknown][] = [
      [PermissionsContext, { trackedWrite: true, write: true }],
      [LayoutContext, { view: 'editor' }],
      [
        ProjectContext,
        {
          project: { rootDocId: texts['main.tex'] ? 'main.tex' : 'open.tex' },
          projectSnapshot: {
            refresh: async () => {},
            getDocPaths: () => Object.keys(files),
            getDocContents: (path: string) => files[path],
            getBinaryFilePathsWithHash: () => [],
          },
        },
      ],
      [
        FileTreeDataContext,
        {
          fileTreeData: {
            docs: [],
            folders: [],
            fileRefs: [{ _id: 'p', name: 'cat.png' }],
          },
        },
      ],
      [
        FileTreePathContext,
        {
          pathInFolder: (id: string) => id,
          previewByPath: () => null,
          findEntityByPath: (path: string) =>
            files[path] ? { type: 'doc', entity: { _id: path } } : null,
        },
      ],
      [EditorOpenDocContext, { currentDocumentId: 'open.tex' }],
      [
        EditorManagerContext,
        { openDocWithId, openDocs: { awaitBufferedOps: async () => {} } },
      ],
      [DetachCompileContext, { startCompile: sinon.stub(), uncompiled: true }],
      [CodeMirrorViewContext, view],
      [CodeMirrorStateContext, view.state],
    ]
    render(
      <CommandRegistryProvider>
        {contexts.reduceRight<ReactNode>(
          (children, [{ Provider }, value]) => (
            <Provider value={value}>{children}</Provider>
          ),
          <>
            <SlideHelperController />
            <Registry />
          </>
        )}
      </CommandRegistryProvider>
    )
    act(() => registry.get('insert-slide')!.handler!({}))
    await screen.findByRole('dialog', {}, { timeout: 8000 })
    await waitFor(() =>
      screen.getByRole('button', { name: /^(Close|Cancel)$/ })
    )
  }
  const text = () => view.state.doc.toString()
  const choose = (layout: string) =>
    fireEvent.click(
      document.querySelector(`#slide-helper-modal input[value="${layout}"]`)!
    )
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const press = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole('button', { name }))

  beforeEach(function () {
    resetMeta()
    makeSlides = sinon.stub()
    openDocWithId = sinon.stub()
  })
  afterEach(function () {
    cleanup()
    view?.destroy()
    resetMeta()
  })

  it('inserts a slide after the current one, and one undo takes it back', async function () {
    await setup(DECK)
    screen.getByText('It goes after slide 1: One')
    choose('table')
    type('Title', 'A & B')
    press('Insert the slide')
    expect(text()).to.match(
      /\\usepackage\{booktabs\}\n\\begin\{document\}[^]*\{One\}\n {2}Text\n\\end\{frame\}\n\n\\begin\{frame\}\{A \\& B\}[^]*\\end\{frame\}\n\n\\begin\{frame\}\n {2}\\tiny/
    )
    expect(
      text().slice(0, view.state.selection.main.head).endsWith('\\end{frame}')
    ).to.equal(true)
    undo(view)
    expect(text()).to.equal(DECK.replace('¦', ''))
  })

  it('counts on the text as it is when the button is pressed', async function () {
    await setup(DECK)
    act(() =>
      view.dispatch({
        changes: {
          from: text().indexOf('\\begin{frame}'),
          insert: '\\begin{frame}{Zero}\n\\end{frame}\n\n',
        },
      })
    )
    choose('points')
    press('Insert the slide')
    const titles = [...text().matchAll(/\\begin\{frame\}(\{[^}]*\})?/g)]
    expect(titles.map(match => match[1])).to.deep.equal([
      '{Zero}',
      '{One}',
      '{The title of this slide}',
      undefined,
    ])
  })

  it('keeps a text when another layout is chosen', async function () {
    await setup(DECK)
    choose('points')
    type('Title', 'Mine')
    type('Points, one on each line', 'First')
    choose('picture-right')
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).to.equal(
      'Mine'
    )
    fireEvent.change(screen.getByLabelText('Picture'), {
      target: { value: 'cat.png' },
    })
    expect(screen.getByTestId('slide-helper-code').textContent).to.include(
      'keepaspectratio]{cat.png}'
    )
  })

  it('does not insert what LaTeX cannot read', async function () {
    await setup(DECK)
    choose('points')
    type('Title', 'costs $5')
    press('Insert the slide')
    expect(text()).to.equal(DECK.replace('¦', ''))
    screen.getByText(/^A \$ sign has no partner/)
  })

  it('loads a Hindi font for a slide with Hindi, once', async function () {
    await setup(DECK)
    choose('points')
    type('Title', 'नमस्ते')
    press('Insert the slide')
    expect(text()).to.include('\\begin{frame}{\\texthindi{नमस्ते}}')
    expect(text().split('\\begin{document}')[0]).to.include(
      '\\setotherlanguage{hindi}'
    )
    undo(view)
    expect(text()).to.equal(DECK.replace('¦', ''))
  })

  it('says what the main file needs in a file of its own', async function () {
    await setup('\\begin{frame}{One}\n¦\\end{frame}\n', {
      'main.tex':
        '\\documentclass{beamer}\n\\begin{document}\n\\input{open}\n\\end{document}',
    })
    choose('code')
    expect(
      document.querySelector('.slide-helper-needs pre')!.textContent
    ).to.equal('\\usepackage{listings}')
    press('Insert the slide')
    expect(text()).not.to.include('usepackage')
  })

  it('checks the slides and goes to the place', async function () {
    await setup(DECK)
    fireEvent.click(document.getElementById('slide-helper-tab-check')!)
    await screen.findByText('1 of 2 slides is worth a look')
    screen.getByText('No title')
    press(/^Very small letters/)
    expect(openDocWithId.firstCall.args).to.deep.equal([
      'open.tex',
      { gotoLine: 9, gotoColumn: 0 },
    ])
    expect(screen.queryByRole('dialog')).to.equal(null)
  })

  it('offers to make slides of a report', async function () {
    await setup(
      '\\documentclass{article}\n\\begin{document}\n¦\n\\end{document}'
    )
    screen.getByText('This document is not a set of slides')
    press('Slides from this report')
    expect(makeSlides.calledOnce).to.equal(true)
  })
})
