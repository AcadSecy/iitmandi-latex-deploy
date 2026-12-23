import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import ReportProblemController from './ReportProblemController.mjs'

// Per account, or per address for people who are not logged in. Behind the
// Institute proxy they can all share one address, so this is not lower. It
// keeps the form from using up the day's mail, which invitations need too.
const reportRateLimiter = new RateLimiter('report-problem', {
  points: 20,
  duration: 60 * 60,
})

let applied = false

export default {
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init support module')

    AuthenticationController.addEndpointToLoginWhitelist('/report-problem')
    AuthenticationController.addEndpointToLoginWhitelist(
      '/report-problem/email'
    )
    webRouter.get('/report-problem', ReportProblemController.showReport)
    webRouter.post(
      '/report-problem',
      RateLimiterMiddleware.rateLimit(reportRateLimiter),
      ReportProblemController.submitReport
    )
    webRouter.get('/report-problem/email', ReportProblemController.sendReport)
    // The form posts, so that what people type stays out of the access logs
    webRouter.post('/report-problem/email', ReportProblemController.sendReport)

    // The footer shows on the login page too, so people who cannot log in
    // find the link. Footer links set in OVERLEAF_LEFT_FOOTER stay first.
    Settings.nav.left_footer = [
      ...(Settings.nav.left_footer || []),
      { text: 'report_a_problem', url: '/report-problem' },
    ]
  },
}
