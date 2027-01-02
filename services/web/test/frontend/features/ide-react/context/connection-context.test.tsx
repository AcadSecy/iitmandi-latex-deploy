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
    window.localStorage.clear()
    window.sessionStorage.clear()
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
    window.localStorage.clear()
    window.sessionStorage.clear()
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
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    reject('invalid session')
    expect(location.replace).to.have.been.calledOnceWith('/login?signed_out=1')
    expect(location.reload).not.to.have.been.called
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.be.a(
      'string'
    )
  })

  it('loads the project again when another account signed in', function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    reject('user changed')
    expect(location.reload).to.have.been.calledOnce
    expect(location.replace).not.to.have.been.called
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.equal(
      null
    )
  })
})
