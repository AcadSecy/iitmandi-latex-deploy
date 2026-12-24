import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { act, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { EditorProviders, PROJECT_ID } from '../../../helpers/editor-providers'
import { FileTreeMainProvider } from '@/features/file-tree/contexts/file-tree-main'
import {
  FileTreeActionableProvider,
  useFileTreeActionable,
} from '@/features/file-tree/contexts/file-tree-actionable'
import {
  FileTreeSelectableProvider,
  useFileTreeSelectable,
} from '@/features/file-tree/contexts/file-tree-selectable'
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
