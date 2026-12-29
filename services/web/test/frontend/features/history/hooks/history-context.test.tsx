import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook } from '@testing-library/react'
import {
  HistoryProvider,
  useHistoryContext,
} from '@/features/history/context/history-context'
import * as historyApi from '@/features/history/services/api'
import * as layoutContext from '@/shared/context/layout-context'
import * as userContext from '@/shared/context/user-context'
import * as projectContext from '@/shared/context/project-context'
import * as editorManagerContext from '@/features/ide-react/context/editor-manager-context'
import * as errorBoundary from 'react-error-boundary'

describe('HistoryProvider renamed file selection', function () {
  let openDocs: {
    hasUnsavedChanges: sinon.SinonStub
    awaitBufferedOps: sinon.SinonStub
  }

  beforeEach(function () {
    openDocs = {
      hasUnsavedChanges: sinon.stub().returns(false),
      awaitBufferedOps: sinon.stub().resolves(),
    }
    sinon.stub(editorManagerContext, 'useEditorManagerContext').returns({
      openDocs,
    } as any)
    sinon.stub(layoutContext, 'useLayoutContext').returns({
      view: 'history',
    } as any)
    sinon.stub(userContext, 'useUserContext').returns({
      id: 'user-1',
      isAdmin: false,
    } as any)
    sinon.stub(projectContext, 'useProjectContext').returns({
      projectId: 'project-1',
      project: { owner: { _id: 'user-1' } },
      features: { versioning: true },
    } as any)
    sinon.stub(errorBoundary, 'useErrorBoundary').returns({
      showBoundary: sinon.stub(),
    } as any)
    sinon.stub(historyApi, 'fetchUpdates').resolves({
      updates: [
        {
          fromV: 1,
          toV: 2,
          meta: {
            users: [],
            start_ts: 1000,
            end_ts: 1000,
          },
          labels: [],
          pathnames: [],
          project_ops: [
            {
              rename: { pathname: 'old.tex', newPathname: 'new.tex' },
              atV: 1,
            },
          ],
        },
      ],
      nextBeforeTimestamp: undefined,
    })
    sinon.stub(historyApi, 'fetchLabels').resolves([])
    sinon.stub(historyApi, 'diffFiles').resolves({
      diff: [
        {
          pathname: 'old.tex',
          newPathname: 'new.tex',
          operation: 'renamed',
          editable: true,
        },
      ],
    })
  })

  afterEach(function () {
    sinon.restore()
  })

  it('asks for the changes only after the last ones have reached the server', async function () {
    // Node's own refuses the signals of jsdom
    sinon.stub(AbortSignal, 'any').callsFake(([signal]) => signal)
    const saved = Promise.withResolvers<void>()
    openDocs.hasUnsavedChanges.returns(true)
    openDocs.awaitBufferedOps.returns(saved.promise)
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <HistoryProvider>{children}</HistoryProvider>
    )
    const { result } = renderHook(() => useHistoryContext(), { wrapper })
    const fetchUpdates = historyApi.fetchUpdates as sinon.SinonStub

    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(openDocs.awaitBufferedOps).to.have.been.calledOnce
    expect(fetchUpdates).not.to.have.been.called

    await act(async () => {
      saved.resolve()
      await new Promise(resolve => setTimeout(resolve, 20))
    })
    expect(fetchUpdates).to.have.been.calledOnce
    expect(result.current.updatesInfo.updates).to.have.length(1)
  })

  it('keeps selectedFile.pathname aligned with selection.files for a renamed file', async function () {
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <HistoryProvider>{children}</HistoryProvider>
    )
    const { result } = renderHook(() => useHistoryContext(), { wrapper })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(result.current.selection.files[0].pathname).to.equal('new.tex')
    expect(result.current.selection.selectedFile?.pathname).to.equal('new.tex')
    expect(result.current.selection.previouslySelectedPathname).to.equal(
      'new.tex'
    )
  })

  it('handles an empty diff without crashing', async function () {
    ;(historyApi.diffFiles as sinon.SinonStub).resolves({ diff: [] })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <HistoryProvider>{children}</HistoryProvider>
    )
    const { result } = renderHook(() => useHistoryContext(), { wrapper })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(result.current.selection.files).to.deep.equal([])
    expect(result.current.selection.selectedFile).to.equal(undefined)
    expect(result.current.selection.previouslySelectedPathname).to.equal(null)
  })

  it('keeps renamed and removed files at their deleted pathname and distinct from recreated files', async function () {
    ;(historyApi.fetchUpdates as sinon.SinonStub).resolves({
      updates: [
        {
          fromV: 0,
          toV: 3,
          meta: { users: [], start_ts: 1000, end_ts: 1000 },
          labels: [],
          pathnames: [],
          project_ops: [
            { add: { pathname: 'a.tex' }, atV: 2 },
            { remove: { pathname: 'sub/b.tex' }, atV: 1 },
            {
              rename: { pathname: 'a.tex', newPathname: 'sub/b.tex' },
              atV: 0,
            },
          ],
        },
      ],
      nextBeforeTimestamp: undefined,
    })
    ;(historyApi.diffFiles as sinon.SinonStub).resolves({
      diff: [
        {
          pathname: 'a.tex',
          newPathname: 'sub/b.tex',
          operation: 'removed',
          deletedAtV: 1,
          editable: true,
        },
        {
          pathname: 'a.tex',
          operation: 'added',
          editable: true,
        },
      ],
    })
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <HistoryProvider>{children}</HistoryProvider>
    )
    const { result } = renderHook(() => useHistoryContext(), { wrapper })

    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(
      result.current.selection.files.map(file => file.pathname)
    ).to.deep.equal(['sub/b.tex', 'a.tex'])
    expect(result.current.selection.files[0]).to.include({
      pathname: 'sub/b.tex',
      oldPathname: 'a.tex',
      operation: 'removed',
      deletedAtV: 1,
    })
    expect(result.current.selection.selectedFile?.pathname).to.equal('a.tex')
  })
})
