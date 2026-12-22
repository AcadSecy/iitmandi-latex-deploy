import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { boolFromEnv } from '../../../utils.mjs'
import PermissionsManager from '../../../../../app/src/Features/Authorization/PermissionsManager.mjs'
import OIDCAuthenticationController from './OIDCAuthenticationController.mjs'
import { Strategy as OIDCStrategy } from 'passport-openidconnect'

const PROVIDER_TIMEOUT_MS = 10000

function isJsonObject(body) {
  try {
    const value = JSON.parse(body)
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  } catch {
    return false
  }
}

const OIDCModuleManager = {
  initSettings() {
    let providerId = process.env.OVERLEAF_OIDC_PROVIDER_ID || 'oidc'
    Settings.oidc = {
      enable: true,
      providerId: providerId,
      identityServiceName:
        process.env.OVERLEAF_OIDC_IDENTITY_SERVICE_NAME ||
        `Log in with ${Settings.oauthProviders[providerId].name}`,
      attUserId: process.env.OVERLEAF_OIDC_USER_ID_FIELD || 'id',
      attAdmin: process.env.OVERLEAF_OIDC_IS_ADMIN_FIELD,
      valAdmin: process.env.OVERLEAF_OIDC_IS_ADMIN_FIELD_VALUE,
      requireHostedDomain: Boolean(process.env.OVERLEAF_OIDC_HOSTED_DOMAIN),
      // The login page goes on to the provider by itself
      autoLogin: boolFromEnv(process.env.OVERLEAF_OIDC_AUTO_LOGIN) ?? false,
      updateUserDetailsOnLogin: boolFromEnv(
        process.env.OVERLEAF_OIDC_UPDATE_USER_DETAILS_ON_LOGIN
      ),
      allowedOIDCEmailDomains:
        process.env.OVERLEAF_OIDC_ALLOWED_EMAIL_DOMAINS === undefined
          ? null
          : process.env.OVERLEAF_OIDC_ALLOWED_EMAIL_DOMAINS.split(',')
              .map(s => s.trim().toLowerCase())
              .filter(Boolean),
    }
  },
  passportSetup(passport, callback) {
    const oidcOptions = {
      issuer: process.env.OVERLEAF_OIDC_ISSUER,
      authorizationURL: process.env.OVERLEAF_OIDC_AUTHORIZATION_URL,
      tokenURL: process.env.OVERLEAF_OIDC_TOKEN_URL,
      userInfoURL: process.env.OVERLEAF_OIDC_USER_INFO_URL,
      clientID: process.env.OVERLEAF_OIDC_CLIENT_ID,
      clientSecret: process.env.OVERLEAF_OIDC_CLIENT_SECRET,
      callbackURL: `${Settings.siteUrl.replace(/\/+$/, '')}/oidc/login/callback`,
      // The strategy adds "openid" itself
      scope: process.env.OVERLEAF_OIDC_SCOPE || 'profile email',
      // "fragment" keeps the provider's answer away from a proxy that refuses it
      responseMode: process.env.OVERLEAF_OIDC_RESPONSE_MODE || undefined,
      prompt: process.env.OVERLEAF_OIDC_PROMPT || undefined,
      nonce: true,
      passReqToCallback: true,
    }
    try {
      const strategy = new OIDCStrategy(
        oidcOptions,
        OIDCAuthenticationController.doPassportLogin
      )
      // Google's account chooser: "*" offers only Workspace accounts. Only
      // a hint, so OIDCIdentity checks the answer.
      const hostedDomain = process.env.OVERLEAF_OIDC_HOSTED_DOMAIN
      if (hostedDomain) {
        strategy.authorizationParams = () => ({ hd: hostedDomain })
      }
      // What the library has no option for. "this" is Passport's copy of the
      // strategy for one request, so nothing here outlives it.
      const responseType = process.env.OVERLEAF_OIDC_RESPONSE_TYPE
      const authenticate = strategy.authenticate
      strategy.authenticate = function (req, options) {
        const redirect = this.redirect
        this.redirect = (url, status) => {
          const request = new URL(url)
          // Google answers "code" in the query whatever response_mode says.
          // With "code id_token" the answer is always in the fragment; the
          // callback page passes on only the code.
          if (responseType) {
            request.searchParams.set('response_type', responseType)
          }
          // No account chooser for someone with one signed-in account
          if (options?.quick) request.searchParams.delete('prompt')
          return redirect.call(this, request.href, status)
        }
        return authenticate.call(this, req, options)
      }
      // The library never gives up on a provider that does not answer
      const executeRequest = strategy._oauth2._executeRequest
      strategy._oauth2._executeRequest = function (
        lib,
        options,
        body,
        callback
      ) {
        const signal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS)
        return executeRequest.call(
          this,
          lib,
          { ...options, signal },
          body,
          callback
        )
      }
      // The library throws outside any handler when user info is not JSON, for
      // example a proxy's error page
      const get = strategy._oauth2.get
      strategy._oauth2.get = function (url, accessToken, callback) {
        return get.call(this, url, accessToken, (err, body, response) => {
          if (!err && !isJsonObject(body)) {
            return callback(new Error('user info is not a JSON object'))
          }
          callback(err, body, response)
        })
      }
      passport.use(strategy)
      callback(null)
    } catch (error) {
      callback(error)
    }
  },
  initPolicy() {
    try {
      PermissionsManager.registerCapability('change-password', {
        default: true,
      })
      PermissionsManager.registerCapability('use-ai', { default: false })
    } catch (error) {
      logger.info({}, error.message)
    }
    const oidcPolicyValidator = async ({ user, subscription }) => {
      // If user is not logged in, user.externalAuth is undefined,
      // in this case allow to change password if the user has a hashedPassword
      return (
        user.externalAuth === 'oidc' ||
        (user.externalAuth === undefined && !user.hashedPassword)
      )
    }
    try {
      PermissionsManager.registerPolicy(
        'oidcPolicy',
        { 'change-password': false },
        { validator: oidcPolicyValidator }
      )
    } catch (error) {
      logger.info({}, error.message)
    }
  },

  getGroupPolicyForUser(user, callback) {
    PermissionsManager.promises
      .getUserValidationStatus({
        user,
        groupPolicy: { oidcPolicy: true },
        subscription: null,
      })
      .then(userValidationMap => {
        let groupPolicy = Object.fromEntries(userValidationMap)
        callback(null, { groupPolicy })
      })
      .catch(error => {
        callback(error)
      })
  },
}

export default OIDCModuleManager
