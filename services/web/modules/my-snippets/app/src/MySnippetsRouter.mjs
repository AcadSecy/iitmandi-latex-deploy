import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import MySnippetsController from './MySnippetsController.mjs'

// saving, renaming and deleting snippets, per user
const changeRateLimiter = new RateLimiter('my-snippets-change', {
  points: 60,
  duration: 60,
})

let applied = false

export default {
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init my snippets module')

    // The web router checks the CSRF token of every POST, PUT and DELETE.
    const change = [
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(changeRateLimiter),
    ]
    webRouter.get(
      '/user/snippets',
      AuthenticationController.requireLogin(),
      MySnippetsController.listSnippets
    )
    webRouter.post(
      '/user/snippets',
      ...change,
      MySnippetsController.createSnippet
    )
    webRouter.put(
      '/user/snippets/:snippetId',
      ...change,
      MySnippetsController.updateSnippet
    )
    webRouter.delete(
      '/user/snippets/:snippetId',
      ...change,
      MySnippetsController.deleteSnippet
    )
  },
}
