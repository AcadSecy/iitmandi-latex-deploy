import PasswordResetController from './PasswordResetController.mjs'
import AuthenticationController from '../Authentication/AuthenticationController.mjs'
import CaptchaMiddleware from '../../Features/Captcha/CaptchaMiddleware.mjs'
import { RateLimiter } from '../../infrastructure/RateLimiter.mjs'
import RateLimiterMiddleware from '../Security/RateLimiterMiddleware.mjs'

const rateLimiter = new RateLimiter('password_reset_rate_limit', {
  points: 6,
  duration: 60,
})

// For everyone together, when they all come from the address of one proxy.
const sharedAddressRateLimiter = new RateLimiter(
  'password_reset_shared_address',
  { points: 300, duration: 60 }
)

export default {
  apply(webRouter) {
    const byEmail = RateLimiterMiddleware.everyoneSharesOneAddress()
    // Reset requests take only an email address, never a reset token
    const requestRateLimit = byEmail
      ? [
          RateLimiterMiddleware.rateLimit(sharedAddressRateLimiter, {
            ipOnly: true,
          }),
          RateLimiterMiddleware.rateLimit(rateLimiter, {
            getUserId: RateLimiterMiddleware.loginEmailKey,
          }),
        ]
      : RateLimiterMiddleware.rateLimit(rateLimiter, { ipOnly: true })
    const setPasswordRateLimit = byEmail
      ? [
          RateLimiterMiddleware.rateLimit(sharedAddressRateLimiter, {
            ipOnly: true,
          }),
          RateLimiterMiddleware.rateLimit(rateLimiter, {
            getUserId: RateLimiterMiddleware.passwordPageKey,
          }),
        ]
      : RateLimiterMiddleware.rateLimit(rateLimiter, { ipOnly: true })

    webRouter.get(
      '/user/password/reset',
      PasswordResetController.renderRequestResetForm
    )
    webRouter.post(
      '/user/password/reset',
      requestRateLimit,
      CaptchaMiddleware.validateCaptcha('passwordReset'),
      PasswordResetController.requestReset
    )
    AuthenticationController.addEndpointToLoginWhitelist('/user/password/reset')

    webRouter.get(
      '/user/password/set',
      setPasswordRateLimit,
      PasswordResetController.renderSetPasswordForm
    )
    webRouter.post(
      '/user/password/set',
      setPasswordRateLimit,
      PasswordResetController.setNewUserPassword
    )
    AuthenticationController.addEndpointToLoginWhitelist('/user/password/set')

    webRouter.post(
      '/user/reconfirm',
      requestRateLimit,
      CaptchaMiddleware.validateCaptcha('passwordReset'),
      PasswordResetController.requestReset
    )
  },

  rateLimiter,
}
