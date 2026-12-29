import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { act, render, screen, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { DndProvider } from 'react-dnd'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import { EditorProviders, PROJECT_ID } from '../../../helpers/editor-providers'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { findInTree } from '@/features/file-tree/util/find-in-tree'
import { FileTreeMainProvider } from '@/features/file-tree/contexts/file-tree-main'
import {
  FileTreeActionableProvider,
  useFileTreeActionable,
} from '@/features/file-tree/contexts/file-tree-actionable'
import {
  FileTreeSelectableProvider,
  useFileTreeSelectable,
} from '@/features/file-tree/contexts/file-tree-selectable'
import {
  FilenameTooLongError,
  InvalidFilenameError,
} from '@/features/file-tree/errors'
import FileTreeFolder from '@/features/file-tree/components/file-tree-folder'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useProjectContext } from '@/shared/context/project-context'
import type { Folder } from '../../../../../types/folder'

function makeRootFolder(): Folder {
  return {
    _id: 'root-id',
    name: 'rootFolder',
    docs: [
      { _id: 'main-id', name: 'main.tex' },
      { _id: 'intro-id', name: 'intro.tex' },
    ],
    fileRefs: [],
    folders: [
      {
        _id: 'sub-id',
        name: 'chapters',
        docs: [],
        fileRefs: [],
        folders: [],
      },
    ],
  }
}

describe('FileTreeActionableProvider reference warnings', function () {
  let toastEvents: CustomEvent[]
  let originalSettings: typeof window.metaAttributesCache
  const toastListener = (event: Event) => {
    toastEvents.push(event as CustomEvent)
  }

  beforeEach(function () {
    toastEvents = []
    originalSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    })
    window.addEventListener('ide:show-toast', toastListener)
  })

  afterEach(function () {
    window.removeEventListener('ide:show-toast', toastListener)
    window.metaAttributesCache.set('ol-ExposedSettings', originalSettings)
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  function Harness({
    selectedEntityId,
    onReady,
    mainContent,
    snapshotContent,
    failSnapshot,
  }: {
    selectedEntityId: string
    onReady: (api: {
      finishRenaming: (name: string) => Promise<unknown>
      finishMoving: (folderId: string, ids: Set<string>) => Promise<unknown>
    }) => void
    mainContent?: string
    snapshotContent?: Record<string, string>
    failSnapshot?: boolean
  }) {
    const { select } = useFileTreeSelectable()
    const { finishRenaming, finishMoving } = useFileTreeActionable()
    const { openDocs } = useEditorManagerContext()
    const { projectSnapshot } = useProjectContext()

    useEffect(() => {
      select(selectedEntityId)
      if (mainContent !== undefined) {
        sinon.stub(openDocs, 'getSnapshot').callsFake(docId => {
          return docId === 'main-id' ? mainContent : undefined
        })
      }
      if (failSnapshot) {
        sinon.stub(projectSnapshot, 'refresh').rejects(new Error('offline'))
      } else {
        sinon.stub(projectSnapshot, 'refresh').resolves()
        sinon
          .stub(projectSnapshot, 'getDocPaths')
          .returns(Object.keys(snapshotContent ?? {}))
        sinon
          .stub(projectSnapshot, 'getDocContents')
          .callsFake(path => snapshotContent?.[path] ?? null)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
      onReady({ finishRenaming, finishMoving })
    }, [finishMoving, finishRenaming, onReady])

    return null
  }

  function renderHarness(options: {
    selectedEntityId: string
    mainContent?: string
    snapshotContent?: Record<string, string>
    failSnapshot?: boolean
  }) {
    let api: {
      finishRenaming: (name: string) => Promise<unknown>
      finishMoving: (folderId: string, ids: Set<string>) => Promise<unknown>
    } | null = null

    render(
      <EditorProviders rootFolder={[makeRootFolder()]} rootDocId="main-id">
        <FileTreeMainProvider
          refProviders={{}}
          setRefProviderEnabled={() => {}}
          setStartedFreeTrial={() => {}}
        >
          <FileTreeSelectableProvider onSelect={() => {}}>
            <FileTreeActionableProvider>
              <Harness
                selectedEntityId={options.selectedEntityId}
                onReady={ready => {
                  api = ready
                }}
                mainContent={options.mainContent}
                snapshotContent={options.snapshotContent}
                failSnapshot={options.failSnapshot}
              />
            </FileTreeActionableProvider>
          </FileTreeSelectableProvider>
        </FileTreeMainProvider>
      </EditorProviders>
    )

    return () => api!
  }

  it('warns after a successful rename when an open doc references the old path', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/doc/intro-id/rename`, {
      status: 204,
    })
    const getApi = renderHarness({
      selectedEntityId: 'intro-id',
      mainContent: '\\documentclass{article}\n\\input{intro}\n',
      failSnapshot: true,
    })

    await act(async () => {
      await getApi().finishRenaming('background.tex')
    })

    await waitFor(() => {
      expect(toastEvents).to.have.lengthOf(1)
    })
    expect(toastEvents[0].detail).to.deep.equal({
      key: 'file-tree:reference-warning',
      oldPath: 'intro.tex',
      newPath: 'background.tex',
      references: [
        {
          docId: 'main-id',
          path: 'main.tex',
          line: 2,
          oldPath: 'intro.tex',
          newPath: 'background.tex',
        },
      ],
    })
  })

  it('does not warn when rename fails', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/doc/intro-id/rename`, {
      status: 500,
    })
    const getApi = renderHarness({
      selectedEntityId: 'intro-id',
      mainContent: '\\input{intro}\n',
      failSnapshot: true,
    })

    await act(async () => {
      await getApi().finishRenaming('background.tex')
    })

    await new Promise(resolve => setTimeout(resolve, 20))
    expect(toastEvents).to.have.lengthOf(0)
  })

  it('warns after a successful move when a closed snapshot doc references the old path', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/doc/intro-id/move`, {
      status: 204,
    })
    const getApi = renderHarness({
      selectedEntityId: 'intro-id',
      snapshotContent: {
        'main.tex': 'line 1\nline 2\n\\include{intro}\n',
      },
    })

    await act(async () => {
      await getApi().finishMoving('sub-id', new Set(['intro-id']))
    })

    await waitFor(() => {
      expect(toastEvents).to.have.lengthOf(1)
    })
    expect(toastEvents[0].detail).to.deep.equal({
      key: 'file-tree:reference-warning',
      oldPath: 'intro.tex',
      newPath: 'chapters/intro.tex',
      references: [
        {
          docId: 'main-id',
          path: 'main.tex',
          line: 3,
          oldPath: 'intro.tex',
          newPath: 'chapters/intro.tex',
        },
      ],
    })
  })
})

describe('FileTreeActionableProvider names and folders', function () {
  type Api = Pick<
    ReturnType<typeof useFileTreeActionable>,
    'finishCreatingDoc' | 'finishCreatingFolder' | 'finishRenaming' | 'error'
  >
  // jsdom has no drag and drop
  const disconnect = () => {}
  const noDragging = () => ({
    setup: () => {},
    teardown: () => {},
    connectDragSource: () => disconnect,
    connectDragPreview: () => disconnect,
    connectDropTarget: () => disconnect,
    profile: () => ({}),
  })
  const api: { current: Api | null } = { current: null }

  function Harness({ selectedEntityId }: { selectedEntityId: string }) {
    const { select } = useFileTreeSelectable()
    api.current = useFileTreeActionable()

    useEffect(() => {
      select(selectedEntityId)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    return (
      <DndProvider backend={noDragging}>
        <FileTreeFolder
          id="sub-id"
          name="chapters"
          folders={[]}
          docs={[]}
          files={[]}
        />
      </DndProvider>
    )
  }

  const renderHarness = (selectedEntityId: string) =>
    render(
      <EditorProviders rootFolder={[makeRootFolder()]} rootDocId="main-id">
        <FileTreeMainProvider
          refProviders={{}}
          setRefProviderEnabled={() => {}}
          setStartedFreeTrial={() => {}}
        >
          <FileTreeSelectableProvider onSelect={() => {}}>
            <FileTreeActionableProvider>
              <Harness selectedEntityId={selectedEntityId} />
            </FileTreeActionableProvider>
          </FileTreeSelectableProvider>
        </FileTreeMainProvider>
      </EditorProviders>
    )

  const isOpen = () =>
    screen
      .getByRole('treeitem', { name: 'chapters' })
      .getAttribute('aria-expanded') === 'true'

  let originalSettings: typeof window.metaAttributesCache

  beforeEach(function () {
    localStorage.clear()
    originalSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', originalSettings)
    api.current = null
    localStorage.clear()
    fetchMock.removeRoutes().clearHistory()
  })

  it('opens the closed folder in which a folder was made', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/folder`, { _id: 'new-id' })
    renderHarness('sub-id')
    expect(isOpen()).to.be.false

    await act(async () => {
      await api.current!.finishCreatingFolder('figures')
    })

    expect(isOpen()).to.be.true
  })

  it('leaves the folder closed when the new one could not be made', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/folder`, 500)
    renderHarness('sub-id')

    await act(async () => {
      await api.current!.finishCreatingFolder('figures')
    })

    expect(isOpen()).to.be.false
  })

  it('leaves another folder closed', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/folder`, { _id: 'new-id' })
    renderHarness('main-id')

    await act(async () => {
      await api.current!.finishCreatingFolder('figures')
    })

    expect(isOpen()).to.be.false
  })

  it('makes a file whose name was typed with spaces around it', async function () {
    fetchMock.post(
      `/project/${PROJECT_ID}/doc`,
      { _id: 'new-id' },
      { name: 'new-doc' }
    )
    renderHarness('main-id')

    await act(async () => {
      await api.current!.finishCreatingDoc({ name: ' notes.tex ' })
    })

    expect(api.current!.error).to.not.exist
    const [call] = fetchMock.callHistory.calls('new-doc')
    expect(JSON.parse(call.options.body as string).name).to.equal('notes.tex')
  })

  it('does not send a name that is too long', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/doc/intro-id/rename`, 400, {
      name: 'too-long',
    })
    renderHarness('intro-id')

    await act(async () => {
      await api.current!.finishRenaming(`${'a'.repeat(147)}.tex`)
    })

    expect(api.current!.error).to.be.instanceOf(FilenameTooLongError)
    expect(fetchMock.callHistory.calls('too-long')).to.have.length(0)
  })

  it('reports too long instead of invalid characters past 1024 characters', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/doc/intro-id/rename`, 400, {
      name: 'over-max-path',
    })
    fetchMock.post(`/project/${PROJECT_ID}/folder`, 400, {
      name: 'folder-over-max-path',
    })
    renderHarness('intro-id')

    await act(async () => {
      await api.current!.finishRenaming('a'.repeat(1025))
    })
    expect(api.current!.error).to.be.instanceOf(FilenameTooLongError)
    expect(fetchMock.callHistory.calls('over-max-path')).to.have.length(0)

    await act(async () => {
      await api.current!.finishCreatingFolder('a'.repeat(1025))
    })
    expect(api.current!.error).to.be.instanceOf(FilenameTooLongError)
    expect(fetchMock.callHistory.calls('folder-over-max-path')).to.have.length(
      0
    )
  })

  it('reports invalid characters when a long name also has a slash', async function () {
    renderHarness('intro-id')

    await act(async () => {
      await api.current!.finishRenaming(`${'a'.repeat(149)}/b`)
    })

    expect(api.current!.error).to.be.instanceOf(InvalidFilenameError)
  })
})

describe('FileTreeActionableProvider concurrent updates', function () {
  let originalSettings: typeof window.metaAttributesCache

  beforeEach(function () {
    originalSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-ExposedSettings', originalSettings)
    fetchMock.removeRoutes().clearHistory()
  })

  function renderConcurrentHarness(socket: any) {
    let api: Pick<
      ReturnType<typeof useFileTreeActionable>,
      'finishRenaming' | 'finishMoving'
    > | null = null
    let latestTree: Folder | null = null

    function Harness() {
      const { select } = useFileTreeSelectable()
      const { finishRenaming, finishMoving } = useFileTreeActionable()
      const { fileTreeData, dispatchRename, dispatchMove } = useFileTreeData()

      useEffect(() => {
        select('intro-id')
        const onRename = (entityId: string, name: string) =>
          dispatchRename(entityId, name)
        const onMove = (entityId: string, toFolderId: string) =>
          dispatchMove(entityId, toFolderId)
        socket.on('reciveEntityRename', onRename)
        socket.on('reciveEntityMove', onMove)
        return () => {
          socket.removeListener('reciveEntityRename', onRename)
          socket.removeListener('reciveEntityMove', onMove)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      useEffect(() => {
        api = { finishRenaming, finishMoving }
      }, [finishMoving, finishRenaming])

      useEffect(() => {
        latestTree = fileTreeData
      }, [fileTreeData])

      return null
    }

    render(
      <EditorProviders
        socket={socket}
        rootFolder={[makeRootFolder()]}
        rootDocId="main-id"
      >
        <FileTreeMainProvider
          refProviders={{}}
          setRefProviderEnabled={() => {}}
          setStartedFreeTrial={() => {}}
        >
          <FileTreeSelectableProvider onSelect={() => {}}>
            <FileTreeActionableProvider>
              <Harness />
            </FileTreeActionableProvider>
          </FileTreeSelectableProvider>
        </FileTreeMainProvider>
      </EditorProviders>
    )

    return {
      getApi: () => api!,
      getTree: () => latestTree!,
    }
  }

  it('keeps a concurrent remote rename when local rename fails', async function () {
    const socket = new SocketIOMock()
    let rejectRename!: () => void
    fetchMock.post(
      `/project/${PROJECT_ID}/doc/intro-id/rename`,
      () =>
        new Promise(resolve => {
          rejectRename = () => resolve({ status: 422 })
        })
    )

    const { getApi, getTree } = renderConcurrentHarness(socket)

    let renamePromise!: Promise<unknown>
    await act(async () => {
      renamePromise = getApi().finishRenaming('background.tex')
      socket.emitToClient('reciveEntityRename', 'intro-id', 'background.tex')
    })

    await act(async () => {
      rejectRename()
      await renamePromise
    })

    expect(findInTree(getTree(), 'intro-id')?.entity.name).to.equal(
      'background.tex'
    )
  })

  it('keeps a concurrent remote move when local move fails', async function () {
    const socket = new SocketIOMock()
    let rejectMove!: () => void
    fetchMock.post(
      `/project/${PROJECT_ID}/doc/intro-id/move`,
      () =>
        new Promise(resolve => {
          rejectMove = () => resolve({ status: 422 })
        })
    )

    const { getApi, getTree } = renderConcurrentHarness(socket)

    let movePromise!: Promise<unknown>
    await act(async () => {
      movePromise = getApi().finishMoving('sub-id', new Set(['intro-id']))
      socket.emitToClient('reciveEntityMove', 'intro-id', 'sub-id')
    })

    await act(async () => {
      rejectMove()
      await movePromise
    })

    expect(findInTree(getTree(), 'intro-id')?.parentFolderId).to.equal('sub-id')
  })
})
