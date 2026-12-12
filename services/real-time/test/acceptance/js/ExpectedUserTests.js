// The editor page sends the id of the account it was opened as. When the
// browser's session belongs to another account, the socket is turned away
// before it joins the project, so the page's unsynced edits are never saved
// under that account (#51).
import { expect } from 'chai'
import RealTimeClient from './helpers/RealTimeClient.js'
import MockWebServer from './helpers/MockWebServer.js'
import FixturesManager from './helpers/FixturesManager.js'

describe('expected user on the handshake', function () {
  beforeEach(async function () {
    const { project_id: projectId, user_id: userId } = await new Promise(
      (resolve, reject) =>
        FixturesManager.setUpProject({ privilegeLevel: 'owner' }, (err, r) =>
          err ? reject(err) : resolve(r)
        )
    )
    this.projectId = projectId
    this.userId = userId
    MockWebServer.joinProject.resetHistory()
  })

  afterEach(function () {
    this.client?.disconnect()
  })

  it('joins when the page was opened by the signed-in account', async function () {
    const { client, permissionsLevel } = await RealTimeClient.promises.connect(
      this.projectId,
      {
        userId: this.userId,
      }
    )
    this.client = client
    expect(permissionsLevel).to.equal('owner')
  })

  it('joins when the page sends no expected user (pages loaded before the check)', async function () {
    const { client, permissionsLevel } = await RealTimeClient.promises.connect(
      this.projectId
    )
    this.client = client
    expect(permissionsLevel).to.equal('owner')
  })

  it('turns the socket away when another account is signed in', async function () {
    const otherUserId = FixturesManager.getRandomId()
    let error
    try {
      const { client } = await RealTimeClient.promises.connect(this.projectId, {
        userId: otherUserId,
      })
      this.client = client
    } catch (err) {
      error = err
    }
    expect(error).to.exist
    expect(error.message).to.equal('user changed')
    expect(MockWebServer.joinProject.called).to.equal(false)
  })

  it('turns the socket away when the page was opened signed out and an account is now signed in', async function () {
    let error
    try {
      const { client } = await RealTimeClient.promises.connect(this.projectId, {
        userId: 'anonymous-user',
      })
      this.client = client
    } catch (err) {
      error = err
    }
    expect(error).to.exist
    expect(error.message).to.equal('user changed')
    expect(MockWebServer.joinProject.called).to.equal(false)
  })
})
