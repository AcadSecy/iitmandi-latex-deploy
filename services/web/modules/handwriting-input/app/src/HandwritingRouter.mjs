import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import AsyncLocalStorage from '../../../../app/src/infrastructure/AsyncLocalStorage.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import HandwritingController from './HandwritingController.mjs'

// The panel asks after each pause in the writing, at most every 0.6 s
const recognizeLimiter = new RateLimiter('handwriting-recognize', {
  points: 100,
  duration: 60,
})

let applied = false

export default {
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init handwriting input module')

    webRouter.post(
      '/project/:Project_id/handwriting/recognize',
      AuthenticationController.requireLogin(),
      AsyncLocalStorage.middleware,
      RateLimiterMiddleware.rateLimit(recognizeLimiter),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      HandwritingController.receiveInk,
      HandwritingController.recognize
    )
  },
}
