import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import LandingPageController from './LandingPageController.mjs'

let applied = false

export default {
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init landing page module')

    // Only this exact address opens without a login. Module routes come before
    // the platform's own route for "/", which still answers people who are
    // logged in.
    AuthenticationController.addEndpointToLoginWhitelist('/')
    webRouter.get('/', LandingPageController.landingPage)
  },
}
