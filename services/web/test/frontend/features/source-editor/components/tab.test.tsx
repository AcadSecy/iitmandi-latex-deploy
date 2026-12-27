import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import { Tab } from '@/features/source-editor/components/tabs/tab'
import {
  EditorFileTab,
  TAB_TRANSFER_TYPE,
} from '@/features/ide-react/context/tabs-context'
import { SplitTestContext } from '@/shared/context/split-test-context'
import { UnsavedDocsContext } from '@/features/ide-react/context/unsaved-docs-context'
import { IdeReactContext } from '@/features/ide-react/context/ide-react-context'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'

const sampleTab: EditorFileTab = {
  id: 'doc-1',
  name: 'main.tex',
  displayPath: 'main.tex',
  isLinkedFile: false,
  lifetime: 'permanent',
}

function renderTab(overrides?: {
  tab?: EditorFileTab
  canCloseTab?: boolean
  openTab?: sinon.SinonStub
  closeTab?: sinon.SinonStub
  stalled?: boolean
}) {
  const openTab = overrides?.openTab ?? sinon.stub()
  const closeTab = overrides?.closeTab ?? sinon.stub()
  const stalled = overrides?.stalled ?? false
  const tab = overrides?.tab ?? sampleTab

  render(
    <SplitTestContext.Provider
      value={
        {
          splitTestVariants: {
            'intermittent-connection-improvements': stalled
              ? 'enabled'
              : 'disabled',
          },
          splitTestInfo: {},
        } as any
      }
    >
      <UnsavedDocsContext.Provider value={{ isSavingStalled: stalled } as any}>
        <IdeReactContext.Provider value={{ outOfSync: false } as any}>
          <ConnectionContext.Provider
            value={
              {
                isConnected: true,
                connectionState: { reconnectAt: null },
              } as any
            }
          >
            <div role="tablist">
              <Tab
                tab={tab}
                openTab={openTab}
                closeTab={closeTab}
                canCloseTab={overrides?.canCloseTab ?? true}
                makeTabPermanent={sinon.stub()}
                openContextMenu={sinon.stub()}
                closeContextMenu={sinon.stub()}
                isSelected
                onTabDrop={sinon.stub()}
              />
            </div>
          </ConnectionContext.Provider>
        </IdeReactContext.Provider>
      </UnsavedDocsContext.Provider>
    </SplitTestContext.Provider>
  )

  return { openTab, closeTab }
}

describe('<Tab />', function () {
  it('hides the close control from the accessibility tree and tab order while keeping mouse clicks', function () {
    const { closeTab } = renderTab({ canCloseTab: true })
    const tab = screen.getByRole('tab', { name: /main\.tex/ })
    const closeControl = tab.querySelector(
      '.editor-file-tab-close-action'
    ) as HTMLElement

    expect(closeControl).to.not.equal(null)
    expect(closeControl.getAttribute('aria-hidden')).to.equal('true')
    expect(closeControl.tabIndex).to.equal(-1)
    expect(tab.querySelector('button')).to.equal(null)
    expect(screen.queryByRole('button', { name: 'Close' })).to.equal(null)

    fireEvent.click(closeControl)
    expect(closeTab).to.have.been.calledOnceWithExactly('doc-1')
  })

  it('ignores close clicks when it is the last tab', function () {
    const { closeTab, openTab } = renderTab({ canCloseTab: false })
    const tab = screen.getByRole('tab', { name: /main\.tex/ })
    const closeControl = tab.querySelector(
      '.editor-file-tab-close-action'
    ) as HTMLElement

    expect(closeControl.classList.contains('disabled')).to.equal(true)
    fireEvent.click(closeControl)
    expect(closeTab).to.not.have.been.called
    expect(openTab).to.not.have.been.called
  })

  it('closes on Delete when allowed and ignores Delete when disallowed or modified', function () {
    const first = renderTab({ canCloseTab: true })
    const tab = screen.getByRole('tab', { name: /main\.tex/ })

    fireEvent.keyDown(tab, { key: 'Delete', shiftKey: true })
    fireEvent.keyDown(tab, { key: 'Delete', ctrlKey: true })
    expect(first.closeTab).to.not.have.been.called

    const deleteEvent = new KeyboardEvent('keydown', {
      key: 'Delete',
      bubbles: true,
      cancelable: true,
    })
    tab.dispatchEvent(deleteEvent)
    expect(deleteEvent.defaultPrevented).to.equal(true)
    expect(first.closeTab).to.have.been.calledOnceWithExactly('doc-1')
  })

  it('does not close on Delete when it is the last tab or network is stalled', function () {
    const last = renderTab({ canCloseTab: false })
    fireEvent.keyDown(screen.getByRole('tab', { name: /main\.tex/ }), {
      key: 'Delete',
    })
    expect(last.closeTab).to.not.have.been.called

    const stalled = renderTab({ canCloseTab: true, stalled: true })
    const stalledTab = screen.getAllByRole('tab', { name: /main\.tex/ })[1]
    fireEvent.keyDown(stalledTab, { key: 'Delete' })
    expect(stalled.closeTab).to.not.have.been.called
  })

  it('keeps Enter, middle-click and drag working', function () {
    const { openTab, closeTab } = renderTab({ canCloseTab: true })
    const tab = screen.getByRole('tab', { name: /main\.tex/ })

    fireEvent.keyDown(tab, { key: 'Enter' })
    expect(openTab).to.have.been.calledOnceWithExactly('doc-1')

    fireEvent.mouseUp(tab, { button: 1 })
    expect(closeTab).to.have.been.calledOnceWithExactly('doc-1')

    const setData = sinon.stub()
    const dataTransfer = { setData, effectAllowed: '' }
    fireEvent.dragStart(tab, { dataTransfer })
    expect(setData).to.have.been.calledOnceWithExactly(
      TAB_TRANSFER_TYPE,
      'doc-1'
    )
    expect(dataTransfer.effectAllowed).to.equal('move')
  })

  it('supports Hindi and very long tab names without nested buttons or lost actions', function () {
    const longPath = `${'अध्याय/'.repeat(40)}मुख्य.tex`
    const { closeTab, openTab } = renderTab({
      tab: {
        id: 'doc-hi',
        name: 'मुख्य.tex',
        displayPath: longPath,
        isLinkedFile: false,
        lifetime: 'permanent',
      },
      canCloseTab: true,
    })

    const tab = screen.getByRole('tab', { name: /मुख्य\.tex/ })
    expect(tab.querySelector('button')).to.equal(null)
    fireEvent.keyDown(tab, { key: 'Delete', altKey: true })
    fireEvent.keyDown(tab, { key: 'Delete', metaKey: true })
    expect(closeTab).to.not.have.been.called

    fireEvent.keyDown(tab, { key: 'Enter' })
    expect(openTab).to.have.been.calledOnceWithExactly('doc-hi')
    fireEvent.keyDown(tab, { key: 'Delete' })
    expect(closeTab).to.have.been.calledOnceWithExactly('doc-hi')
  })
})
