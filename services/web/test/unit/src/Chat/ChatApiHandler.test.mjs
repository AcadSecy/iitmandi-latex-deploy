import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import sinon from 'sinon'
import { RequestFailedError } from '@overleaf/fetch-utils'
import Errors from '../../../../app/src/Features/Errors/Errors.js'

// the test and the module must share the error classes for instanceof
vi.mock('../../../../app/src/Features/Errors/Errors.js', () =>
  vi.importActual('../../../../app/src/Features/Errors/Errors.js')
)

const MODULE_PATH = path.join(
  import.meta.dirname,
  '../../../../app/src/Features/Chat/ChatApiHandler'
)

describe('ChatApiHandler', function () {
  beforeEach(async function (ctx) {
    ctx.settings = {
      apis: {
        chat: {
          internal_url: 'http://chat.overleaf.env',
        },
      },
    }
    ctx.FetchUtils = {
      fetchJson: sinon.stub(),
      fetchNothing: sinon.stub().resolves(),
    }

    vi.doMock('@overleaf/settings', () => ({
      default: ctx.settings,
    }))

    vi.doMock('@overleaf/fetch-utils', () => ctx.FetchUtils)

    ctx.ChatApiHandler = (await import(MODULE_PATH)).default
    ctx.project_id = '3213213kl12j'
    ctx.user_id = '2k3jlkjs9'
    ctx.content = 'my message here'
  })

  describe('sendGlobalMessage', function () {
    describe('successfully', function () {
      beforeEach(async function (ctx) {
        ctx.message = { mock: 'message' }
        ctx.FetchUtils.fetchJson.resolves(ctx.message)
        ctx.result = await ctx.ChatApiHandler.promises.sendGlobalMessage(
          ctx.project_id,
          ctx.user_id,
          ctx.content
        )
      })

      it('should post the data to the chat api', function (ctx) {
        ctx.FetchUtils.fetchJson.should.have.been.calledWith(
          sinon.match(
            url =>
              url.toString() ===
              `${ctx.settings.apis.chat.internal_url}/project/${ctx.project_id}/messages`
          ),
          {
            method: 'POST',
            json: {
              content: ctx.content,
              user_id: ctx.user_id,
            },
            signal: sinon.match.instanceOf(AbortSignal),
          }
        )
      })

      it('should return the message from the post', function (ctx) {
        expect(ctx.result).to.deep.equal(ctx.message)
      })
    })

    describe('with a non-success status code', function () {
      beforeEach(async function (ctx) {
        ctx.error = new RequestFailedError('some-url', {}, { status: 500 })
        ctx.FetchUtils.fetchJson.rejects(ctx.error)
      })

      it('should throw the error', async function (ctx) {
        await expect(
          ctx.ChatApiHandler.promises.sendGlobalMessage(
            ctx.project_id,
            ctx.user_id,
            ctx.content
          )
        ).to.be.rejectedWith(ctx.error)
      })
    })
  })

  it('says so when the chat service refuses a message or has no such one', async function (ctx) {
    const { sendGlobalMessage, sendComment, editMessage, getThreadMessage } =
      ctx.ChatApiHandler.promises
    const fail = status => {
      const error = new RequestFailedError('some-url', {}, { status })
      ctx.FetchUtils.fetchJson.rejects(error)
      ctx.FetchUtils.fetchNothing.rejects(error)
    }
    fail(400)
    await expect(sendGlobalMessage('p', 'u', '')).to.be.rejectedWith(
      Errors.InvalidError
    )
    await expect(sendComment('p', 't', 'u', '')).to.be.rejectedWith(
      Errors.InvalidError
    )
    fail(404)
    await expect(editMessage('p', 't', 'm', 'u', 'x')).to.be.rejectedWith(
      Errors.NotFoundError
    )
    await expect(getThreadMessage('p', 't', 'm')).to.be.rejectedWith(
      Errors.NotFoundError
    )
  })

  describe('getGlobalMessages', function () {
    beforeEach(function (ctx) {
      ctx.messages = [{ mock: 'message' }]
      ctx.limit = 30
      ctx.before = '1234'
    })

    describe('successfully', function () {
      beforeEach(async function (ctx) {
        ctx.FetchUtils.fetchJson.resolves(ctx.messages)
        ctx.result = await ctx.ChatApiHandler.promises.getGlobalMessages(
          ctx.project_id,
          ctx.limit,
          ctx.before
        )
      })

      it('should make get request for room to chat api', function (ctx) {
        ctx.FetchUtils.fetchJson.should.have.been.calledWith(
          sinon.match(
            url =>
              url.toString() ===
              `${ctx.settings.apis.chat.internal_url}/project/${ctx.project_id}/messages?limit=${ctx.limit}&before=${ctx.before}`
          )
        )
      })

      it('should return the messages from the request', function (ctx) {
        expect(ctx.result).to.deep.equal(ctx.messages)
      })
    })

    describe('with failure error code', function () {
      beforeEach(function (ctx) {
        ctx.error = new RequestFailedError('some-url', {}, { status: 500 })
        ctx.FetchUtils.fetchJson.rejects(ctx.error)
      })

      it('should throw the error', async function (ctx) {
        await expect(
          ctx.ChatApiHandler.promises.getGlobalMessages(
            ctx.project_id,
            ctx.limit,
            ctx.before
          )
        ).to.be.rejectedWith(ctx.error)
      })
    })
  })

  describe('duplicateCommentThreads', function () {
    beforeEach(async function (ctx) {
      ctx.FetchUtils.fetchJson.resolves(
        (ctx.mapping = {
          'comment-thread-1': 'comment-thread-1-dup',
          'comment-thread-2': 'comment-thread-2-dup',
          'comment-thread-3': 'comment-thread-3-dup',
        })
      )
      ctx.threads = ['comment-thread-1', 'comment-thread-2', 'comment-thread-3']
      ctx.result = await ctx.ChatApiHandler.promises.duplicateCommentThreads(
        ctx.project_id,
        ctx.threads
      )
    })

    it('should make a post request to the chat api', function (ctx) {
      expect(ctx.FetchUtils.fetchJson).to.have.been.calledWith(
        sinon.match(
          url =>
            url.toString() ===
            `${ctx.settings.apis.chat.internal_url}/project/${ctx.project_id}/duplicate-comment-threads`
        ),
        {
          method: 'POST',
          json: {
            threads: ctx.threads,
          },
          signal: sinon.match.instanceOf(AbortSignal),
        }
      )
    })

    it('should return the thread mapping', function (ctx) {
      expect(ctx.result).to.deep.equal(ctx.mapping)
    })
  })

  describe('generateThreadData', async function () {
    beforeEach(async function (ctx) {
      ctx.FetchUtils.fetchJson.resolves(
        (ctx.chatResponse = {
          'comment-thread-1': {
            messages: [
              {
                content: 'message 1',
                timestamp: '2024-01-01T00:00:00.000Z',
                user_id: 'user-1',
              },
            ],
          },
          'comment-thread-2': {
            messages: [
              {
                content: 'message 2',
                timestamp: '2024-01-01T00:00:00.000Z',
                user_id: 'user-2',
              },
            ],
          },
        })
      )
      // Chat won't return threads that couldn't be found, so response can have
      // fewer threads
      ctx.threads = ['comment-thread-1', 'comment-thread-2', 'comment-thread-3']
      ctx.result = await ctx.ChatApiHandler.promises.generateThreadData(
        ctx.project_id,
        ctx.threads
      )
    })

    it('should make a post request to the chat api', function (ctx) {
      expect(ctx.FetchUtils.fetchJson).to.have.been.calledWith(
        sinon.match(
          url =>
            url.toString() ===
            `${ctx.settings.apis.chat.internal_url}/project/${ctx.project_id}/generate-thread-data`
        ),
        {
          method: 'POST',
          json: {
            threads: ctx.threads,
          },
          signal: sinon.match.instanceOf(AbortSignal),
        }
      )
    })

    it('should return the thread data', function (ctx) {
      expect(ctx.result).to.deep.equal(ctx.chatResponse)
    })
  })

  describe('request timeouts', function () {
    const cases = [
      ['getThread', h => h.getThread('p', 't'), 'fetchJson', 30_000],
      [
        'getThreadMessage',
        h => h.getThreadMessage('p', 't', 'm'),
        'fetchJson',
        30_000,
      ],
      ['getThreads', h => h.getThreads('p'), 'fetchJson', 5 * 60_000],
      [
        'destroyProject',
        h => h.destroyProject('p'),
        'fetchNothing',
        5 * 60_000,
      ],
      [
        'sendGlobalMessage',
        h => h.sendGlobalMessage('p', 'u', 'hi'),
        'fetchJson',
        30_000,
      ],
      [
        'getGlobalMessages',
        h => h.getGlobalMessages('p', 10, '1'),
        'fetchJson',
        30_000,
      ],
      [
        'getGlobalMessage',
        h => h.getGlobalMessage('p', 'm'),
        'fetchJson',
        30_000,
      ],
      [
        'sendComment',
        h => h.sendComment('p', 't', 'u', 'hi'),
        'fetchJson',
        30_000,
      ],
      [
        'resolveThread',
        h => h.resolveThread('p', 't', 'u'),
        'fetchNothing',
        30_000,
      ],
      ['reopenThread', h => h.reopenThread('p', 't'), 'fetchNothing', 30_000],
      ['deleteThread', h => h.deleteThread('p', 't'), 'fetchNothing', 30_000],
      [
        'editMessage',
        h => h.editMessage('p', 't', 'm', 'u', 'hi'),
        'fetchNothing',
        30_000,
      ],
      [
        'editGlobalMessage',
        h => h.editGlobalMessage('p', 'm', 'u', 'hi'),
        'fetchNothing',
        30_000,
      ],
      [
        'deleteMessage',
        h => h.deleteMessage('p', 't', 'm'),
        'fetchNothing',
        30_000,
      ],
      [
        'deleteUserMessage',
        h => h.deleteUserMessage('p', 't', 'u', 'm'),
        'fetchNothing',
        30_000,
      ],
      [
        'deleteGlobalMessage',
        h => h.deleteGlobalMessage('p', 'm'),
        'fetchNothing',
        30_000,
      ],
      [
        'getResolvedThreadIds',
        h => h.getResolvedThreadIds('p'),
        'fetchJson',
        30_000,
      ],
      [
        'duplicateCommentThreads',
        h => h.duplicateCommentThreads('p', ['t1']),
        'fetchJson',
        5 * 60_000,
      ],
      [
        'generateThreadData',
        h => h.generateThreadData('p', ['t1']),
        'fetchJson',
        5 * 60_000,
      ],
      [
        'cloneCommentThreads',
        h => h.cloneCommentThreads('p1', 'p2'),
        'fetchNothing',
        5 * 60_000,
      ],
    ]

    for (const [name, invoke, method, expectedMs] of cases) {
      it(`gives up on ${name} when chat accepts the request but never answers`, async function (ctx) {
        const deadline = new AbortController()
        const timeout = vi
          .spyOn(AbortSignal, 'timeout')
          .mockReturnValue(deadline.signal)
        const stub = ctx.FetchUtils[method]
        stub.callsFake((_url, { signal } = {}) => {
          return new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(signal.reason))
          })
        })
        try {
          const result = invoke(ctx.ChatApiHandler.promises).catch(err => err)
          await vi.waitFor(() => {
            expect(stub.calledOnce).to.equal(true)
          })
          deadline.abort(new Error('request timed out'))
          const stopped = await Promise.race([
            result,
            new Promise(resolve => setImmediate(resolve, 'still waiting')),
          ])
          expect(stopped).to.equal(deadline.signal.reason)
          expect(timeout).toHaveBeenCalledExactlyOnceWith(expectedMs)
        } finally {
          timeout.mockRestore()
        }
      })
    }
  })
})
