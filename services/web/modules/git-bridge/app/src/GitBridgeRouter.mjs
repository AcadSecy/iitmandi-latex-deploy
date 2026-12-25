import crypto from 'node:crypto'
import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import GitBridgeController from './GitBridgeController.mjs'
import ensureTokenProjectAccess from './GitBridgeAuthMiddleware.mjs'
import GitBridgePATController from './GitBridgePATController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'

// Every check comes from the address of git-bridge, whoever runs git, so the
// limit is for each token: a pull or a push takes three or four checks.
const oauthTokenInfoRateLimiter = new RateLimiter('oauth-token-info', {
  points: 60,
  duration: 60,
})

// And one for everybody, against somebody who tries many made-up tokens
const allTokensRateLimiter = new RateLimiter('oauth-token-info-all', {
  points: 1200,
  duration: 60,
})

function tokenKey(req) {
  const header = (req.headers.authorization || '').trim()
  const [scheme, token = ''] = header.split(/\s+/, 2)
  const normalized = token ? `${scheme.toLowerCase()} ${token}` : scheme
  return `token:${crypto.createHash('sha256').update(normalized).digest('hex')}`
}

export default {
  apply(webRouter, privateApiRouter, publicApiRouter) {
    logger.debug({}, 'Init git-bridge router')

// Called by git-bridge served by web-api
    privateApiRouter.get('/api/v0/docs/:project_id',
      ensureTokenProjectAccess('read'),
      GitBridgeController.getDoc
    )
    privateApiRouter.get(
      '/api/v0/docs/:project_id/saved_vers',
      ensureTokenProjectAccess('read'),
      GitBridgeController.getSavedVers
    )
    privateApiRouter.get(
      '/api/v0/docs/:project_id/snapshots/:version',
      ensureTokenProjectAccess('read'),
      GitBridgeController.getSnapshot
    )
    privateApiRouter.post(
      '/api/v0/docs/:project_id/snapshots',
      ensureTokenProjectAccess('write'),
      GitBridgeController.postSnapshot
    )
// Called by git-bridge to validate a PAT, served by web
    publicApiRouter.get('/oauth/token/info',
      RateLimiterMiddleware.rateLimit(allTokensRateLimiter, {
        getUserId: () => 'all',
      }),
      RateLimiterMiddleware.rateLimit(oauthTokenInfoRateLimiter, {
        getUserId: tokenKey,
      }),
      GitBridgePATController.validatePersonalAccessToken
    )
    webRouter.get('/git-bridge/personal-access-tokens',
      AuthenticationController.requireLogin(),
      GitBridgePATController.getUserPersonalAccessTokens
    )
    webRouter.post('/git-bridge/personal-access-tokens',
      AuthenticationController.requireLogin(),
      GitBridgePATController.createPersonalAccessToken
    )
    webRouter.delete('/git-bridge/personal-access-tokens/:token_id',
      AuthenticationController.requireLogin(),
      GitBridgePATController.deletePersonalAccessToken
    )
  }
}
