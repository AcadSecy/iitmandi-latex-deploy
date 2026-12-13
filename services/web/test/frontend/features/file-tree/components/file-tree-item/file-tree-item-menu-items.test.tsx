import { fireEvent, screen, within } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import FileTreeRoot from '@/features/file-tree/components/file-tree-root'
import { renderWithEditorContext } from '../../../../helpers/render-with-context'

const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [{ _id: '_root_doc_id', name: 'main.tex' }],
    folders: [
      {
        _id: 'figures-folder-id',
        name: 'figures',
        docs: [],
        folders: [],
        fileRefs: [{ _id: 'plot-id', name: 'plot.png', hash: 'plot-hash' }],
      },
    ],
    fileRefs: [],
  },
]

const renderFileTree = () =>
  renderWithEditorContext(
    <FileTreeRoot
      refProviders={{}}
      setRefProviderEnabled={sinon.stub()}
      setStartedFreeTrial={sinon.stub()}
      onSelect={sinon.stub()}
      onInit={sinon.stub()}
      isConnected
    />,
    { rootFolder: rootFolder as any, projectId: '123abc' }
  )

// the handlers are on the entity inside the tree item
const entity = async (name: string) =>
  (await screen.findByRole('treeitem', { name })).querySelector('.entity')!

const openFolder = async (name: string) => {
  fireEvent.click(
    (await entity(name)).querySelector('.file-tree-entity-button')!
  )
}

const openContextMenu = async (name: string) => {
  fireEvent.contextMenu(await entity(name))
  return await screen.findByRole('menu')
}

describe('<FileTreeItemMenuItems /> folder download', function () {
  beforeEach(function () {
    // folders remember whether they are open
    window.localStorage.clear()
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-user', { id: 'user1' })
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('offers Download for a folder, as a ZIP of the folder', async function () {
    renderFileTree()
    const menu = await openContextMenu('figures')

    const download = within(menu).getByRole('menuitem', { name: 'Download' })
    expect(download.getAttribute('href')).to.equal(
      '/Project/123abc/folder/figures-folder-id/download/zip'
    )
    expect(download.hasAttribute('download')).to.equal(true)
  })

  it('keeps the single file download for a file', async function () {
    renderFileTree()
    await openFolder('figures')
    const menu = await openContextMenu('plot.png')

    const downloads = within(menu).getAllByRole('menuitem', {
      name: 'Download',
    })
    expect(downloads).to.have.length(1)
    expect(downloads[0].getAttribute('href')).to.equal(
      '/project/123abc/blob/plot-hash'
    )
  })
})
