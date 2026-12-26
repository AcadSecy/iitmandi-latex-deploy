import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook } from '@testing-library/react'
import { useRestoreSelectedFile } from '@/features/history/context/hooks/use-restore-selected-file'
import * as historyApi from '@/features/history/services/api'
import * as layoutContext from '@/shared/context/layout-context'
import * as historyContext from '@/features/history/context/history-context'
import * as editorManagerContext from '@/features/ide-react/context/editor-manager-context'
import * as fileTreeDataContext from '@/shared/context/file-tree-data-context'
import * as errorBoundary from 'react-error-boundary'

describe('useRestoreSelectedFile', function () {
  let restoreFileToVersionStub: sinon.SinonStub

  beforeEach(function () {
    sinon.stub(layoutContext, 'useLayoutContext').returns({
      restoreView: sinon.stub(),
    } as any)
    sinon.stub(historyContext, 'useHistoryContext').returns({
      projectId: 'project-1',
    } as any)
    sinon.stub(editorManagerContext, 'useEditorManagerContext').returns({
      openDocWithId: sinon.stub(),
      openFileWithId: sinon.stub(),
    } as any)
    sinon.stub(fileTreeDataContext, 'useFileTreeData').returns({
      fileTreeData: {
        _id: 'root',
        name: 'rootFolder',
        docs: [],
        fileRefs: [],
        folders: [],
      },
    } as any)
    sinon.stub(errorBoundary, 'useErrorBoundary').returns({
      showBoundary: sinon.stub(),
    } as any)
    restoreFileToVersionStub = sinon
      .stub(historyApi, 'restoreFileToVersion')
      .resolves({ id: 'new-doc', type: 'doc' })
  })

  afterEach(function () {
    sinon.restore()
  })

  it('uses newPathname when restoring a file that was renamed and removed', async function () {
    const file = {
      pathname: 'old.tex',
      newPathname: 'new.tex',
      operation: 'removed' as const,
      deletedAtV: 5,
      editable: true,
    }
    const { result } = renderHook(() => useRestoreSelectedFile())

    await act(async () => {
      result.current.restoreSelectedFile({
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 1,
          toV: 6,
          fromVTimestamp: 1,
          toVTimestamp: 2,
        },
        comparing: false,
        previouslySelectedPathname: 'old.tex',
      })
      await Promise.resolve()
    })

    expect(restoreFileToVersionStub).to.have.been.calledOnceWithExactly(
      'project-1',
      'new.tex',
      5
    )
  })

  it('restores a file when the target version is 0', async function () {
    const file = {
      pathname: 'main.tex',
      editable: true,
    }
    const { result } = renderHook(() => useRestoreSelectedFile())

    await act(async () => {
      result.current.restoreSelectedFile({
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 0,
          toV: 0,
          fromVTimestamp: 1,
          toVTimestamp: 1,
        },
        comparing: false,
        previouslySelectedPathname: 'main.tex',
      })
      await Promise.resolve()
    })

    expect(restoreFileToVersionStub).to.have.been.calledOnceWithExactly(
      'project-1',
      'main.tex',
      0
    )
  })

  it('uses Hindi newPathname when restoring a renamed and removed file', async function () {
    const file = {
      pathname: 'अध्याय/पुराना.tex',
      newPathname: 'अध्याय/नया.tex',
      operation: 'removed' as const,
      deletedAtV: 5,
      editable: true,
    }
    const { result } = renderHook(() => useRestoreSelectedFile())

    await act(async () => {
      result.current.restoreSelectedFile({
        selectedFile: file,
        files: [file],
        updateRange: {
          fromV: 1,
          toV: 6,
          fromVTimestamp: 1,
          toVTimestamp: 2,
        },
        comparing: false,
        previouslySelectedPathname: 'अध्याय/पुराना.tex',
      })
      await Promise.resolve()
    })

    expect(restoreFileToVersionStub).to.have.been.calledOnceWithExactly(
      'project-1',
      'अध्याय/नया.tex',
      5
    )
  })
})
