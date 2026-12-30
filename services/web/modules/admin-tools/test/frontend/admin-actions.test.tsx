import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { performRestoreUser } from '../../frontend/js/user-list/util/user-actions'

describe('admin user actions', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('clears the suspended flag in the view when restoring a deleted user', async function () {
    const user: any = {
      id: 'user-1',
      email: 'asha@example.com',
      deleted: true,
      deletedAt: '2026-01-01T00:00:00.000Z',
      suspended: true,
    }
    fetchMock.post('/admin/user/user-1/restore', {
      restoredId: 'user-1',
      email: 'asha@example.com',
    })
    const toggleSelectedUser = sinon.stub()
    const updateUserViewData = sinon.stub()
    await performRestoreUser(user, { toggleSelectedUser, updateUserViewData })
    const updated = updateUserViewData.firstCall.args[0]
    expect(updated.deleted).to.equal(false)
    expect(updated.deletedAt).to.equal(undefined)
    expect(updated.suspended).to.equal(false)
  })

  it('leaves a notice when one of the projects could not be restored', async function () {
    const user: any = {
      id: 'user-1',
      email: 'asha@example.com',
      deleted: true,
      deletedAt: '2026-01-01T00:00:00.000Z',
      suspended: true,
    }
    fetchMock.post('/admin/user/user-1/restore', {
      restoredId: 'user-1',
      email: 'asha@example.com',
      failedProjectIds: ['proj-1'],
    })
    const toggleSelectedUser = sinon.stub()
    const updateUserViewData = sinon.stub()
    const showNotice = sinon.stub()
    await performRestoreUser(user, {
      toggleSelectedUser,
      updateUserViewData,
      showNotice,
    })
    expect(updateUserViewData.calledOnce).to.equal(true)
    expect(updateUserViewData.firstCall.args[0].deleted).to.equal(false)
    expect(showNotice.calledOnce).to.equal(true)
    expect(showNotice.firstCall.args[0]).to.match(
      /asha@example\.com: the account is back, but 1 project could not/
    )
  })
})

describe('active projects tab', function () {
  const originalFetch = global.fetch

  afterEach(function () {
    global.fetch = originalFetch
    document.body.innerHTML = ''
    const modulePath =
      require.resolve('../../frontend/js/pages/active-projects.js')
    delete require.cache[modulePath]
  })

  it('shows an error instead of "No projects" when the server returns an HTTP error JSON', async function () {
    document.body.innerHTML = `
      <div id="active-projects">
        <div id="active-projects-container"></div>
      </div>`
    global.fetch = sinon.stub().resolves({
      ok: false,
      status: 500,
      json: async () => ({ message: 'boom' }),
    }) as any

    await import('../../frontend/js/pages/active-projects.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await new Promise(resolve => setTimeout(resolve, 20))

    const text = document.getElementById(
      'active-projects-container'
    )!.textContent!
    expect(text).to.include('Failed to load active projects')
    expect(text).to.not.include('No projects')
  })

  it('shows an error when a 200 response is not an array', async function () {
    document.body.innerHTML = `
      <div id="active-projects">
        <div id="active-projects-container"></div>
      </div>`
    global.fetch = sinon.stub().resolves({
      ok: true,
      status: 200,
      json: async () => ({ error: 'unexpected' }),
    }) as any

    await import('../../frontend/js/pages/active-projects.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await new Promise(resolve => setTimeout(resolve, 20))

    const text = document.getElementById(
      'active-projects-container'
    )!.textContent!
    expect(text).to.include('Failed to load active projects')
  })

  it('renders an empty list message for [] and escapes Hindi and HTML in names', async function () {
    document.body.innerHTML = `
      <div id="active-projects">
        <div id="active-projects-container"></div>
      </div>`
    global.fetch = sinon.stub().resolves({
      ok: true,
      status: 200,
      json: async () => [],
    }) as any

    await import('../../frontend/js/pages/active-projects.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(
      document.getElementById('active-projects-container')!.textContent
    ).to.include('No projects are currently being edited.')

    delete require.cache[
      require.resolve('../../frontend/js/pages/active-projects.js')
    ]
    global.fetch = sinon.stub().resolves({
      ok: true,
      status: 200,
      json: async () => [
        {
          id: 'p1',
          name: 'हिंदी <script>alert(1)</script>',
          activeUsers: [{ name: '<b>आशा</b>', email: 'asha@example.com' }],
        },
      ],
    }) as any
    await import('../../frontend/js/pages/active-projects.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await new Promise(resolve => setTimeout(resolve, 20))

    const html = document.getElementById('active-projects-container')!.innerHTML
    expect(html).to.include('हिंदी &lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).to.not.include('<script>')
    expect(html).to.include('&lt;b&gt;आशा&lt;/b&gt;')
  })

  it('deduplicates people, shows the project ID, and avoids undefined connections', async function () {
    document.body.innerHTML = `
      <div id="active-projects">
        <div id="active-projects-container"></div>
      </div>`
    global.fetch = sinon.stub().resolves({
      ok: true,
      status: 200,
      json: async () => [
        {
          id: '507f1f77bcf86cd799439012',
          name: 'Thesis',
          activeUsers: [
            { name: 'Asha Devi', email: 'asha@example.com' },
            { name: 'Asha Devi', email: 'asha@example.com' },
            { name: 'Bala Rao', email: 'bala@example.com' },
          ],
          connectionCount: 3,
        },
      ],
    }) as any

    await import('../../frontend/js/pages/active-projects.js')
    document.dispatchEvent(new Event('DOMContentLoaded'))
    await new Promise(resolve => setTimeout(resolve, 20))

    const container = document.getElementById('active-projects-container')!
    expect(container.querySelectorAll('li')).to.have.lengthOf(2)
    expect(container.querySelector('a')!.getAttribute('href')).to.equal(
      'mailto:asha@example.com,bala@example.com'
    )
    expect(container.textContent).to.include('ID 507f1f77bcf86cd799439012')
    expect(container.textContent).to.include('3')
  })
})
