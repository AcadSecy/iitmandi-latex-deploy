import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook } from '@testing-library/react'
import { useRestoreProject } from '@/features/history/context/hooks/use-restore-project'
import * as historyApi from '@/features/history/services/api'
import * as layoutContext from '@/shared/context/layout-context'
import * as historyContext from '@/features/history/context/history-context'
import * as editorManagerContext from '@/features/ide-react/context/editor-manager-context'
import * as fileTreeDataContext from '@/shared/context/file-tree-data-context'
import * as errorBoundary from 'react-error-boundary'

describe('useRestoreProject', function () {
  let clock: sinon.SinonFakeTimers
  let restoreView: sinon.SinonStub
  let openDocWithId: sinon.SinonStub
  let openFileWithId: sinon.SinonStub
  let showBoundary: sinon.SinonStub
  let fileTreeData: any
  let restoreStub: sinon.SinonStub
  let restored: sinon.SinonStub

  beforeEach(function () {
    clock = sinon.useFakeTimers()
    restoreView = sinon.stub()
    openDocWithId = sinon.stub().resolves()
    openFileWithId = sinon.stub()
    showBoundary = sinon.stub()
    fileTreeData = {
      _id: 'root',
      name: 'rootFolder',
      docs: [{ _id: 'old-doc', name: 'main.tex' }],
      fileRefs: [],
      folders: [],
    }

    sinon.stub(layoutContext, 'useLayoutContext').returns({
      restoreView,
    } as any)
    sinon.stub(historyContext, 'useHistoryContext').returns({
      selection: { selectedFile: { pathname: 'main.tex' } },
    } as any)
    sinon.stub(editorManagerContext, 'useEditorManagerContext').returns({
      openDocWithId,
      openFileWithId,
    } as any)
    sinon
      .stub(fileTreeDataContext, 'useFileTreeData')
      .callsFake(() => ({ fileTreeData }) as any)
    sinon.stub(errorBoundary, 'useErrorBoundary').returns({
      showBoundary,
    } as any)
    restoreStub = sinon.stub(historyApi, 'restoreProjectToVersion')
    restored = sinon.stub()
    window.addEventListener('history:restored', restored)
  })

  afterEach(function () {
    window.removeEventListener('history:restored', restored)
    sinon.restore()
    clock.restore()
  })

  it('waits for the restored entity to arrive in fileTreeData before opening it and restoring the view', async function () {
    restoreStub.resolves([{ id: 'new-doc', type: 'doc', path: 'main.tex' }])

    const { result, rerender } = renderHook(() => useRestoreProject())

    await act(async () => {
      result.current.restoreProject('project-1', 3)
      await Promise.resolve()
    })

    // The socket event with the newly created doc has not updated fileTreeData yet.
    expect(openDocWithId).to.not.have.been.called
    expect(restoreView).to.not.have.been.called
    expect(restored).to.not.have.been.called

    // Now the socket event updates fileTreeData.
    fileTreeData = {
      _id: 'root',
      name: 'rootFolder',
      docs: [{ _id: 'new-doc', name: 'main.tex' }],
      fileRefs: [],
      folders: [],
    }
    rerender()
    await act(async () => {})

    expect(openDocWithId).to.have.been.calledOnceWithExactly('new-doc')
    expect(restoreView).to.have.been.calledOnce
    expect(restored).to.have.been.calledOnce
    expect(showBoundary).to.not.have.been.called
  })

  it('says that the project was restored only once the file is open', async function () {
    let opened: () => void
    openDocWithId.returns(
      new Promise<void>(resolve => {
        opened = resolve
      })
    )
    fileTreeData.docs = [{ _id: 'new-doc', name: 'main.tex' }]
    restoreStub.resolves([{ id: 'new-doc', type: 'doc', path: 'main.tex' }])
    const { result } = renderHook(() => useRestoreProject())

    await act(async () => {
      result.current.restoreProject('project-1', 3)
      await Promise.resolve()
    })
    expect(openDocWithId).to.have.been.calledOnce
    expect(restored).to.not.have.been.called

    await act(async () => opened())
    expect(restored).to.have.been.calledOnce
  })

  it('restores the view after the timeout if the entity never appears in fileTreeData', async function () {
    restoreStub.resolves([{ id: 'missing-doc', type: 'doc', path: 'main.tex' }])

    const { result } = renderHook(() => useRestoreProject())

    await act(async () => {
      result.current.restoreProject('project-1', 3)
      await Promise.resolve()
    })

    expect(restoreView).to.not.have.been.called
    expect(restored).to.not.have.been.called

    await act(async () => {
      clock.tick(3000)
    })

    expect(restoreView).to.have.been.calledOnce
    expect(restored).to.have.been.calledOnce
    expect(openDocWithId).to.not.have.been.called
    expect(showBoundary).to.not.have.been.called
  })

  it('restores the view immediately when restoring an empty project', async function () {
    restoreStub.resolves([])

    const { result } = renderHook(() => useRestoreProject())

    await act(async () => {
      result.current.restoreProject('project-1', 0)
      await Promise.resolve()
    })

    expect(restoreView).to.have.been.calledOnce
    expect(restored).to.have.been.calledOnce
    expect(openDocWithId).to.not.have.been.called
  })
})
