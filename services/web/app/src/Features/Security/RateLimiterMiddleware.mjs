import logger from '@overleaf/logger'
import SessionManager from '../Authentication/SessionManager.mjs'
import LoginRateLimiter from './LoginRateLimiter.mjs'
import settings from '@overleaf/settings'
import { getRawReqInput } from '../../infrastructure/Validation.mjs'

/**
 * Derive a rate-limiter key from the submitted `email` field when running
 * behind a shared proxy IP, or fall back to `req.ip`.
 */
export function loginEmailKey(req) {
  const rawEmail = req ? getRawReqInput(req).body?.email : undefined
  if (typeof rawEmail === 'string') {
    const email = rawEmail.trim().toLowerCase()
    if (email) {
      return `email:${email}`
    }
  }
  return req?.ip
}

/**
 * Return `rateLimit()` options for login-flow IP limiters when
 * `rateLimit.login.byEmail` is enabled.
 */
export function loginRateLimitOptions(
  byEmail = settings.rateLimit?.login?.byEmail
) {
  return byEmail ? { getUserId: loginEmailKey } : undefined
}

/**
 * Derive a rate-limiter key for the pages that set a password: the link the
 * person got by email, or the email address they entered.
 */
export function passwordPageKey(req) {
  const { body, query } = getRawReqInput(req)
  const isGet = req.method === 'GET'
  const rawToken = isGet
    ? (query?.passwordResetToken ?? req.session?.resetToken)
    : (body?.passwordResetToken ??
      query?.passwordResetToken ??
      req.session?.resetToken)
  if (typeof rawToken === 'string') {
    const token = rawToken.trim()
    if (token) {
      return `token:${token.slice(0, 64)}`
    }
  }
  return isGet ? req?.ip : loginEmailKey(req)
}

/**
 * Whether everyone reaches the app from one address, as behind the Institute
 * proxy. A limit for each address is then one limit for the whole campus.
 */
export function everyoneSharesOneAddress() {
  return Boolean(settings.rateLimit?.login?.byEmail)
}

/**
 * Return a rate limiting middleware
 *
 * Pass an array of opts.params to segment this based on parameters in the
 * request URL, e.g.:
 *
 *   app.get "/project/:project_id", RateLimiterMiddleware.rateLimit(
 *     rateLimiter, params: ["project_id"]
 *   )
 *
 * will rate limit each project_id separately.
 *
 * Unique clients are identified by user_id if logged in, and IP address if not.
 * The method label is used to identify this in our metrics.
 */
function rateLimit(rateLimiter, opts = {}) {
  const getUserId =
    opts.getUserId || (req => SessionManager.getLoggedInUserId(req.session))
  return function (req, res, next) {
    const clientId = opts.ipOnly ? req.ip : getUserId(req) || req.ip
    const method = clientId === req.ip ? 'ip' : 'userId'

    const smokeTestUserId = settings.smokeTest?.userId
    if (
      smokeTestUserId &&
      (clientId?.toString() === smokeTestUserId.toString() ||
        (!opts.ipOnly &&
          opts.getUserId &&
          SessionManager.getLoggedInUserId(req.session)?.toString() ===
            smokeTestUserId.toString()))
    ) {
      // ignore smoke test user
      return next()
    }

    let key = clientId
    if (!opts.ipOnly) {
      // rate limiting runs before validation; raw access is allowlisted
      const rawParams = getRawReqInput(req).params
      const params = (opts.params || []).map(p => rawParams?.[p])
      params.push(clientId)
      key = params.join(':')
    }

    rateLimiter
      .consume(key, 1, { method })
      .then(() => next())
      .catch(err => {
        if (err instanceof Error) {
          next(err)
        } else {
          res.status(429) // Too many requests
          res.write('Rate limit reached, please try again later')
          res.end()
        }
      })
  }
}

function loginRateLimitEmail(emailField = 'email') {
  return function (req, res, next) {
    const email = getRawReqInput(req).body[emailField]
    if (!email) {
      return next()
    }
    LoginRateLimiter.processLoginRequest(email, (err, isAllowed) => {
      if (err) {
        return next(err)
      }
      if (isAllowed) {
        next()
      } else {
        logger.warn({ email }, 'rate limit exceeded')
        res.status(429) // Too many requests
        res.json({
          message: {
            type: 'error',
            text: req.i18n.translate('too_many_login_requests_2_mins'),
            key: 'too-many-login-requests-2-mins',
          },
        })
      }
    })
  }
}

const RateLimiterMiddleware = {
  rateLimit,
  loginRateLimitEmail,
  loginEmailKey,
  loginRateLimitOptions,
  passwordPageKey,
  everyoneSharesOneAddress,
}

export default RateLimiterMiddleware
