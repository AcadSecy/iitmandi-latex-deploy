import { expect } from 'chai'
import sinon from 'sinon'
import { act, render } from '@testing-library/react'
import { ConnectionProvider } from '@/features/ide-react/context/connection-context'
import SocketIoShim from '@/ide/connection/SocketIoShim'
import { location } from '@/shared/components/location'

// The live service turns an open editor away for good
describe('<ConnectionProvider />', function () {
  let clock: sinon.SinonFakeTimers
  let handlers: Record<string, (message: { message: string }) => void>

  beforeEach(function () {
    clock = sinon.useFakeTimers()
    handlers = {}
    sinon.stub(SocketIoShim, 'connect').returns({
      on: (event: string, handler: any) => {
        handlers[event] = handler
      },
      disconnect: sinon.stub(),
      socket: { connect: sinon.stub(), options: {}, transports: [] },
    } as any)
    sinon.stub(location, 'reload')
    sinon.stub(location, 'replace')
    ;(window as any).io = {}
    render(<ConnectionProvider>editor</ConnectionProvider>)
  })

  afterEach(function () {
    clock.restore()
    sinon.restore()
    delete (window as any).io
  })

  function reject(message: string) {
    act(() => handlers.connectionRejected({ message }))
    act(() => {
      clock.tick(10)
    })
  }

  it('goes to a login page that does not sign in again by itself after a logout', function () {
    reject('invalid session')
    expect(location.replace).to.have.been.calledOnceWith('/login?signed_out=1')
    expect(location.reload).not.to.have.been.called
  })

  it('loads the project again when another account signed in', function () {
    reject('user changed')
    expect(location.reload).to.have.been.calledOnce
    expect(location.replace).not.to.have.been.called
  })
})
