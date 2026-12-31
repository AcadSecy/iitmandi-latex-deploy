import { type Context, type ReactNode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import {
  type CompileContext,
  LocalCompileProvider,
  useLocalCompileContext,
} from '@/shared/context/local-compile-context'
import { ProjectContext } from '@/shared/context/project-context'
import { EditorContext } from '@/shared/context/editor-context'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { UserContext } from '@/shared/context/user-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { DetachContext } from '@/shared/context/detach-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import {
  defaultSettings,
  UserSettingsContext,
} from '@/shared/context/user-settings-context'
import { SplitTestContext } from '@/shared/context/split-test-context'
import { ProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import { UnsavedDocsContext } from '@/features/ide-react/context/unsaved-docs-context'
import { IdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { ModalsContextProvider } from '@/features/ide-react/context/modals-context'

const BUILD = '1950abcd-0123456789abcdef'
const COMPILE = /\/project\/project-1\/compile\?/
const OUTPUT_FILE = /\/project\/project-1\/build\//
const CLEAR_CACHE = /\/project\/project-1\/output/
const LOG = 'This is pdfTeX\n'

const SUCCESS = {
  status: 'success',
  buildId: BUILD,
  outputFiles: [
    {
      path: 'output.pdf',
      url: `/project/project-1/build/${BUILD}/output/output.pdf`,
      type: 'pdf',
      build: BUILD,
    },
    {
      path: 'output.log',
      url: `/project/project-1/build/${BUILD}/output/output.log`,
      type: 'log',
      build: BUILD,
    },
  ],
}

// What the provider reads from the contexts around it
const contexts: [Context<any>, object][] = [
  [UserContext, { id: 'user-1', features: {} }],
  [
    UserSettingsContext,
    { userSettings: { ...defaultSettings, compileOnOpen: false } },
  ],
  [SplitTestContext, { splitTestVariants: {}, splitTestInfo: {} }],
  [
    ProjectContext,
    {
      projectId: 'project-1',
      joinedOnce: true,
      project: { rootDocId: 'doc-1', compiler: 'pdflatex' },
    },
  ],
  [ProjectSettingsContext, { darkModePdf: false, setDarkModePdf: () => {} }],
  [EditorContext, { hasPremiumCompile: false, isProjectOwner: true }],
  [
    EditorManagerContext,
    {
      openDocWithId: () => {},
      openDocs: { awaitBufferedOps: async () => {}, getSnapshot: () => '' },
    },
  ],
  [
    EditorOpenDocContext,
    { currentDocument: { doc_id: 'doc-1', getSnapshot: () => '' } },
  ],
  [
    FileTreeDataContext,
    {
      fileTreeData: {
        _id: 'root',
        name: 'rootFolder',
        docs: [{ _id: 'doc-1', name: 'main.tex' }],
        fileRefs: [],
        folders: [],
      },
    },
  ],
  [
    FileTreePathContext,
    { findEntityByPath: () => null, pathInFolder: () => 'main.tex' },
  ],
  [DetachContext, { role: null }],
  [LayoutContext, { pdfPreviewOpen: true }],
  [UnsavedDocsContext, { unsavedDocs: new Map() }],
  [IdeReactContext, { outOfSync: false }],
  [
    ConnectionContext,
    { isConnected: true, connectionState: { reconnectAt: null } },
  ],
]

let compile: CompileContext

function Consumer() {
  compile = useLocalCompileContext()
  return null
}

describe('LocalCompileProvider', function () {
  beforeEach(async function () {
    // other tests may have emptied it
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
    })
    // Node's AbortSignal.any() refuses the signals of jsdom
    sinon.stub(AbortSignal, 'any').callsFake(signals => signals[0])
    fetchMock.postOnce(COMPILE, SUCCESS)
    fetchMock.get(OUTPUT_FILE, () => new Response(LOG))

    render(
      contexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        <ModalsContextProvider>
          <LocalCompileProvider>
            <Consumer />
          </LocalCompileProvider>
        </ModalsContextProvider>
      ) as any
    )
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.rawLog).to.equal(LOG))
  })

  afterEach(function () {
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  it('says why it chose LuaLaTeX for Arabic or Urdu', async function () {
    fetchMock.postOnce(COMPILE, {
      ...SUCCESS,
      engineSwitch: {
        from: 'pdflatex',
        to: 'lualatex',
        reason: 'right-to-left',
      },
    })
    await act(async () => {
      await compile.startCompile()
    })
    await screen.findByText(
      /text that runs from right to left, such as Arabic or Urdu, so it was compiled with LuaLaTeX/
    )
  })

  it('compiles again after an older version was restored', async function () {
    fetchMock.postOnce(COMPILE, SUCCESS)
    await act(async () => {
      window.dispatchEvent(new CustomEvent('history:restored'))
    })
    await waitFor(() =>
      expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(2)
    )
  })

  it('waits for a compile that is running when a version was restored', async function () {
    let answer: (response: object) => void
    fetchMock.postOnce(
      COMPILE,
      new Promise<object>(resolve => {
        answer = resolve
      })
    )
    fetchMock.post(COMPILE, SUCCESS, { repeat: 1 })
    let running: Promise<void>
    act(() => {
      running = compile.startCompile()
    })
    await act(async () => {
      window.dispatchEvent(new CustomEvent('history:restored'))
    })
    expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(2)

    await act(async () => {
      answer!(SUCCESS)
      await running
    })
    await waitFor(() =>
      expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(3)
    )
  })

  describe('when clearing the cached files fails', function () {
    beforeEach(function () {
      fetchMock.delete(CLEAR_CACHE, 500)
    })

    it('keeps the PDF and the list of files, and says so', async function () {
      await act(async () => {
        await compile.clearCache()
      })
      expect(compile.error).to.equal('clear-cache')
      expect(compile.pdfFile).to.exist
      expect(compile.fileList?.other).to.have.length(1)
    })

    it('does not recompile with the old files', async function () {
      await act(async () => {
        compile.recompileFromScratch()
      })
      await waitFor(() => expect(compile.error).to.equal('clear-cache'))
      expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(1)
    })
  })

  for (const status of ['too-recently-compiled', 'terminated']) {
    it(`keeps the logs and the list of files when the next compile is ${status} before it begins`, async function () {
      fetchMock.post(COMPILE, { status, outputFiles: [] })
      await act(async () => {
        await compile.startCompile()
      })
      await waitFor(() => expect(compile.error).to.equal(status))
      expect(compile.rawLog).to.equal(LOG)
      expect(compile.logEntries).to.exist
      expect(compile.fileList?.other).to.have.length(1)
    })
  }

  it('still reads the logs when the next compile is refused in the meantime', async function () {
    let answer: (response: Response) => void
    fetchMock.removeRoutes()
    fetchMock.get(
      OUTPUT_FILE,
      new Promise<Response>(resolve => {
        answer = resolve
      })
    )
    fetchMock.postOnce(COMPILE, SUCCESS)
    await act(async () => {
      await compile.startCompile()
    })
    expect(compile.rawLog).to.equal(undefined)

    fetchMock.post(COMPILE, {
      status: 'too-recently-compiled',
      outputFiles: [],
    })
    await act(async () => {
      await compile.startCompile()
    })
    answer!(new Response(LOG))
    await waitFor(() => expect(compile.rawLog).to.equal(LOG))
  })

  it('clears the logs of the last compile when the next one fails without files', async function () {
    fetchMock.post(COMPILE, { status: 'failure', outputFiles: [] })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.error).to.equal('failure'))
    expect(compile.fileList?.other).to.have.length(0)
    expect(compile.rawLog).not.to.equal(LOG)
  })

  it('recompiles from scratch once the cached files are cleared', async function () {
    fetchMock.delete(CLEAR_CACHE, 200)
    fetchMock.post(COMPILE, SUCCESS)
    await act(async () => {
      compile.recompileFromScratch()
    })
    await waitFor(() =>
      expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(2)
    )
  })

  it('passes numeric gotoLine when syncToEntry receives string line numbers', function () {
    const openDocWithId = sinon.spy()
    const docResult = {
      type: 'doc',
      entity: { _id: 'doc-bib', name: 'refs.bib' },
    }
    const testContexts: [Context<any>, object][] = contexts.map(
      ([ctx, value]) => {
        if (ctx === EditorManagerContext) {
          return [ctx, { ...value, openDocWithId }]
        }
        if (ctx === FileTreePathContext) {
          return [
            ctx,
            {
              ...value,
              findEntityByPath: (path: string) =>
                path === 'refs.bib' ? docResult : null,
            },
          ]
        }
        return [ctx, value]
      }
    )

    let localCompile!: CompileContext
    function TestConsumer() {
      localCompile = useLocalCompileContext()
      return null
    }

    render(
      testContexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        <ModalsContextProvider>
          <LocalCompileProvider>
            <TestConsumer />
          </LocalCompileProvider>
        </ModalsContextProvider>
      ) as any
    )

    localCompile.syncToEntry({ file: 'refs.bib', line: '5' })
    localCompile.syncToEntry({ file: 'refs.bib', line: '' })
    localCompile.syncToEntry({ file: 'refs.bib', line: 9 })

    expect(openDocWithId.args).to.deep.equal([
      [
        'doc-bib',
        { gotoLine: 5, gotoColumn: undefined, keepCurrentView: false },
      ],
      [
        'doc-bib',
        { gotoLine: undefined, gotoColumn: undefined, keepCurrentView: false },
      ],
      [
        'doc-bib',
        { gotoLine: 9, gotoColumn: undefined, keepCurrentView: false },
      ],
    ])
  })

  it('clears validation issues after a later compile succeeds', async function () {
    fetchMock.postOnce(COMPILE, {
      status: 'validation-problems',
      validationProblems: { mainFile: 'no main file specified' },
      outputFiles: [],
    })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() =>
      expect(compile.validationIssues).to.deep.equal({
        mainFile: 'no main file specified',
      })
    )

    fetchMock.postOnce(COMPILE, SUCCESS)
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.error).to.equal(undefined))
    expect(compile.validationIssues).to.equal(undefined)
  })

  it('clears validation issues when a later compile fails with HTTP 429', async function () {
    fetchMock.postOnce(COMPILE, {
      status: 'validation-problems',
      validationProblems: { mainFile: 'no main file specified' },
      outputFiles: [],
    })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.validationIssues).to.exist)

    fetchMock.postOnce(COMPILE, 429)
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.error).to.equal('rate-limited'))
    expect(compile.validationIssues).to.equal(undefined)
  })

  it('keeps validation issues when the next compile is too-recently-compiled', async function () {
    fetchMock.postOnce(COMPILE, {
      status: 'validation-problems',
      validationProblems: { mainFile: 'no main file specified' },
      outputFiles: [],
    })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.validationIssues).to.exist)

    fetchMock.postOnce(COMPILE, {
      status: 'too-recently-compiled',
      outputFiles: [],
    })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.error).to.equal('too-recently-compiled'))
    expect(compile.validationIssues).to.deep.equal({
      mainFile: 'no main file specified',
    })
  })

  it('opens logs when a partial PDF fails to render', async function () {
    fetchMock.postOnce(COMPILE, {
      ...SUCCESS,
      status: 'timedout',
    })
    await act(async () => {
      await compile.startCompile()
    })
    await waitFor(() => expect(compile.pdfFile?.partial).to.equal('timedout'))
    expect(compile.showLogs).to.equal(false)

    act(() => {
      compile.setError('rendering-error')
    })
    await waitFor(() => expect(compile.showLogs).to.equal(true))
  })
})

describe('LocalCompileProvider restore after failed auto-compile', function () {
  afterEach(function () {
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
    localStorage.clear()
  })

  it('compiles again after restore when compileOnOpen is off and the first auto-compile failed without a PDF', async function () {
    this.timeout(10000)
    sinon.stub(AbortSignal, 'any').callsFake(signals => signals[0])
    fetchMock.post(COMPILE, {
      status: 'stopped-on-first-error',
      buildId: BUILD,
      outputFiles: [],
    })
    fetchMock.get(OUTPUT_FILE, () => new Response(LOG))

    let localCompile!: CompileContext
    function LocalConsumer() {
      localCompile = useLocalCompileContext()
      return null
    }

    render(
      contexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        <ModalsContextProvider>
          <LocalCompileProvider>
            <LocalConsumer />
          </LocalCompileProvider>
        </ModalsContextProvider>
      ) as any
    )

    act(() => {
      localCompile.setAutoCompile(true)
      localCompile.setChangedAt(Date.now())
    })
    await waitFor(
      () => expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(1),
      { timeout: 6000 }
    )
    await waitFor(() => expect(localCompile.compiling).to.equal(false))
    expect(localCompile.pdfFile).to.equal(undefined)
    expect(localCompile.stoppedOnFirstError).to.equal(true)

    await act(async () => {
      window.dispatchEvent(new CustomEvent('history:restored'))
    })
    await waitFor(() =>
      expect(fetchMock.callHistory.calls(COMPILE)).to.have.length(2)
    )
  })
})
