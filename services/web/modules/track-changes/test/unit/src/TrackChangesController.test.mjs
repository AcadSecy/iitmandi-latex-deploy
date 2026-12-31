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
    ctx.update = vi.fn().mockReturnValue({
      exec: async () => ({ track_changes: 'as stored' }),
    })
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
    ctx.acceptChanges = vi.fn().mockResolvedValue()
    mock('Features/DocumentUpdater/DocumentUpdaterHandler', {
      promises: { acceptChanges: ctx.acceptChanges },
    })
    mock('Features/Collaborators/CollaboratorsGetter', {})
    vi.doMock(`${WEB}/models/Project.mjs`, () => ({
      Project: { findOneAndUpdate: ctx.update, updateOne: ctx.update },
    }))
    const { default: controller } =
      await import('../../../app/src/TrackChangesController.mjs')
    ctx.post = async (action, body) => {
      const res = new MockResponse(vi)
      const next = vi.fn()
      await controller[action](
        {
          params: { project_id: 'p', doc_id: 'd' },
          body,
          session: { userId: 'user-who-accepts' },
        },
        res,
        next
      )
      expect(next).not.toHaveBeenCalled()
      return res.statusCode
    }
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

  it('changes the mode of the people that are named, and no one else', async function (ctx) {
    const user = '507f191e810c19729de860ea'
    expect(
      await ctx.post('trackChanges', { on_for: { [user]: true } })
    ).to.equal(204)
    const [, [{ $set }]] = ctx.update.mock.calls[0]
    expect($set.track_changes.$mergeObjects.at(-1)).to.deep.equal({
      [user]: true,
    })
    expect(ctx.emitToRoom).toHaveBeenCalledWith(
      'p',
      'toggle-track-changes',
      'as stored'
    )
    expect(await ctx.post('trackChanges', { on_for_guests: true })).to.equal(
      204
    )
  })

  it('refuses a mode or a list of changes that is none', async function (ctx) {
    for (const body of [
      {},
      { on: 'yes' },
      { on_for: null },
      { on_for: [] },
      { on_for: {} },
      { on_for: 123 },
      { on_for: { 'a.b': true } },
      { on_for: { $set: true } },
      { on_for: { '507f191e810c19729de860ea': 'yes' } },
    ]) {
      expect(await ctx.post('trackChanges', body)).to.equal(400)
    }
    for (const change_ids of [undefined, 'abc', [1]]) {
      expect(await ctx.post('acceptChanges', { change_ids })).to.equal(400)
    }
    expect(ctx.update).not.toHaveBeenCalled()
    expect(ctx.acceptChanges).not.toHaveBeenCalled()
    expect(ctx.emitToRoom).not.toHaveBeenCalled()
  })

  it('does not broadcast accept-changes when accepting fails', async function (ctx) {
    const error = new Error('doc-updater failed')
    ctx.acceptChanges.mockRejectedValue(error)
    const { default: controller } =
      await import('../../../app/src/TrackChangesController.mjs')
    const res = new MockResponse(vi)
    const next = vi.fn()
    await controller.acceptChanges(
      {
        params: { project_id: 'p', doc_id: 'd' },
        body: { change_ids: ['c1'] },
        session: {},
      },
      res,
      next
    )
    expect(next).toHaveBeenCalledWith(error)
    expect(ctx.emitToRoom).not.toHaveBeenCalled()
  })

  it('broadcasts accept-changes only after accepting succeeds', async function (ctx) {
    expect(await ctx.post('acceptChanges', { change_ids: ['c1'] })).to.equal(
      204
    )
    expect(ctx.acceptChanges).toHaveBeenCalledWith(
      'p',
      'd',
      ['c1'],
      'user-who-accepts'
    )
    expect(ctx.emitToRoom).toHaveBeenCalledWith('p', 'accept-changes', 'd', [
      'c1',
    ])
    expect(ctx.acceptChanges.mock.invocationCallOrder[0]).to.be.lessThan(
      ctx.emitToRoom.mock.invocationCallOrder[0]
    )
  })

  it('answers 404 when the project is gone while switching mode', async function (ctx) {
    ctx.update.mockReturnValue({ exec: async () => null })
    const user = '507f191e810c19729de860ea'
    expect(
      await ctx.post('trackChanges', { on_for: { [user]: true } })
    ).to.equal(404)
    expect(ctx.emitToRoom).not.toHaveBeenCalled()
  })
})
