import logger from "@overleaf/logger"
import Settings from "@overleaf/settings"
import RegistrationPageController from './RegistrationPageController.mjs'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from "../../../../app/src/Features/Security/RateLimiterMiddleware.mjs"
import { RateLimiter } from "../../../../app/src/infrastructure/RateLimiter.mjs"

// Limit registration attempts to 5 per minute per address (or per email behind
// a shared campus proxy, with a campus-wide cap matching password reset)
const registrationRateLimiters = {
  postRegister: new RateLimiter('postRegister', {
    points: 5,
    duration: 60,
  }),
  sharedAddress: new RateLimiter('postRegisterSharedAddress', {
    points: 300,
    duration: 60,
  }),
}

export default {
  apply(webRouter) {
    logger.debug({}, 'Init Registration Page module')

    // remove default registration router if it exists
    webRouter.stack = webRouter.stack.filter(layer => {
      return !(layer.route && layer.route.path === '/register' && layer.route.methods.get)
    })

    const registerRateLimit = RateLimiterMiddleware.everyoneSharesOneAddress()
      ? [
          RateLimiterMiddleware.rateLimit(
            registrationRateLimiters.sharedAddress,
            { ipOnly: true }
          ),
          RateLimiterMiddleware.rateLimit(
            registrationRateLimiters.postRegister,
            { getUserId: RateLimiterMiddleware.loginEmailKey }
          ),
        ]
      : RateLimiterMiddleware.rateLimit(registrationRateLimiters.postRegister)

    webRouter.get('/register', RegistrationPageController.registrationPage)

    webRouter.post(
      '/register',
      registerRateLimit,
      RegistrationPageController.registerNewUser
    )
  }
}
