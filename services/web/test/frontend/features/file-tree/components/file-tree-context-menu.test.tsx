import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, screen } from '@testing-library/react'
import FileTreeRoot from '@/features/file-tree/components/file-tree-root'
import { renderWithEditorContext } from '../../../helpers/render-with-context'

const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [{ _id: '_root_doc_id', name: 'main.tex' }],
    folders: [],
    fileRefs: [],
  },
]

describe('<FileTreeContextMenu /> viewport bounds', function () {
  const originalInnerWidth = window.innerWidth
  const originalInnerHeight = window.innerHeight
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect

  beforeEach(function () {
    window.localStorage.clear()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-user', { id: 'user1' })
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      validRootDocExtensions: ['tex'],
    })
  })

  afterEach(function () {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: originalInnerWidth,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: originalInnerHeight,
    })
    Element.prototype.getBoundingClientRect = originalGetBoundingClientRect
  })

  function setViewport(width: number, height: number) {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: height,
    })
  }

  function renderFileTree() {
    return renderWithEditorContext(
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
  }

  it('keeps the action menu inside a 360px phone viewport when opened from the right-edge menu button', async function () {
    setViewport(360, 640)
    Element.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('entity-menu-toggle')) {
        return {
          top: 100,
          bottom: 144,
          left: 308,
          right: 352,
          width: 44,
          height: 44,
          x: 308,
          y: 100,
          toJSON() {},
        }
      }
      if (this.classList.contains('dropdown-menu')) {
        return {
          top: 122,
          bottom: 322,
          left: 352,
          right: 512,
          width: 160,
          height: 200,
          x: 352,
          y: 122,
          toJSON() {},
        }
      }
      return originalGetBoundingClientRect.call(this)
    }

    renderFileTree()
    const item = await screen.findByRole('treeitem', { name: 'main.tex' })
    fireEvent.click(item.querySelector('.entity')!)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open main.tex action menu' })
    )

    const menu = await screen.findByRole('menu')
    const wrapper = menu.closest('.context-menu') as HTMLElement
    const left = parseFloat(wrapper.style.left)
    expect(left).to.be.at.least(8)
    expect(left + 160).to.be.at.most(360 - 8)
  })

  it('keeps a downward menu inside a short phone viewport when the keyboard leaves little room', async function () {
    setViewport(360, 640)
    Element.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('entity-menu-toggle')) {
        return {
          top: 260,
          bottom: 304,
          left: 308,
          right: 352,
          width: 44,
          height: 44,
          x: 308,
          y: 260,
          toJSON() {},
        }
      }
      if (this.classList.contains('dropdown-menu')) {
        return {
          top: 282,
          bottom: 702,
          left: 192,
          right: 352,
          width: 160,
          height: 420,
          x: 192,
          y: 282,
          toJSON() {},
        }
      }
      return originalGetBoundingClientRect.call(this)
    }

    renderFileTree()
    const item = await screen.findByRole('treeitem', { name: 'main.tex' })
    fireEvent.click(item.querySelector('.entity')!)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Open main.tex action menu' })
    )

    const menu = await screen.findByRole('menu')
    const wrapper = menu.closest('.context-menu') as HTMLElement
    const top = parseFloat(wrapper.style.top)
    expect(top).to.be.at.least(8)
    expect(top + 420).to.be.at.most(640 - 8)
  })
})
