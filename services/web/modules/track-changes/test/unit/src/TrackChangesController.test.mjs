import { beforeEach, describe, expect, it, vi } from 'vitest'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const WEB = '../../../../../app/src'

describe('TrackChangesController', function () {
  beforeEach(async function (ctx) {
    ctx.chat = {
      getThreadMessage: vi.fn().mockResolvedValue({ user_id: 'author' }),
      deleteUserMessage: vi.fn().mockResolvedValue(),
    }
    ctx.emitToRoom = vi.fn()
    const mock = (path, value) =>
      vi.doMock(`${WEB}/${path}.mjs`, () => ({ default: value }))
    mock('Features/Chat/ChatApiHandler', { promises: ctx.chat })
    mock('Features/Chat/ChatManager', {})
    mock('Features/Editor/EditorRealTimeController', {
      emitToRoom: ctx.emitToRoom,
    })
    mock('Features/Authentication/SessionManager', {
      getLoggedInUserId: session => session.userId,
    })
    mock('Features/User/UserInfoManager', {})
    mock('Features/User/UserInfoController', {})
    mock('Features/Docstore/DocstoreManager', {})
    mock('Features/DocumentUpdater/DocumentUpdaterHandler', {})
    mock('Features/Collaborators/CollaboratorsGetter', {})
    vi.doMock(`${WEB}/models/Project.mjs`, () => ({ Project: {} }))
    const { default: controller } =
      await import('../../../app/src/TrackChangesController.mjs')
    ctx.deleteAs = async userId => {
      const res = new MockResponse(vi)
      const params = { project_id: 'p', thread_id: 't', message_id: 'm' }
      const next = vi.fn()
      await controller.deleteOwnMessage(
        { params, session: { userId } },
        res,
        next
      )
      expect(next).not.toHaveBeenCalled()
      return res.statusCode
    }
  })

  it('deletes a message for its author and tells the others', async function (ctx) {
    expect(await ctx.deleteAs('author')).to.equal(204)
    expect(ctx.chat.deleteUserMessage).toHaveBeenCalledWith(
      'p',
      't',
      'author',
      'm'
    )
    expect(ctx.emitToRoom).toHaveBeenCalledWith('p', 'delete-message', 't', 'm')
  })

  it("leaves someone else's message alone, also on the others' screens", async function (ctx) {
    expect(await ctx.deleteAs('someone-else')).to.equal(403)
    expect(ctx.chat.deleteUserMessage).not.toHaveBeenCalled()
    expect(ctx.emitToRoom).not.toHaveBeenCalled()
  })
})
