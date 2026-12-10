import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  InvalidRequestError,
  setReqValidationModeForTests,
} from '@overleaf/validation-tools'
import MockResponse from '../helpers/MockResponse.mjs'

const modulePath =
  '../../../../app/src/Features/Spelling/SpellingController.mjs'

// A learned word belongs to the signed-in account: the controller takes the
// user from the session and nothing else, so a request cannot add a word to
// another person's dictionary or remove one from it.
describe('SpellingController', function () {
  beforeEach(async function (ctx) {
    ctx.LearnedWordsManager = {
      learnWord: vi.fn((userId, word, callback) => callback()),
      unlearnWord: vi.fn((userId, word, callback) => callback()),
    }
    vi.doMock(
      '../../../../app/src/Features/Spelling/LearnedWordsManager.mjs',
      () => ({ default: ctx.LearnedWordsManager })
    )
    ctx.SpellingController = (await import(modulePath)).default
    ctx.req = body => ({
      session: { user: { _id: 'signed-in-user' } },
      body,
      params: {},
      query: {},
    })
    ctx.res = new MockResponse(vi)
    ctx.next = vi.fn()
  })

  afterEach(function () {
    setReqValidationModeForTests(null)
  })

  for (const [action, manager] of [
    ['learn', 'learnWord'],
    ['unlearn', 'unlearnWord'],
  ]) {
    describe(action, function () {
      it("changes the signed-in user's dictionary", function (ctx) {
        ctx.SpellingController[action](
          ctx.req({ word: 'hyperplasmotron' }),
          ctx.res,
          ctx.next
        )

        expect(ctx.LearnedWordsManager[manager]).toHaveBeenCalledWith(
          'signed-in-user',
          'hyperplasmotron',
          expect.any(Function)
        )
        expect(ctx.res.statusCode).to.equal(204)
        expect(ctx.next).not.toHaveBeenCalled()
      })

      it('rejects a request that names another user', function (ctx) {
        setReqValidationModeForTests('enforce')
        expect(() =>
          ctx.SpellingController[action](
            ctx.req({ word: 'hyperplasmotron', user_id: 'someone-else' }),
            ctx.res,
            ctx.next
          )
        ).to.throw(InvalidRequestError)
        expect(ctx.LearnedWordsManager[manager]).not.toHaveBeenCalled()
      })

      it('ignores another user named in the request while validation only logs', function (ctx) {
        setReqValidationModeForTests('log')
        ctx.SpellingController[action](
          ctx.req({ word: 'hyperplasmotron', user_id: 'someone-else' }),
          ctx.res,
          ctx.next
        )

        expect(ctx.LearnedWordsManager[manager]).toHaveBeenCalledOnce()
        expect(ctx.LearnedWordsManager[manager]).toHaveBeenCalledWith(
          'signed-in-user',
          'hyperplasmotron',
          expect.any(Function)
        )
      })
    })
  }
})
