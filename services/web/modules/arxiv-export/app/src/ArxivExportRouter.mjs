import logger from '@overleaf/logger'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import ArxivExportController from './ArxivExportController.mjs'

// the same limit as the source ZIP download
const downloadRateLimiter = new RateLimiter('arxiv-zip-download', {
  points: 10,
  duration: 60,
})

let applied = false

export default {
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init arXiv export module')

    // Whoever may download the source ZIP may download this one: same checks.
    webRouter.get(
      '/project/:Project_id/download/arxiv',
      RateLimiterMiddleware.rateLimit(downloadRateLimiter, {
        params: ['Project_id'],
      }),
      AuthorizationMiddleware.ensureUserCanReadProject,
      ArxivExportController.download
    )
  },
}
