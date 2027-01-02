import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { watchLogin } from '@/infrastructure/login-watch'
import { location } from '@/shared/components/location'

describe('a page that is open while the person logs out elsewhere', function () {
  let channel: EventTarget & { postMessage: sinon.SinonStub }

  beforeEach(function () {
    window.localStorage.clear()
    window.sessionStorage.clear()
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    sinon.stub(location, 'replace')
    sinon.stub(location, 'reload')
    channel = Object.assign(new EventTarget(), { postMessage: sinon.stub() })
    watchLogin(channel as unknown as BroadcastChannel)
  })

  afterEach(function () {
    window.localStorage.clear()
    window.sessionStorage.clear()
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

  it('clears offline backups and marks signed out on 401', async function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    fetchMock.get('/user/personal_info', 401)
    await message()
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.be.a(
      'string'
    )
  })

  it('clears offline backups before reloading when another account signed in', async function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    fetchMock.get('/user/personal_info', { id: 'user-2' })
    await message()
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.equal(
      null
    )
  })

  it('sweeps another account’s offline backup when a new user loads the page', function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-old.proj-1.doc-1',
      JSON.stringify('old secret')
    )
    window.metaAttributesCache.set('ol-user_id', 'user-new')
    watchLogin(channel as unknown as BroadcastChannel)
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-old.proj-1.doc-1')
    ).to.equal(null)
  })

  it('clears backups and marks signed out when /login loads signed out', function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    window.metaAttributesCache.set('ol-user_id', undefined)
    const originalPath = window.location.pathname
    window.history.replaceState({}, '', '/login')
    try {
      watchLogin(channel as unknown as BroadcastChannel)
    } finally {
      window.history.replaceState({}, '', originalPath)
    }
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.be.a(
      'string'
    )
    expect(channel.postMessage).to.have.been.calledOnceWith('login page')
  })

  it('clears backups and marks signed out when a logout form is submitted', function () {
    window.sessionStorage.setItem(
      'doc.offline-backup.user-1.proj-1.doc-1',
      JSON.stringify('secret')
    )
    const form = document.createElement('form')
    form.setAttribute('action', '/logout')
    form.addEventListener('submit', event => event.preventDefault())
    document.body.appendChild(form)
    try {
      form.dispatchEvent(new window.Event('submit', { cancelable: true }))
    } finally {
      form.remove()
    }
    expect(
      window.sessionStorage.getItem('doc.offline-backup.user-1.proj-1.doc-1')
    ).to.equal(null)
    expect(window.localStorage.getItem('doc.offline-backup-signout')).to.be.a(
      'string'
    )
  })
})
