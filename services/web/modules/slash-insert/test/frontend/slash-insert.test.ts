import { expect } from 'chai'
import {
  acceptCompletion,
  closeCompletion,
  CompletionContext,
  completionStatus,
  currentCompletions,
  nextSnippetField,
  snippet,
  startCompletion,
} from '@codemirror/autocomplete'
import {
  EditorState,
  EditorSelection,
  Extension,
  StateEffect,
  Transaction,
} from '@codemirror/state'
import { history, redo, undo, undoDepth } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import {
  LanguageSupport,
  ensureSyntaxTree,
  indentUnit,
} from '@codemirror/language'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  setVisual,
  visual,
} from '@/features/source-editor/extensions/visual/visual'
import {
  autoComplete,
  setAutoComplete,
} from '@/features/source-editor/extensions/auto-complete'
import {
  editable,
  setEditable,
} from '@/features/source-editor/extensions/editable'
import {
  insertCite,
  openCitationPicker,
  insertTable,
  wrapInDisplayMath,
} from '@/features/source-editor/extensions/toolbar/commands'
import {
  FigureModalProvider,
  FigureModalSource,
  useFigureModalContext,
} from '@/features/source-editor/components/figure-modal/figure-modal-context'
import * as figureModalContext from '@/features/source-editor/components/figure-modal/figure-modal-context'
import { FigureModalCurrentProjectSource } from '@/features/source-editor/components/figure-modal/file-sources/figure-modal-project-source'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { IdeContext } from '@/shared/context/ide-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { createElement, Fragment, ReactNode, useEffect } from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react'
import sinon from 'sinon'
import ReferencePickerController from '../../../reference-picker/frontend/components/reference-picker-controller'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { ReferencesContext } from '@/features/ide-react/context/references-context'
import { FigureModal } from '@/features/source-editor/components/figure-modal/figure-modal'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { FileRef } from '../../../../types/file-ref'
import {
  editFigureDataEffect,
  FigureData,
  figureModal,
} from '@/features/source-editor/extensions/figure-modal'
import slashInsert from '../../frontend/completions/slash-insert'
import {
  blockTemplates,
  insertFootnote,
  insertSnippet,
} from '../../frontend/completions/blocks'
import { labelKind, labelSections } from '../../frontend/completions/references'
import {
  Metadata,
  metadataState,
} from '@/features/source-editor/extensions/language'
import { refArgumentCompletionSource } from '@/features/source-editor/languages/latex/complete'
import i18n from 'i18next'
import { keymaps } from '@/features/source-editor/extensions/keymaps'
import { shortcuts } from '@/features/source-editor/extensions/shortcuts'

function cursorState(
  doc: string,
  cursorPos = doc.length,
  extensions: Extension = []
) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursorPos),
    extensions: [
      new LanguageSupport(LaTeXLanguage),
      indentUnit.of('    '),
      extensions,
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return state
}

// New option names come from translation keys; compare through i18n so the
// assertions hold whether or not en.json already has the English text.
const t = (key: string) => i18n.t(key)
const mainLabels = () => [
  'Display math',
  'Table',
  'Figure',
  'Citation',
  t('section'),
  t('subsection'),
  'Bullet list',
  'Numbered list',
  t('numbered_equation'),
  t('footnote'),
  t('code_listing'),
  'Reference',
]

function complete(state: EditorState) {
  return slashInsert(
    new CompletionContext(state, state.selection.main.head, false)
  )
}

function ProjectFiles() {
  const { source, getPath, dispatch } = useFigureModalContext()
  useEffect(() => {
    dispatch({
      source: FigureModalSource.FILE_TREE,
      getPath: async () => 'old.png',
    })
  }, [dispatch])
  return createElement(
    Fragment,
    null,
    createElement(FigureModalCurrentProjectSource),
    createElement('output', null, `${source}:${Boolean(getPath)}`)
  )
}

describe('slash Figure project files', function () {
  afterEach(cleanup)

  function mount(
    write: boolean,
    child: ReactNode = createElement(
      FigureModalProvider,
      null,
      createElement(ProjectFiles)
    ),
    fileRefs: FileRef[] = []
  ) {
    return render(
      createElement(
        PermissionsContext.Provider,
        {
          value: {
            read: true,
            write,
            admin: false,
            comment: true,
            resolveOwnComments: false,
            resolveAllComments: false,
            trackedWrite: write,
            labelVersion: false,
          },
        },
        createElement(
          FileTreeDataContext.Provider,
          {
            value: {
              fileTreeData: {
                _id: 'root',
                name: 'rootFolder',
                docs: [],
                folders: [],
                fileRefs,
              },
              fileCount: 0,
              fileTreeReadOnly: !write,
              hasFolders: false,
              selectedEntities: [],
              setSelectedEntities() {},
              dispatchRename() {},
              dispatchMove() {},
              dispatchDelete() {},
              dispatchCreateFolder() {},
              dispatchCreateDoc() {},
              dispatchCreateFile() {},
            },
          },
          child
        )
      )
    )
  }

  it('keeps Upload reachable even with no project images', function () {
    const screen = mount(true)
    expect(screen.getByDisplayValue('No image files found')).to.exist
    fireEvent.click(
      screen.getByRole('button', { name: 'Upload from computer' })
    )
    expect(screen.getByRole('status').textContent).to.equal(
      `${FigureModalSource.FILE_UPLOAD}:false`
    )
  })

  it('does not offer Upload without write permission', function () {
    const screen = mount(false)
    expect(screen.queryByRole('button', { name: 'Upload from computer' })).to.be
      .null
  })

  for (const staleFigure of [false, true]) {
    it(`uses the existing Figure modal${staleFigure ? ' after editing another figure' : ''} and undoes its saved LaTeX including the query`, async function () {
      const oldFigure =
        '\\begin{figure}\\includegraphics{old.png}\\end{figure}\n'
      const original = `${staleFigure ? oldFigure : ''}/Figure`
      const view = new EditorView({
        state: cursorState(original, original.length, [
          history({ newGroupDelay: 250 }),
          figureModal(),
        ]),
      })
      if (staleFigure) {
        const graphicsFrom = oldFigure.indexOf('\\includegraphics')
        const fileFrom = oldFigure.indexOf('old.png')
        view.dispatch({
          effects: editFigureDataEffect.of(
            new FigureData({
              from: 0,
              to: oldFigure.length - 1,
              caption: null,
              label: null,
              graphicsCommand: { from: graphicsFrom, to: fileFrom + 8 },
              file: { from: fileFrom, to: fileFrom + 7, path: 'old.png' },
              graphicsCommandArguments: null,
            })
          ),
        })
      }
      const screen = mount(
        true,
        createElement(
          CodeMirrorViewContext.Provider,
          { value: view },
          createElement(SplitTestProvider, null, createElement(FigureModal))
        ),
        [{ _id: 'image', name: 'example.png', hash: 'image-hash' }]
      )
      const savedBlock =
        '\\begin{figure}\n    \\centering\n    \\includegraphics[width=0.5\\linewidth]{example.png}\n    \\caption{Enter Caption}\n    \\label{fig:placeholder}\n\\end{figure}'
      const saved = `${staleFigure ? oldFigure : ''}${savedBlock}`
      try {
        act(() => applyOption(view, 'Figure'))
        expect(view.state.doc.toString()).to.equal(staleFigure ? oldFigure : '')
        fireEvent.click(
          await screen.findByRole('combobox', { name: 'Image file' })
        )
        fireEvent.click(await screen.findByText('example.png'))
        const clock = sinon.useFakeTimers({
          now: Date.now() + 60000,
          toFake: ['Date'],
        })
        try {
          fireEvent.click(screen.getByRole('button', { name: 'Insert figure' }))
          await waitFor(() => expect(view.state.doc.toString()).to.equal(saved))
        } finally {
          clock.restore()
        }
        expect(
          view.state.sliceDoc(
            view.state.selection.main.from,
            view.state.selection.main.to
          )
        ).to.equal('Enter Caption')
        expect(undoDepth(view.state)).to.equal(1)
        undo(view)
        expect(view.state.doc.toString()).to.equal(original)
        expect(view.state.selection.main.head).to.equal(original.length)
        redo(view)
        expect(view.state.doc.toString()).to.equal(saved)
      } finally {
        cleanup()
        view.destroy()
      }
    })
  }

  for (const replacement of [false, true]) {
    it(`ignores a ${replacement ? 'replaced' : 'canceled'} Figure insertion while its file path is pending`, async function () {
      let setPath!: ReturnType<typeof useFigureModalContext>['dispatch']
      const originalContext = figureModalContext.useFigureModalContext
      const contextStub = sinon
        .stub(figureModalContext, 'useFigureModalContext')
        .callsFake(() => {
          const context = originalContext()
          setPath = context.dispatch
          return context
        })
      const original = '/Figure'
      const view = new EditorView({
        state: cursorState(original, original.length, [
          history(),
          figureModal(),
        ]),
      })
      const screen = mount(
        true,
        createElement(
          CodeMirrorViewContext.Provider,
          { value: view },
          createElement(SplitTestProvider, null, createElement(FigureModal))
        )
      )
      try {
        act(() => applyOption(view, 'Figure'))
        await waitFor(() => expect(setPath).to.be.a('function'))
        let resolvePath!: (path: string) => void
        const pendingPath = new Promise<string>(resolve => {
          resolvePath = resolve
        })
        const getPath = sinon.spy(() => pendingPath)
        act(() => setPath({ getPath }))
        fireEvent.click(screen.getByRole('button', { name: 'Insert figure' }))
        expect(getPath).to.have.been.calledOnce

        if (replacement) {
          act(() => {
            view.dispatch({
              changes: { from: 0, insert: original },
              selection: { anchor: original.length },
              userEvent: 'input.type',
            })
            applyOption(view, 'Figure')
            setPath({ getPath: async () => 'new.png' })
          })
        } else {
          fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
        }
        const doc = view.state.doc.toString()
        const selection = view.state.selection
        await act(async () => {
          resolvePath('old.png')
          await pendingPath
        })
        expect(view.state.doc.toString()).to.equal(doc)
        expect(view.state.selection.eq(selection)).to.be.true

        if (replacement) {
          expect(screen.getByRole('dialog')).to.exist
          fireEvent.click(screen.getByRole('button', { name: 'Insert figure' }))
          await waitFor(() =>
            expect(view.state.doc.toString()).to.include('{new.png}')
          )
          expect(view.state.doc.toString()).not.to.include('old.png')
        } else {
          expect(screen.queryByRole('dialog')).to.be.null
          undo(view)
          expect(view.state.doc.toString()).to.equal(original)
        }
      } finally {
        cleanup()
        contextStub.restore()
        view.destroy()
      }
    })
  }
})

describe('slash insert completions', function () {
  it('opens Figure in project files after removing the slash query', function () {
    const view = new EditorView({ state: cursorState('/Figure') })
    let detail: { source: FigureModalSource } | undefined
    let sourceAtOpen: string | undefined
    const listener = (event: Event) => {
      detail = (event as CustomEvent).detail
      sourceAtOpen = view.state.doc.toString()
    }
    window.addEventListener('figure-modal:open', listener)
    try {
      const result = slashInsert(
        new CompletionContext(view.state, 7, false, view)
      )!
      const figure = result.options.find(option => option.label === 'Figure')!
      if (typeof figure.apply !== 'function') {
        throw new Error('Expected a Figure command completion')
      }
      figure.apply(view, figure, result.from, 7)
      expect(sourceAtOpen).to.equal('')
      expect(view.state.selection.main.head).to.equal(0)
      expect(detail?.source).to.equal(FigureModalSource.FILE_TREE)
    } finally {
      window.removeEventListener('figure-modal:open', listener)
      view.destroy()
    }
  })

  it('offers block and reference options after a slash on an otherwise blank line', function () {
    const result = complete(cursorState('hello\n/\nworld', 7))
    expect(result?.from).to.equal(7)
    expect(result?.options.map(option => option.label)).to.deep.equal(
      mainLabels()
    )
  })

  it('accepts optional letters after the slash', function () {
    const result = complete(cursorState('/Eq'))
    expect(result?.from).to.equal(1)
    expect(result?.options).to.have.length(mainLabels().length)
  })

  for (const doc of ['', 'hello /', ' /', '/ text', '/eq1', '/eq more']) {
    it(`returns null for a line containing ${JSON.stringify(doc)}`, function () {
      expect(complete(cursorState(doc))).to.be.null
    })
  }

  it('returns null when text remains after the cursor', function () {
    expect(complete(cursorState('/eq', 1))).to.be.null
  })

  it('returns null with an active selection', function () {
    const state = cursorState('/eq').update({
      selection: EditorSelection.range(1, 3),
    }).state
    expect(complete(state)).to.be.null
  })

  it('accepts letters outside ASCII after the slash', function () {
    expect(complete(cursorState('/表'))?.options).to.have.length(
      mainLabels().length
    )
  })

  it('returns null with more than one cursor', function () {
    const state = cursorState(
      '/\n/',
      3,
      EditorState.allowMultipleSelections.of(true)
    ).update({
      selection: EditorSelection.create([
        EditorSelection.cursor(1),
        EditorSelection.cursor(3),
      ]),
    }).state
    expect(complete(state)).to.be.null
  })

  it('returns null before the parser reaches the cursor', function () {
    const doc = 'text \\emph{x}\n'.repeat(80000) + '/'
    const state = EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: new LanguageSupport(LaTeXLanguage),
    })
    expect(complete(state)).to.be.null
  })

  it('returns null in a read-only state', function () {
    expect(complete(cursorState('/', 1, EditorState.readOnly.of(true)))).to.be
      .null
  })

  it('returns null in Visual mode', function () {
    const view = new EditorView({
      state: cursorState('/', 1, visual('main.tex', true)),
    })
    try {
      expect(slashInsert(new CompletionContext(view.state, 1, false, view))).to
        .be.null
    } finally {
      view.destroy()
    }
  })

  for (const [name, before, after] of [
    ['inline math', '$\n', '\n$'],
    ['display math', '\\[\n', '\n\\]'],
    ['equation', '\\begin{equation}\n', '\n\\end{equation}'],
    ['align', '\\begin{align}\n', '\n\\end{align}'],
    ['verbatim', '\\begin{verbatim}\n', '\n\\end{verbatim}'],
    ['listing', '\\begin{lstlisting}\n', '\n\\end{lstlisting}'],
    ['comment', '\\begin{comment}\n', '\n\\end{comment}'],
    ['text argument', '\\textbf{\n', '\n}'],
    ['section argument', '\\section{\n', '\n}'],
    ['optional argument', '\\cite[\n', '\n]{key}'],
    ['unknown command argument', '\\custom{\n', '\n}'],
    ['unfinished argument', '\\textbf{\n', ''],
  ]) {
    it(`returns null inside ${name}`, function () {
      const state = cursorState(`${before}/${after}`, before.length + 1)
      expect(complete(state)).to.be.null
    })
  }

  it('returns null in a line comment', function () {
    expect(complete(cursorState('% /'))).to.be.null
  })

  it('allows a slash on the line after a comment', function () {
    expect(complete(cursorState('% comment\n/'))).not.to.be.null
  })
})

function applyOption(view: EditorView, label: string) {
  const to = view.state.selection.main.head
  const result = slashInsert(
    new CompletionContext(view.state, to, false, view)
  )!
  const option = result.options.find(option => option.label === label)!
  if (typeof option.apply !== 'function') throw new Error('Expected a command')
  option.apply(view, option, result.from, to)
}

describe('slash insertion transactions', function () {
  let view: EditorView
  afterEach(function () {
    cleanup()
    view?.destroy()
    sinon.restore()
  })

  const commands: [string, (view: EditorView) => unknown][] = [
    ['display_math', wrapInDisplayMath],
    ['table', (view: EditorView) => insertTable(view, 3, 3)],
    ['citation', insertCite],
    ['section', insertSnippet(blockTemplates.section)],
    ['subsection', insertSnippet(blockTemplates.subsection)],
    ['bullet_list', insertSnippet(blockTemplates.itemize)],
    ['numbered_list', insertSnippet(blockTemplates.enumerate)],
    ['numbered_equation', insertSnippet(blockTemplates.equation)],
    ['footnote', insertFootnote],
    ['code_listing', insertSnippet(blockTemplates.verbatim)],
  ]
  for (const [key, command] of commands) {
    it(`replaces a query with ${key} in one transaction and restores it with one undo`, function () {
      const label = t(key)
      const original = 'before\n/query\nafter'
      const cursor = original.indexOf('\nafter')
      let changes = 0
      view = new EditorView({
        state: cursorState(original, cursor, [
          history({ newGroupDelay: 250 }),
          EditorView.updateListener.of(update => {
            changes += update.transactions.filter(tr => tr.docChanged).length
          }),
        ]),
      })
      const expected = new EditorView({
        state: cursorState('before\n\nafter', 7),
      })
      try {
        command(expected)
        applyOption(view, label)
        expect(view.state.doc.toString()).to.equal(
          expected.state.doc.toString()
        )
        expect(view.state.selection.eq(expected.state.selection)).to.be.true
        expect(changes).to.equal(1)
        expect(undoDepth(view.state)).to.equal(1)
        expect(undo(view)).to.be.true
        expect(view.state.doc.toString()).to.equal(original)
        expect(view.state.selection.main.head).to.equal(cursor)
        expect(redo(view)).to.be.true
        expect(view.state.doc.toString()).to.equal(
          expected.state.doc.toString()
        )
      } finally {
        expected.destroy()
      }
    })
  }

  it('does not merge a toolbar insertion with preceding or subsequent typing', function () {
    view = new EditorView({ state: cursorState('/', 1, history()) })
    view.dispatch({
      changes: { from: 1, insert: 'Table' },
      selection: { anchor: 6 },
      userEvent: 'input.type',
    })
    applyOption(view, 'Table')
    const inserted = view.state.doc.toString()
    view.dispatch({
      changes: { from: view.state.selection.main.head, insert: 'cell' },
      userEvent: 'input.type',
    })
    undo(view)
    expect(view.state.doc.toString()).to.equal(inserted)
    undo(view)
    expect(view.state.doc.toString()).to.equal('/Table')
    undo(view)
    expect(view.state.doc.toString()).to.equal('/')
  })

  it('makes removing a Figure query undoable before confirmation', function () {
    view = new EditorView({ state: cursorState('/Figure', 7, history()) })
    applyOption(view, 'Figure')
    expect(view.state.doc.toString()).to.equal('')
    expect(undo(view)).to.be.true
    expect(view.state.doc.toString()).to.equal('/Figure')
    expect(view.state.selection.main.head).to.equal(7)
  })

  it('passes explicit bounds to the citation picker without a duplicate cite', function () {
    view = new EditorView({ state: cursorState('/Citation', 9, history()) })
    let detail: any
    const listener = (event: Event) => {
      detail = (event as CustomEvent).detail
    }
    window.addEventListener('reference:openPicker', listener)
    try {
      applyOption(view, 'Citation')
      expect(view.state.doc.toString()).to.equal('\\cite{}')
      expect(detail).to.include({
        insertFrom: 6,
        insertTo: 6,
        braceFrom: 6,
        braceTo: 6,
      })
      expect(detail.selectedTokens).to.deep.equal([])
      expect(view.state.selection.main.head).to.equal(6)
    } finally {
      window.removeEventListener('reference:openPicker', listener)
    }
  })

  it('groups a delayed Figure modal insertion with query removal', function () {
    view = new EditorView({
      state: cursorState('/Figure', 7, history({ newGroupDelay: 250 })),
    })
    let detail: any
    const listener = (event: Event) => {
      detail = (event as CustomEvent).detail
    }
    window.addEventListener('figure-modal:open', listener)
    const clock = sinon.useFakeTimers({ now: 10000, toFake: ['Date'] })
    try {
      applyOption(view, 'Figure')
      expect(detail.insert).to.be.a('function')
      clock.tick(60000)
      detail.insert((target: Pick<EditorView, 'state' | 'dispatch'>) => {
        snippet(
          '\\begin{figure}\n\\includegraphics{example.png}\n\\end{figure}${}'
        )(target, { label: 'figure' }, 0, 0)
      })
      expect(view.state.doc.toString()).to.equal(
        '\\begin{figure}\n\\includegraphics{example.png}\n\\end{figure}'
      )
      expect(undoDepth(view.state)).to.equal(1)
      undo(view)
      expect(view.state.doc.toString()).to.equal('/Figure')
      expect(view.state.selection.main.head).to.equal(7)
      redo(view)
      expect(view.state.doc.toString()).to.include('example.png')
    } finally {
      window.removeEventListener('figure-modal:open', listener)
      clock.restore()
    }
  })

  it('isolates a canceled modal from subsequent typing', function () {
    view = new EditorView({ state: cursorState('/Figure', 7, history()) })
    let detail: any
    const listener = (event: Event) => {
      detail = (event as CustomEvent).detail
    }
    window.addEventListener('figure-modal:open', listener)
    try {
      applyOption(view, 'Figure')
      expect(detail.insert.cancel).to.be.a('function')
      detail.insert.cancel()
      view.dispatch({
        changes: { from: 0, insert: 'text' },
        userEvent: 'input.type',
      })
      undo(view)
      expect(view.state.doc.toString()).to.equal('')
      undo(view)
      expect(view.state.doc.toString()).to.equal('/Figure')
    } finally {
      window.removeEventListener('figure-modal:open', listener)
    }
  })

  for (const [name, change] of [
    [
      'read-only sharing',
      (view: EditorView) => view.dispatch(setEditable(false)),
    ],
    ['Visual mode', (view: EditorView) => view.dispatch(setVisual(true))],
    [
      'a new selection',
      (view: EditorView) => view.dispatch({ selection: { anchor: 0 } }),
    ],
    ['undo', (view: EditorView) => undo(view)],
    ['editor destruction', (view: EditorView) => view.destroy()],
  ] as const) {
    it(`rejects a stale Figure confirmation after ${name}`, function () {
      const original = 'before\n/Figure\nafter'
      view = new EditorView({
        state: cursorState(original, 14, [
          history(),
          editable(),
          visual('main.tex', false),
        ]),
      })
      view.dispatch(setEditable(true))
      let detail: any
      const listener = (event: Event) => {
        detail = (event as CustomEvent).detail
      }
      window.addEventListener('figure-modal:open', listener)
      try {
        applyOption(view, 'Figure')
        change(view)
        const doc = view.state.doc.toString()
        const selection = view.state.selection
        let applied = false
        detail.insert(() => {
          applied = true
        })
        expect(applied).to.be.false
        expect(view.state.doc.toString()).to.equal(doc)
        expect(view.state.selection.eq(selection)).to.be.true
      } finally {
        window.removeEventListener('figure-modal:open', listener)
      }
    })
  }

  const remote = (from: number, to: number, insert: string) => ({
    changes: { from, to, insert },
    annotations: [
      Transaction.remote.of(true),
      Transaction.addToHistory.of(false),
    ],
  })

  it('moves a Figure confirmation with the edits of other people', function () {
    view = new EditorView({
      state: cursorState('before\n/Figure\nafter', 14, [
        history(),
        editable(),
        visual('main.tex', false),
      ]),
    })
    view.dispatch(setEditable(true))
    let detail: any
    const listener = (event: Event) => {
      detail = (event as CustomEvent).detail
    }
    window.addEventListener('figure-modal:open', listener)
    try {
      applyOption(view, 'Figure')
      view.dispatch(remote(0, 3, 'typed above '))
      view.dispatch(remote(view.state.doc.length, view.state.doc.length, '!'))
      detail.insert(({ state, dispatch }: any) => {
        const { from } = state.selection.main
        dispatch({
          changes: { from, insert: 'FIGURE' },
          selection: { anchor: from + 3 },
        })
      })
      expect(view.state.doc.toString()).to.equal(
        'typed above ore\nFIGURE\nafter!'
      )
      expect(view.state.selection.main.head).to.equal(19)
      undo(view)
      expect(view.state.doc.toString()).to.equal(
        'typed above ore\n/Figure\nafter!'
      )
    } finally {
      window.removeEventListener('figure-modal:open', listener)
    }
  })

  function renderPicker() {
    // jsdom has no layout, and the picker only renders the visible rows
    sinon.stub(HTMLElement.prototype, 'offsetHeight').value(600)
    return render(
      createElement(
        EditorViewContext.Provider,
        { value: { view, setView() {} } },
        createElement(
          ReferencesContext.Provider,
          {
            value: {
              referenceKeys: new Set(['sample2026']),
              async indexAllReferences() {},
              async searchLocalReferences() {
                return {
                  hits: [
                    {
                      _source: {
                        EntryKey: 'sample2026',
                        Fields: {
                          author: 'Example',
                          title: 'Sample reference',
                          year: '2026',
                          date: '',
                          journal: '',
                        },
                      },
                    },
                  ],
                }
              },
            },
          },
          createElement(
            IdeContext.Provider,
            {
              value: {
                socket: { on() {}, removeListener() {} },
                unstableStore: {},
              } as never,
            },
            createElement(
              FileTreeDataContext.Provider,
              {
                value: {
                  fileTreeData: {
                    _id: 'root',
                    name: 'rootFolder',
                    docs: [],
                    folders: [],
                    fileRefs: [],
                  },
                } as never,
              },
              createElement(ReferencePickerController)
            )
          )
        )
      )
    )
  }

  it('uses the real picker and undoes a confirmed citation including the query', async function () {
    view = new EditorView({
      state: cursorState('/Citation', 9, history({ newGroupDelay: 250 })),
    })
    const screen = renderPicker()
    act(() => applyOption(view, 'Citation'))
    expect(view.state.doc.toString()).to.equal('\\cite{}')
    fireEvent.click(await screen.findByText('Sample reference'))
    const clock = sinon.useFakeTimers({
      now: Date.now() + 60000,
      toFake: ['Date'],
    })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
      expect(view.state.doc.toString()).to.equal('\\cite{sample2026}')
      expect(undoDepth(view.state)).to.equal(1)
      expect(view.state.selection.main.head).to.equal(16)
      undo(view)
      expect(view.state.doc.toString()).to.equal('/Citation')
      expect(view.state.selection.main.head).to.equal(9)
    } finally {
      clock.restore()
    }
  })

  it('inserts a citation from the toolbar before the selection with one Undo', async function () {
    const doc = 'The quick fox'
    view = new EditorView({ state: cursorState(doc, 4, history()) })
    view.dispatch({ selection: { anchor: 4, head: 9 } })
    const screen = renderPicker()
    act(() => openCitationPicker())
    expect(view.state.doc.toString()).to.equal(doc)
    fireEvent.click(await screen.findByText('Sample reference'))
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
    expect(view.state.doc.toString()).to.equal(
      'The \\cite{sample2026}quick fox'
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
  })

  it('keeps the citation it was opened on after an earlier search', async function () {
    const doc = '\\cite{knuth1984, lamport1994}'
    view = new EditorView({ state: cursorState(doc, 28, history()) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    fireEvent.change(await screen.findByLabelText(/^Search the .bib files/), {
      target: { value: 'sample' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    view.dispatch({ selection: { anchor: 6, head: 15 } })
    act(() => openCitationPicker())
    await screen.findByText('Sample reference')
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(view.state.doc.toString()).to.equal(doc)
  })

  it('puts a citation in its place when somebody typed above while the picker was open', async function () {
    const doc = 'First line.\n\\cite{other}.'
    view = new EditorView({ state: cursorState(doc, 23, history()) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    const option = await screen.findByText('Sample reference')
    act(() => view.dispatch(remote(0, 5, 'A new first')))
    fireEvent.click(option)
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
    expect(view.state.doc.toString()).to.equal(
      'A new first line.\n\\cite{other, sample2026}.'
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(
      'A new first line.\n\\cite{other}.'
    )
  })

  it('writes nothing when somebody deleted the citation while the picker was open', async function () {
    const doc = 'First line.\n\\cite{other}.'
    view = new EditorView({ state: cursorState(doc, 23, history()) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    const option = await screen.findByText('Sample reference')
    act(() => view.dispatch(remote(12, 25, '')))
    fireEvent.click(option)
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
    expect(view.state.doc.toString()).to.equal('First line.\n')
  })

  it('writes nothing when somebody emptied the citation while appending', async function () {
    const doc = 'First line.\n\\cite{other}.'
    view = new EditorView({ state: cursorState(doc, 23, history()) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    const option = await screen.findByText('Sample reference')
    act(() => view.dispatch(remote(18, 23, '')))
    fireEvent.click(option)
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
    expect(view.state.doc.toString()).to.equal('First line.\n\\cite{}.')
  })

  it('writes nothing when somebody edited the selected key while replacing', async function () {
    const doc = 'First line.\n\\cite{other}.'
    view = new EditorView({
      state: cursorState(doc, 18, history()).update({
        selection: { anchor: 18, head: 23 },
      }).state,
    })
    const screen = renderPicker()
    act(() => openCitationPicker())
    const option = await screen.findByText('Sample reference')
    act(() => view.dispatch(remote(20, 20, 'X')))
    fireEvent.click(option)
    fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
    expect(view.state.doc.toString()).to.equal('First line.\n\\cite{otXher}.')
  })

  it('leaves the document alone when the toolbar picker is cancelled', async function () {
    view = new EditorView({ state: cursorState('Text', 4, history()) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    await screen.findByText('Sample reference')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(view.state.doc.toString()).to.equal('Text')
    expect(undoDepth(view.state)).to.equal(0)
  })

  for (const { title, doc, anchor, head, expected } of [
    {
      title: 'a second citation right after one',
      doc: '\\cite{other}',
      anchor: 12,
      head: 12,
      expected: '\\cite{other}\\cite{sample2026}',
    },
    {
      title: 'a key when the selection runs out of a citation',
      doc: '\\cite{other} text',
      anchor: 11,
      head: 15,
      expected: '\\cite{other, sample2026} text',
    },
  ]) {
    it(`inserts ${title} from the toolbar`, async function () {
      view = new EditorView({ state: cursorState(doc) })
      view.dispatch({ selection: { anchor, head } })
      const screen = renderPicker()
      act(() => openCitationPicker())
      fireEvent.click(await screen.findByText('Sample reference'))
      fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
      expect(view.state.doc.toString()).to.equal(expected)
    })
  }

  it('adds to the citation the cursor is in from the toolbar', async function () {
    view = new EditorView({ state: cursorState('\\cite{other}', 11) })
    const screen = renderPicker()
    act(() => openCitationPicker())
    fireEvent.click(await screen.findByText('Sample reference'))
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }))
    expect(view.state.doc.toString()).to.equal('\\cite{other, sample2026}')
  })
})

for (const doc of [
  'https://example.com/',
  '\\url{https://example.com/}',
  '\\foo/',
  'mid/line prose',
  '\\verb|/|',
  '\\lstinline|/|',
]) {
  describe('literal slash contexts', function () {
    it(`keeps ${JSON.stringify(doc)} literal`, function () {
      const state = cursorState(doc, doc.indexOf('/') + 1)
      expect(complete(state)).to.be.null
      expect(state.doc.toString()).to.equal(doc)
    })
  })
}

describe('slash popup transitions', function () {
  let view: EditorView
  let removeModalListener: (() => void) | undefined
  afterEach(function () {
    removeModalListener?.()
    removeModalListener = undefined
    view?.destroy()
    sinon.restore()
  })
  function createPopup(enabled = true) {
    view = new EditorView({
      state: cursorState('/Table', 6, [
        history(),
        editable(),
        visual('main.tex', false),
        autoComplete({ enabled }),
        LaTeXLanguage.data.of({ autocomplete: slashInsert }),
      ]),
    })
    view.dispatch(setEditable(true))
  }
  async function open() {
    startCompletion(view)
    await waitFor(() => expect(completionStatus(view.state)).to.equal('active'))
  }

  for (const label of [
    'Display math',
    'Table',
    'Figure',
    'Citation',
  ] as const) {
    it(`redoes the full typed ${label} insertion through the editor keymap`, async function () {
      const query = label === 'Display math' ? '/Display' : `/${label}`
      let lastEvent: string | undefined
      let confirm: (
        insert: (target: Pick<EditorView, 'state' | 'dispatch'>) => void
      ) => void
      const eventName =
        label === 'Figure' ? 'figure-modal:open' : 'reference:openPicker'
      const listener = (event: Event) => {
        confirm = (event as CustomEvent).detail.insert
      }
      window.addEventListener(eventName, listener)
      removeModalListener = () =>
        window.removeEventListener(eventName, listener)
      view = new EditorView({
        state: cursorState('', 0, [
          history({ newGroupDelay: 250 }),
          keymaps,
          shortcuts,
          autoComplete({ enabled: true }),
          LaTeXLanguage.data.of({ autocomplete: slashInsert }),
          EditorView.updateListener.of(update => {
            for (const tr of update.transactions) {
              if (tr.docChanged)
                lastEvent = tr.annotation(Transaction.userEvent)
            }
          }),
        ]),
      })
      for (const letter of query) {
        const at = view.state.selection.main.head
        view.dispatch({
          changes: { from: at, insert: letter },
          selection: { anchor: at + 1 },
          userEvent: 'input.type',
        })
      }
      await waitFor(() =>
        expect(completionStatus(view.state)).to.equal('active')
      )
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      )
      if (label === 'Figure' || label === 'Citation') {
        expect(view.state.doc.toString()).to.equal(
          label === 'Figure' ? '' : '\\cite{}'
        )
        const clock = sinon.useFakeTimers({
          now: Date.now() + 1000,
          toFake: ['Date'],
        })
        try {
          confirm!(target => {
            if (label === 'Figure') {
              snippet(
                '\\begin{figure}\n\\includegraphics{example.png}\n\\end{figure}${}'
              )(target, { label }, 0, 0)
            } else {
              target.dispatch({
                changes: { from: 6, insert: 'sample2026' },
                selection: { anchor: 16 },
              })
            }
          })
        } finally {
          clock.restore()
        }
      }
      const inserted = view.state.doc.toString()
      const selection = view.state.selection
      expect(inserted).to.include(
        {
          'Display math': '\\[',
          Table: '\\begin{table}',
          Figure: '\\includegraphics{example.png}',
          Citation: '\\cite{sample2026}',
        }[label]
      )
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'z',
          code: 'KeyZ',
          keyCode: 90,
          ctrlKey: true,
          bubbles: true,
        })
      )
      expect(lastEvent).to.equal('undo')
      expect(view.state.doc.toString()).to.equal(query)
      // A physical shifted letter emits uppercase Z; lowercase z selects undo.
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', {
          key: 'Z',
          code: 'KeyZ',
          keyCode: 90,
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
        })
      )
      expect(lastEvent).to.equal('redo')
      expect(view.state.doc.toString()).to.equal(inserted)
      expect(view.state.selection.eq(selection)).to.be.true
    })
  }

  it('accepts a typed Section with Enter and moves past it with Tab', async function () {
    view = new EditorView({
      state: cursorState('', 0, [
        history(),
        autoComplete({ enabled: true }),
        LaTeXLanguage.data.of({ autocomplete: slashInsert }),
      ]),
    })
    for (const letter of '/section') {
      const at = view.state.selection.main.head
      view.dispatch({
        changes: { from: at, insert: letter },
        selection: { anchor: at + 1 },
        userEvent: 'input.type',
      })
    }
    await waitFor(() =>
      expect(currentCompletions(view.state)[0]?.label).to.equal(t('section'))
    )
    for (const key of ['Enter', 'Tab']) {
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', { key, bubbles: true })
      )
      expect(view.state.doc.toString()).to.equal('\\section{}')
      expect(view.state.selection.main.head).to.equal(key === 'Enter' ? 9 : 10)
    }
    undo(view)
    expect(view.state.doc.toString()).to.equal('/section')
  })

  it('Escape dismisses the real popup without changing any source byte or selection', async function () {
    createPopup()
    await open()
    const selection = view.state.selection
    view.contentDOM.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    )
    expect(completionStatus(view.state)).to.be.null
    expect(view.state.doc.toString()).to.equal('/Table')
    expect(view.state.selection.eq(selection)).to.be.true
    expect(undoDepth(view.state)).to.equal(0)
  })

  it('offers no popup when autocomplete is disabled', function () {
    createPopup(false)
    expect(startCompletion(view)).to.be.false
    expect(acceptCompletion(view)).to.be.false
    expect(view.state.doc.toString()).to.equal('/Table')
  })

  it('opens automatically when a slash is typed on a blank Code line', async function () {
    createPopup()
    view.dispatch({ changes: { from: 0, to: 6 }, selection: { anchor: 0 } })
    view.dispatch({
      changes: { from: 0, insert: '/' },
      selection: { anchor: 1 },
      userEvent: 'input.type',
    })
    await waitFor(() => expect(completionStatus(view.state)).to.equal('active'))
    expect(
      currentCompletions(view.state).map(option => option.label)
    ).to.have.members(mainLabels())
    closeCompletion(view)
    expect(view.state.doc.toString()).to.equal('/')
  })

  it('removes an open popup when autocomplete is turned off', async function () {
    createPopup()
    await open()
    view.dispatch(setAutoComplete({ enabled: false }))
    expect(completionStatus(view.state)).to.be.null
    expect(acceptCompletion(view)).to.be.false
    expect(view.state.doc.toString()).to.equal('/Table')
  })

  for (const [name, transition] of [
    ['read-only sharing access', () => setEditable(false)],
    ['Visual mode', () => setVisual(true)],
  ] as const) {
    it(`closes an open popup on a transition to ${name}`, async function () {
      createPopup()
      await open()
      const option = currentCompletions(view.state).find(
        option => option.label === 'Table'
      )!
      view.dispatch(transition())
      if (typeof option.apply !== 'function')
        throw new Error('Expected a command')
      option.apply(view, option, 1, 6)
      expect(view.state.doc.toString()).to.equal('/Table')
      await waitFor(() => expect(completionStatus(view.state)).to.be.null)
    })
  }

  it('does not offer or accept a slash completion during IME composition', async function () {
    createPopup()
    await open()
    const option = currentCompletions(view.state)[0]
    sinon.stub(view, 'composing').get(() => true)
    expect(slashInsert(new CompletionContext(view.state, 6, false, view))).to.be
      .null
    if (typeof option.apply !== 'function')
      throw new Error('Expected a command')
    option.apply(view, option, 1, 6)
    expect(view.state.doc.toString()).to.equal('/Table')
    closeCompletion(view)
  })

  it('stays off from compositionstart before the first IME edit', async function () {
    createPopup()
    await open()
    view.contentDOM.dispatchEvent(
      new window.CompositionEvent('compositionstart', { bubbles: true })
    )
    expect(completionStatus(view.state)).to.be.null
    sinon.stub(view, 'composing').get(() => false)
    sinon.stub(view, 'compositionStarted').get(() => true)
    expect(slashInsert(new CompletionContext(view.state, 6, false, view))).to.be
      .null
    expect(view.state.doc.toString()).to.equal('/Table')
  })

  for (const key of ['Enter', 'Tab']) {
    it(`accepts with ${key} and restores the query with one undo`, async function () {
      createPopup()
      await open()
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', { key, bubbles: true })
      )
      expect(view.state.doc.toString()).to.include('\\begin{table}')
      undo(view)
      expect(view.state.doc.toString()).to.equal('/Table')
      expect(view.state.selection.main.head).to.equal(6)
    })
  }
})

describe('slash block snippets', function () {
  let view: EditorView
  afterEach(function () {
    view?.destroy()
  })

  // Each stop is the text before the cursor in the block and the selected text.
  const blocks: [string, string, [string, string][]][] = [
    ['section', '\\section{}', [['\\section{', '']]],
    ['subsection', '\\subsection{}', [['\\subsection{', '']]],
    [
      'bullet_list',
      '\\begin{itemize}\n    \\item \n\\end{itemize}',
      [['\\begin{itemize}\n    \\item ', '']],
    ],
    [
      'numbered_list',
      '\\begin{enumerate}\n    \\item \n\\end{enumerate}',
      [['\\begin{enumerate}\n    \\item ', '']],
    ],
    [
      'numbered_equation',
      '\\begin{equation}\n    \n    \\label{eq:placeholder}\n\\end{equation}',
      [
        ['\\begin{equation}\n    ', ''],
        ['\\begin{equation}\n    \n    \\label{', 'eq:placeholder'],
      ],
    ],
    [
      'code_listing',
      '\\begin{verbatim}\n\n\\end{verbatim}',
      [['\\begin{verbatim}\n', '']],
    ],
  ]
  for (const [key, block, stops] of blocks) {
    it(`inserts ${key} with Tab stops ending after the block`, function () {
      const before = 'Intro.\n\n'
      const original = `${before}/q\n\nNext.`
      view = new EditorView({
        state: cursorState(original, before.length + 2, history()),
      })
      applyOption(view, t(key))
      expect(view.state.doc.toString()).to.equal(`${before}${block}\n\nNext.`)
      for (const [index, [prefix, selected]] of [
        ...stops,
        [block, ''] as [string, string],
      ].entries()) {
        if (index > 0) expect(nextSnippetField(view)).to.be.true
        const { from, to } = view.state.selection.main
        expect(from).to.equal(before.length + prefix.length)
        expect(view.state.sliceDoc(from, to)).to.equal(selected)
      }
      undo(view)
      expect(view.state.doc.toString()).to.equal(original)
    })
  }

  for (const [name, before, after] of [
    ['a text line', 'Some text.  \n', 'Some text.'],
    ['an escaped percent sign', 'Half \\% done\n', 'Half \\% done'],
    ['an item with text', '\\item First point\n', '\\item First point'],
  ]) {
    it(`attaches a footnote to ${name}`, function () {
      const original = `${before}/footnote\nNext.`
      view = new EditorView({
        state: cursorState(original, before.length + 9, history()),
      })
      applyOption(view, t('footnote'))
      expect(view.state.doc.toString()).to.equal(`${after}\\footnote{}\nNext.`)
      expect(view.state.selection.main.head).to.equal(after.length + 10)
      expect(nextSnippetField(view)).to.be.true
      expect(view.state.selection.main.head).to.equal(after.length + 11)
      undo(view)
      expect(view.state.doc.toString()).to.equal(original)
    })
  }

  for (const [name, before] of [
    ['at the start of the document', ''],
    ['after a blank line', 'Para.\n\n'],
    ['after a comment', 'Text % note\n'],
    ['after a line break and comment', 'Text \\\\% note\n'],
    ['after the start of a list', '\\begin{itemize}\n'],
    ['after a heading', '\\section{Introduction}\n'],
    ['after a label', '\\label{sec:intro}\n'],
  ]) {
    it(`keeps a footnote on its own line ${name}`, function () {
      const original = `${before}/footnote`
      view = new EditorView({ state: cursorState(original) })
      applyOption(view, t('footnote'))
      expect(view.state.doc.toString()).to.equal(`${before}\\footnote{}`)
      expect(view.state.selection.main.head).to.equal(before.length + 10)
    })
  }
})

function metadata(labels: string[], packageNames: string[] = []) {
  return metadataState.init(
    () =>
      ({
        labels: new Set(labels),
        packageNames: new Set(packageNames),
      }) as Metadata
  )
}

describe('slash references', function () {
  let view: EditorView
  afterEach(function () {
    view?.destroy()
  })

  const labels = [
    'sec:intro',
    'fig:plot',
    'notes',
    'eq:energy',
    'tab:data',
    'chap:start',
    'fig:arch',
  ]

  it('classifies labels by their conventional prefix', function () {
    expect(
      [
        'fig:a',
        'FIG:b',
        'tab:c',
        'eq:d',
        'sec:e',
        'subsec:f',
        'chap:g',
        'ch:h',
        'figure',
        'thm:i',
        ':j',
      ].map(labelKind)
    ).to.deep.equal([0, 0, 1, 2, 3, 3, 4, 4, 5, 5, 5])
    expect(labelSections('ref').map(section => section.name)).to.deep.equal([
      'Figure',
      'Table',
      t('equation'),
      t('section'),
      t('chapter'),
      'Other',
    ])
    expect(labelSections('ref').map(section => section.rank)).to.deep.equal([
      0, 1, 2, 3, 4, 5,
    ])
    expect(labelSections('eqref')[2].rank).to.be.below(0)
  })

  it('lists the project labels, grouped by kind, after /ref', function () {
    const result = complete(cursorState('/ref', 4, metadata(labels)))!
    expect(result.from).to.equal(4)
    const sections = labelSections('ref')
    expect(
      result.options.map(option => [option.label, option.section, option.type])
    ).to.deep.equal(
      labels.map(label => [label, sections[labelKind(label)], 'label'])
    )
  })

  it('lists the same labels as \\ref{} argument completion', async function () {
    const argument = cursorState('\\ref{}', 5, metadata(labels))
    const core = await refArgumentCompletionSource(
      new CompletionContext(argument, 5, true)
    )
    const result = complete(cursorState('/ref', 4, metadata(labels)))!
    expect(result.options.map(option => option.label)).to.have.members(
      core!.options.map(option => option.label)
    )
  })

  for (const [query, from] of [
    ['/ref', 4],
    ['/Ref', 4],
    ['/refe', 5],
    ['/reference', 10],
    ['/refplot', 4],
    ['/referenceplot', 10],
    ['/Referenceplot', 10],
  ] as const) {
    it(`filters labels by the letters after ${query}`, function () {
      const result = complete(
        cursorState(query, query.length, metadata(labels))
      )
      expect(result?.from).to.equal(from)
      expect(result?.options.map(option => option.label)).to.include('fig:plot')
    })
  }

  it('inserts \\ref{label} on the query line and restores the query with one undo', function () {
    const original = 'See\n/ref\nafter'
    view = new EditorView({
      state: cursorState(original, 8, [
        history({ newGroupDelay: 250 }),
        metadata(labels),
      ]),
    })
    applyOption(view, 'fig:plot')
    expect(view.state.doc.toString()).to.equal('See\n\\ref{fig:plot}\nafter')
    expect(view.state.selection.main.head).to.equal(18)
    expect(undoDepth(view.state)).to.equal(1)
    undo(view)
    expect(view.state.doc.toString()).to.equal(original)
    expect(view.state.selection.main.head).to.equal(8)
  })

  for (const pkg of ['amsmath', 'mathtools']) {
    it(`offers /eqref with ${pkg}, listing equations first`, function () {
      const extensions = [history(), metadata(labels, [pkg])]
      expect(
        complete(cursorState('/', 1, extensions))?.options.map(
          option => option.label
        )
      ).to.deep.equal([...mainLabels(), t('equation_reference')])
      view = new EditorView({ state: cursorState('/eqref', 6, extensions) })
      const result = complete(view.state)!
      expect(result.from).to.equal(6)
      const energy = result.options.find(option => option.label === 'eq:energy')
      expect(energy?.section).to.deep.equal({ name: t('equation'), rank: -1 })
      applyOption(view, 'eq:energy')
      expect(view.state.doc.toString()).to.equal('\\eqref{eq:energy}')
      undo(view)
      expect(view.state.doc.toString()).to.equal('/eqref')
    })
  }

  it('does not offer \\eqref without amsmath', function () {
    const state = cursorState('/eqref', 6, metadata(labels, ['graphicx']))
    expect(complete(state)?.from).to.equal(1)
    expect(
      complete(cursorState('/', 1, metadata(labels)))?.options.map(
        option => option.label
      )
    ).to.deep.equal(mainLabels())
  })

  it('completes the Reference option to /ref to list the labels', function () {
    view = new EditorView({
      state: cursorState('/re', 3, [history(), metadata(labels)]),
    })
    let userEvent: string | undefined
    view.dispatch({
      effects: StateEffect.appendConfig.of(
        EditorView.updateListener.of(update => {
          for (const tr of update.transactions) {
            if (tr.docChanged) userEvent = tr.annotation(Transaction.userEvent)
          }
        })
      ),
    })
    applyOption(view, 'Reference')
    expect(view.state.doc.toString()).to.equal('/ref')
    expect(view.state.selection.main.head).to.equal(4)
    expect(userEvent).to.equal('input.type')
    expect(complete(view.state)?.options).to.have.length(labels.length)
  })

  for (const command of ['ref', 'eqref']) {
    it(`inserts an empty \\${command}{} when the project has no labels`, function () {
      const original = '/re'
      view = new EditorView({
        state: cursorState(original, 3, [
          history(),
          metadata([], command === 'eqref' ? ['amsmath'] : []),
        ]),
      })
      applyOption(
        view,
        command === 'ref' ? 'Reference' : t('equation_reference')
      )
      expect(view.state.doc.toString()).to.equal(`\\${command}{}`)
      expect(view.state.selection.main.head).to.equal(command.length + 2)
      undo(view)
      expect(view.state.doc.toString()).to.equal(original)
    })
  }

  it('rejects a label option after the query changes', function () {
    view = new EditorView({ state: cursorState('/ref', 4, metadata(labels)) })
    const result = complete(view.state)!
    const option = result.options.find(option => option.label === 'fig:plot')!
    view.dispatch({ changes: { from: 3, to: 4 } })
    if (typeof option.apply !== 'function')
      throw new Error('Expected a command')
    option.apply(view, option, result.from, 4)
    expect(view.state.doc.toString()).to.equal('/re')
  })

  it('picks a label from the real popup after choosing Reference', async function () {
    view = new EditorView({
      state: cursorState('', 0, [
        history({ newGroupDelay: 250 }),
        metadata(labels),
        autoComplete({ enabled: true }),
        LaTeXLanguage.data.of({ autocomplete: slashInsert }),
      ]),
    })
    for (const letter of '/Re') {
      const at = view.state.selection.main.head
      view.dispatch({
        changes: { from: at, insert: letter },
        selection: { anchor: at + 1 },
        userEvent: 'input.type',
      })
    }
    await waitFor(() =>
      expect(currentCompletions(view.state)[0]?.label).to.equal('Reference')
    )
    const enter = () =>
      view.contentDOM.dispatchEvent(
        new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      )
    enter()
    expect(view.state.doc.toString()).to.equal('/ref')
    await waitFor(() =>
      expect(
        currentCompletions(view.state).map(option => option.label)
      ).to.deep.equal([
        'fig:arch',
        'fig:plot',
        'tab:data',
        'eq:energy',
        'sec:intro',
        'chap:start',
        'notes',
      ])
    )
    enter()
    expect(view.state.doc.toString()).to.equal('\\ref{fig:arch}')
    undo(view)
    expect(view.state.doc.toString()).to.equal('/ref')
  })
})
