import { act, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import {
  FileTreeOpenProvider,
  useFileTreeOpenContext,
} from '../../../../../frontend/js/features/ide-react/context/file-tree-open-context'
import { ProjectContext } from '../../../../../frontend/js/shared/context/project-context'
import { IdeReactContext } from '../../../../../frontend/js/features/ide-react/context/ide-react-context'
import { EditorManagerContext } from '../../../../../frontend/js/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '../../../../../frontend/js/features/ide-react/context/editor-open-doc-context'
import { EditorPropertiesContext } from '../../../../../frontend/js/features/ide-react/context/editor-properties-context'
import { LayoutContext } from '../../../../../frontend/js/shared/context/layout-context'
import { GlobalToasts } from '../../../../../frontend/js/features/ide-react/components/global-toasts'
import EventEmitter from '../../../../../frontend/js/utils/EventEmitter'
import {
  clearLocalDelete,
  consumeLocalDelete,
  markLocalDelete,
  syncDelete,
} from '../../../../../frontend/js/features/file-tree/util/sync-mutation'
import { showDeletedDocToast } from '../../../../../frontend/js/features/ide-react/components/deleted-doc-toast'
import type { FileTreeFindResult } from '../../../../../frontend/js/features/ide-react/types/file-tree'

function setup(currentDocumentId: string | null, rootDocId = 'doc-main') {
  const openDocWithId = sinon.stub()
  const updateProject = sinon.stub()
  let deleteHandler:
    | ((entity: FileTreeFindResult, isFileRestore?: boolean) => void)
    | undefined

  function Trigger() {
    const { handleFileTreeDelete } = useFileTreeOpenContext()
    deleteHandler = handleFileTreeDelete as any
    return null
  }

  render(
    <ProjectContext.Provider
      value={
        {
          project: { _id: 'p1', rootDocId, owner: { _id: 'u1' } },
          projectId: 'p1',
          updateProject,
        } as any
      }
    >
      <IdeReactContext.Provider
        value={
          {
            eventEmitter: new EventEmitter(),
            projectJoined: true,
          } as any
        }
      >
        <EditorManagerContext.Provider
          value={{ openDocWithId, openInitialDoc: sinon.stub() } as any}
        >
          <EditorOpenDocContext.Provider value={{ currentDocumentId } as any}>
            <EditorPropertiesContext.Provider
              value={{ showVisualForFile: () => false } as any}
            >
              <LayoutContext.Provider
                value={{ setOpenFile: sinon.stub() } as any}
              >
                <FileTreeOpenProvider>
                  <Trigger />
                  <GlobalToasts />
                </FileTreeOpenProvider>
              </LayoutContext.Provider>
            </EditorPropertiesContext.Provider>
          </EditorOpenDocContext.Provider>
        </EditorManagerContext.Provider>
      </IdeReactContext.Provider>
    </ProjectContext.Provider>
  )

  return {
    openDocWithId,
    updateProject,
    triggerDelete: (entity: FileTreeFindResult, isFileRestore?: boolean) =>
      act(() => {
        deleteHandler?.(entity, isFileRestore)
      }),
  }
}

const deletedDocEntity: FileTreeFindResult = {
  type: 'doc',
  entity: { _id: 'doc-notes', name: 'notes.tex' },
  parent: [],
  parentFolderId: 'root',
  path: ['doc-notes'],
  index: 0,
}

const deletedFolderWithOpenDoc: FileTreeFindResult = {
  type: 'folder',
  entity: {
    _id: 'folder-chapters',
    name: 'chapters',
    docs: [
      { _id: 'doc-intro', name: 'intro.tex' },
      { _id: 'doc-other', name: 'other.tex' },
    ],
    fileRefs: [{ _id: 'file-fig', name: 'fig.png', hash: 'h1' } as any],
    folders: [
      {
        _id: 'folder-sub',
        name: 'sub',
        docs: [{ _id: 'doc-deep', name: 'deep.tex' }],
        fileRefs: [],
        folders: [],
      },
    ],
  },
  parent: [],
  parentFolderId: 'root',
  path: ['folder-chapters'],
  index: 0,
}

const deletedFileRefEntity: FileTreeFindResult = {
  type: 'fileRef',
  entity: { _id: 'file-1', name: 'figure.png', hash: 'h1' } as any,
  parent: [],
  parentFolderId: 'root',
  path: ['file-1'],
  index: 0,
}

describe('FileTreeOpenProvider remote delete notice', function () {
  afterEach(function () {
    clearLocalDelete('doc-notes')
    clearLocalDelete('folder-chapters')
    clearLocalDelete('doc-other')
  })

  it('shows a notice naming the deleted file when the open document is deleted', function () {
    const { openDocWithId, triggerDelete } = setup('doc-notes')

    triggerDelete(deletedDocEntity)

    expect(openDocWithId).to.have.been.calledOnceWith('doc-main')
    screen.getByText('notes.tex was deleted.')
  })

  it('does not show a notice when the current tab deleted the file', function () {
    markLocalDelete('doc-notes')
    const { openDocWithId, triggerDelete } = setup('doc-notes')

    triggerDelete(deletedDocEntity)

    expect(openDocWithId).to.have.been.calledOnceWith('doc-main')
    expect(screen.queryByText(/notes\.tex was deleted/)).to.not.exist
  })

  it('does not show a notice during a file restore', function () {
    const { openDocWithId, triggerDelete } = setup('doc-notes')

    triggerDelete(deletedDocEntity, true)

    expect(openDocWithId).to.not.have.been.called
    expect(screen.queryByText(/notes\.tex was deleted/)).to.not.exist
  })

  it('does not show a notice when a different file is deleted', function () {
    const { openDocWithId, triggerDelete } = setup('doc-main')

    triggerDelete(deletedDocEntity)

    expect(openDocWithId).to.not.have.been.called
    expect(screen.queryByText(/notes\.tex was deleted/)).to.not.exist
  })

  it('shows one notice naming the open file when someone else deletes its folder', function () {
    const { openDocWithId, triggerDelete } = setup('doc-intro')

    triggerDelete(deletedFolderWithOpenDoc)

    expect(openDocWithId).to.have.been.calledOnceWith('doc-main')
    expect(screen.getAllByText(/was deleted\./)).to.have.length(1)
    screen.getByText('intro.tex was deleted.')
  })

  it('shows one notice naming the open file when a parent folder containing a nested subfolder is deleted', function () {
    const { openDocWithId, triggerDelete } = setup('doc-deep')

    triggerDelete(deletedFolderWithOpenDoc)

    expect(openDocWithId).to.have.been.calledOnceWith('doc-main')
    expect(screen.getAllByText(/was deleted\./)).to.have.length(1)
    screen.getByText('deep.tex was deleted.')
  })

  it('does not show a notice when the current tab deleted the folder holding the open file', function () {
    markLocalDelete('folder-chapters')
    const { openDocWithId, triggerDelete } = setup('doc-intro')

    triggerDelete(deletedFolderWithOpenDoc)

    expect(openDocWithId).to.have.been.calledOnceWith('doc-main')
    expect(screen.queryByText(/was deleted\./)).to.not.exist
  })

  it('does not show a notice or jump when a deleted folder does not hold the open file', function () {
    const { openDocWithId, triggerDelete } = setup('doc-main')

    triggerDelete(deletedFolderWithOpenDoc)

    expect(openDocWithId).to.not.have.been.called
    expect(screen.queryByText(/was deleted\./)).to.not.exist
  })

  it('does not show a notice or jump during a file restore of a folder holding the open file', function () {
    const { openDocWithId, triggerDelete } = setup('doc-intro')

    triggerDelete(deletedFolderWithOpenDoc, true)

    expect(openDocWithId).to.not.have.been.called
    expect(screen.queryByText(/was deleted\./)).to.not.exist
  })

  it('shows a notice without reopening when the open root document is deleted', function () {
    const { openDocWithId, updateProject, triggerDelete } = setup('doc-main')

    triggerDelete({
      type: 'doc',
      entity: { _id: 'doc-main', name: 'main.tex' },
      parent: [],
      parentFolderId: 'root',
      path: ['doc-main'],
      index: 0,
    })

    expect(openDocWithId).to.not.have.been.called
    expect(updateProject).to.have.been.calledOnceWith({ rootDocId: undefined })
    screen.getByText('main.tex was deleted.')
  })

  it('forgets the main file and does not open it when its folder is deleted', function () {
    const { openDocWithId, updateProject, triggerDelete } = setup(
      'doc-intro',
      'doc-deep'
    )

    triggerDelete(deletedFolderWithOpenDoc)

    expect(updateProject).to.have.been.calledOnceWith({ rootDocId: undefined })
    expect(openDocWithId).to.not.have.been.called
    screen.getByText('intro.tex was deleted.')
  })

  it('keeps the main file when something else is deleted or its folder is restored', function () {
    const first = setup('doc-main')
    first.triggerDelete(deletedDocEntity)
    first.triggerDelete(deletedFolderWithOpenDoc)
    expect(first.updateProject).to.not.have.been.called

    const second = setup('doc-intro', 'doc-deep')
    second.triggerDelete(deletedFolderWithOpenDoc, true)
    expect(second.updateProject).to.not.have.been.called
  })

  it('does not show a notice when no document is open or when a binary file is deleted', function () {
    const { openDocWithId, triggerDelete } = setup(null)

    triggerDelete(deletedDocEntity)
    triggerDelete(deletedFolderWithOpenDoc)
    triggerDelete(deletedFileRefEntity)

    expect(openDocWithId).to.not.have.been.called
    expect(screen.queryByText(/was deleted\./)).to.not.exist
  })

  it('ignores an empty file name in showDeletedDocToast', function () {
    setup('doc-notes')

    act(() => {
      showDeletedDocToast('')
    })

    expect(screen.queryByText(/was deleted\./)).to.not.exist
  })
})

describe('syncDelete local delete markers', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    clearLocalDelete('doc-1')
  })

  it('keeps the marker on 404', async function () {
    fetchMock.delete('https://www.test-overleaf.com/project/p1/doc/doc-1', 404)

    try {
      await syncDelete('p1', 'doc', 'doc-1')
      expect.fail('expected syncDelete to reject on 404')
    } catch {
      // expected
    }

    expect(consumeLocalDelete('doc-1')).to.equal(true)
    expect(consumeLocalDelete('doc-1')).to.equal(false)
  })

  it('marks the entity before the delete response returns', async function () {
    let resolveDelete!: () => void
    fetchMock.delete(
      'https://www.test-overleaf.com/project/p1/doc/doc-1',
      () =>
        new Promise<number>(resolve => {
          resolveDelete = () => resolve(204)
        })
    )

    const request = syncDelete('p1', 'doc', 'doc-1')
    expect(consumeLocalDelete('doc-1')).to.equal(true)
    resolveDelete()
    await request
  })

  it('clears the marker when deletion fails with a non-404 status', async function () {
    fetchMock.delete('https://www.test-overleaf.com/project/p1/doc/doc-1', 500)

    try {
      await syncDelete('p1', 'doc', 'doc-1')
      expect.fail('expected syncDelete to reject on 500')
    } catch {
      // expected
    }

    expect(consumeLocalDelete('doc-1')).to.equal(false)
  })

  it('keeps the marker when deletion succeeds', async function () {
    fetchMock.delete('https://www.test-overleaf.com/project/p1/doc/doc-1', 204)

    await syncDelete('p1', 'doc', 'doc-1')

    expect(consumeLocalDelete('doc-1')).to.equal(true)
  })
})
