import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, render, screen } from '@testing-library/react'
import ForceDisconnected from '@/features/ide-react/components/modals/force-disconnected'
import { ConnectionContext } from '@/features/ide-react/context/connection-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { location } from '@/shared/components/location'
import type { ConnectionError } from '@/features/ide-react/connection/types/connection-state'

// The editor is turned away for good: either for maintenance, or because the
// session it was opened with ended, another account signed in on this
// browser (#51) or the account lost access to the project. The real-time
// service reports all three as a rejected session, and none of them is
// maintenance.

function renderModal(error: ConnectionError, forcedDisconnectDelay = 0) {
  const value = {
    connectionState: {
      readyState: WebSocket.CLOSED,
      forceDisconnected: true,
      inactiveDisconnect: false,
      reconnectAt: null,
      forcedDisconnectDelay,
      lastConnectionAttempt: 0,
      error,
    },
  } as any
  return render(
    <SplitTestProvider>
      <ConnectionContext.Provider value={value}>
        <ForceDisconnected />
      </ConnectionContext.Provider>
    </SplitTestProvider>
  )
}

describe('<ForceDisconnected />', function () {
  let reload: sinon.SinonStub

  beforeEach(function () {
    reload = sinon.stub(location, 'reload')
  })

  afterEach(function () {
    reload.restore()
  })

  it('says the session ended, not maintenance, when the session is gone or belongs to another account', function () {
    renderModal('not-logged-in')

    screen.getByText('Your session in this editor has ended')
    screen.getByText(/another account may have signed in on this browser/)
    screen.getByText(/your access to this project may have changed/)
    screen.getByText(/still waiting to sync have not been saved/)
    expect(screen.queryByText(/performing maintenance/)).to.equal(null)
  })

  it('reloads the editor from the button', function () {
    renderModal('not-logged-in')

    fireEvent.click(screen.getByRole('button', { name: 'Reload editor' }))

    expect(reload).to.have.been.calledOnce
  })

  it('still describes a real forced disconnect as maintenance', function () {
    renderModal('maintenance', 10)

    screen.getByText('Please wait')
    screen.getByText(/performing maintenance/)
    expect(
      screen.queryByText('Your session in this editor has ended')
    ).to.equal(null)
  })

  it('says the project was deleted instead of maintenance', function () {
    const assign = sinon.stub(location, 'assign')
    try {
      renderModal('project-deleted')

      screen.getByText(
        'This project could not be found. It may have been deleted.'
      )
      screen.getByText(/still waiting to sync have not been saved/)
      expect(screen.queryByText(/performing maintenance/)).to.equal(null)

      fireEvent.click(
        screen.getByRole('button', { name: 'Back to your projects' })
      )
      expect(assign).to.have.been.calledOnceWith('/project')
    } finally {
      assign.restore()
    }
  })
})
