import Path from 'node:path'
import logger from '@overleaf/logger'
import passport from 'passport'
import Settings from '@overleaf/settings'
import AuthenticationController from '../../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AsyncFormHelper from '../../../../../app/src/Features/Helpers/AsyncFormHelper.mjs'
import SessionManager from '../../../../../app/src/Features/Authentication/SessionManager.mjs'
import UserController from '../../../../../app/src/Features/User/UserController.mjs'
import ThirdPartyIdentityManager from '../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs'
import OIDCAuthenticationManager from './OIDCAuthenticationManager.mjs'
import { OIDCSignInRefusedError } from './OIDCErrors.mjs'

const CALLBACK_VIEW = Path.resolve(import.meta.dirname, '../views/callback')

function refuse(res, reason) {
  res.redirect(`/login?signin_error=${encodeURIComponent(reason)}`)
}

// The strategy has checked this token already
function idTokenClaims(idToken) {
  return JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString())
}

const OIDCAuthenticationController = {
  passportLogin(req, res, next) {
    // The strategy would take an answer here too and sign the person in
    // without the checks in the callback below, such as for suspension
    if (req.query.code != null || req.query.error != null) {
      return res.redirect('/oidc/login')
    }
    if (req.query.intent === 'link') {
      req.session.intent = 'link'
    } else {
      delete req.session.intent
    }
    // ?auto: the login page sent the browser here, nobody clicked
    const quick = req.query.auto !== undefined
    passport.authenticate('openidconnect', { quick })(req, res, next)
  },

  passportLoginCallback(req, res, next) {
    const { code, error, state } = req.query
    if (code == null && error == null) {
      // With OVERLEAF_OIDC_RESPONSE_TYPE=code id_token the answer is in the URL
      // fragment, which only the browser sees: this page sends on the code.
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Referrer-Policy', 'no-referrer')
      return res.render(CALLBACK_VIEW, { title: 'logging_in' })
    }
    if (
      [code, error, state].some(
        value => value != null && typeof value !== 'string'
      )
    ) {
      return refuse(res, 'failed')
    }
    const linking = req.session.intent === 'link'
    delete req.session.intent
    req.oidcLinking = linking

    passport.authenticate(
      'openidconnect',
      { keepSessionInfo: true },
      async function (err, user, info) {
        if (err || !user) {
          let reason = 'failed'
          if (err instanceof OIDCSignInRefusedError) {
            reason = err.reason
          } else if (!err && error === 'access_denied') {
            reason = 'cancelled'
          }
          // Never the error itself: it can hold the provider's whole answer
          logger.warn(
            {
              reason,
              errorName: err?.name,
              errorCode: err?.code ?? err?.oauthError?.code,
              detail: err ? undefined : info?.message,
            },
            'OIDC sign-in failed'
          )
          return linking && SessionManager.isUserLoggedIn(req.session)
            ? res.redirect('/user/settings')
            : refuse(res, reason)
        }
        if (linking) {
          return res.redirect('/user/settings')
        }
        // Only needed for a provider with a logout page
        if (process.env.OVERLEAF_OIDC_LOGOUT_URL) {
          req.session.idToken = info.idToken
        }
        user.externalAuth = 'oidc'
        AuthenticationController.setAuditInfo(req, { method: 'OIDC login' })
        try {
          await AuthenticationController.promises.finishLogin(user, req, res)
        } catch (err) {
          return next(err)
        }
      }
    )(req, res, next)
  },

  // passport-openidconnect picks the arguments by their number: keep all ten
  async doPassportLogin(
    req,
    issuer,
    uiProfile,
    idProfile,
    context,
    idToken,
    accessToken,
    refreshToken,
    params,
    done
  ) {
    let user
    try {
      // OpenID Connect Core 5.3.2: both answers must be about one person
      if (!uiProfile?.id || uiProfile.id !== idProfile.id) {
        throw new OIDCSignInRefusedError('failed')
      }
      // "hd" is documented for the id token, so look at both answers
      uiProfile._json = {
        ...uiProfile._json,
        hd: uiProfile._json?.hd ?? idTokenClaims(idToken).hd,
      }
      user = req.oidcLinking
        ? await OIDCAuthenticationController._doLink(req, uiProfile)
        : await OIDCAuthenticationController._doLogin(req, uiProfile)
    } catch (error) {
      return done(error)
    }
    return done(null, user, { idToken })
  },

  async _doLogin(req, profile) {
    const { fromKnownDevice } = AuthenticationController.getAuditInfo(req)
    return await OIDCAuthenticationManager.promises.findOrCreateUser(profile, {
      ipAddress: req.ip,
      info: { method: 'OIDC login', fromKnownDevice },
    })
  },

  async _doLink(req, profile) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    if (!userId) throw new OIDCSignInRefusedError('failed')
    await OIDCAuthenticationManager.promises.linkAccount(userId, profile, {
      ipAddress: req.ip,
      initiatorId: userId,
    })
    return true
  },

  async unlinkAccount(req, res, next) {
    const userId = req.user?._id
    if (!userId) return res.status(401).end()
    const providerId = req.body?.providerId
    if (typeof providerId !== 'string' || !providerId) {
      return res.status(400).end()
    }
    try {
      const auditLog = {
        ipAddress: req.ip,
        initiatorId: userId,
      }
      await ThirdPartyIdentityManager.promises.unlink(
        userId,
        providerId,
        auditLog
      )
      return res.status(204).end()
    } catch (error) {
      logger.error('Unexpected error in unlinkAccount')
      return next({ stack: error.stack, info: { userId: req.user?._id } })
    }
  },

  async passportLogout(req, res, next) {
    const logoutUrl = process.env.OVERLEAF_OIDC_LOGOUT_URL
    // Google has no logout page: end only this app's session
    if (!logoutUrl) return next()
    const idToken = req.session.idToken
    await UserController.doLogout(req)
    const url = new URL(logoutUrl)
    if (idToken) url.searchParams.set('id_token_hint', idToken)
    url.searchParams.set('post_logout_redirect_uri', Settings.siteUrl)
    AsyncFormHelper.redirect(req, res, url.href)
  },

  passportLogoutCallback(req, res, next) {
    const redirectUri = Settings.siteUrl
    res.redirect(redirectUri)
  },
}
export default OIDCAuthenticationController
