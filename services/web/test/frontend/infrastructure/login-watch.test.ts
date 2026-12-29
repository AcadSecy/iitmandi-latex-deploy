import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { watchLogin } from '@/infrastructure/login-watch'
import { location } from '@/shared/components/location'

describe('a page that is open while the person logs out elsewhere', function () {
  let channel: EventTarget

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    sinon.stub(location, 'replace')
    sinon.stub(location, 'reload')
    channel = new EventTarget()
    watchLogin(channel as BroadcastChannel)
  })

  afterEach(function () {
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  async function message() {
    channel.dispatchEvent(new Event('message'))
    await fetchMock.callHistory.flush(true)
    await new Promise(resolve => setTimeout(resolve, 0))
  }

  it('goes to a login page that does not sign in again by itself', async function () {
    fetchMock.get('/user/personal_info', 401)
    await message()
    expect(location.replace).to.have.been.calledOnceWith('/login?signed_out=1')
  })

  it('stays when the person is still logged in', async function () {
    fetchMock.get('/user/personal_info', { id: 'user-1' })
    await message()
    expect(location.replace).not.to.have.been.called
    expect(location.reload).not.to.have.been.called
  })

  it('loads again when another account logged in', async function () {
    fetchMock.get('/user/personal_info', { id: 'user-2' })
    await message()
    expect(location.reload).to.have.been.calledOnce
  })

  it('stays when the server cannot be reached', async function () {
    fetchMock.get('/user/personal_info', { throws: new Error('offline') })
    await message()
    expect(location.replace).not.to.have.been.called
  })

  it('stays without failing when the answer is not JSON', async function () {
    fetchMock.get('/user/personal_info', {
      status: 200,
      headers: { 'content-type': 'text/html' },
      body: '<html>maintenance</html>',
    })
    const unhandled: unknown[] = []
    const onRejection = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onRejection)
    try {
      await message()
    } finally {
      process.off('unhandledRejection', onRejection)
    }
    expect(unhandled).to.have.length(0)
    expect(location.replace).not.to.have.been.called
    expect(location.reload).not.to.have.been.called
  })
})
