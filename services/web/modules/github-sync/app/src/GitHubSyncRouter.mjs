import logger from '@overleaf/logger'

import GitHubSyncController from './GitHubSyncController.mjs'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'

// Per user. Each of these calls GitHub with the user's token many times, or
// writes a repository archive to disk, so one account cannot run them
// back to back without limit.
const rateLimiters = {
  link: new RateLimiter('github-sync-link', { points: 20, duration: 60 * 60 }),
  import: new RateLimiter('github-sync-import', { points: 10, duration: 60 * 60 }),
  export: new RateLimiter('github-sync-export', { points: 5, duration: 60 * 60 }),
  merge: new RateLimiter('github-sync-merge', { points: 60, duration: 60 * 60 }),
}

export default {
  rateLimiters,
  apply(webRouter) {
    logger.debug({}, 'Init github-sync router')
    // start the GitHub OAuth flow by redirecting to GitHub authorization page
    webRouter.get(
      '/user/github-sync/oauth2',
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(rateLimiters.link),
      GitHubSyncController.oauth2
    )

    // callback for GitHub OAuth flow
    webRouter.get(
      '/user/github-sync/oauth2/callback',
      AuthenticationController.requireLogin(),
      GitHubSyncController.oauth2Callback
    )

    // unlink GitHub account
    webRouter.post(
      '/user/github-sync/unlink',
      AuthenticationController.requireLogin(),
      GitHubSyncController.unlink
    )

    // get user git connection status
    webRouter.get(
      '/user/github-sync/status',
      AuthenticationController.requireLogin(),
      GitHubSyncController.getConnectionStatus
    )

    // get git user name and user's organizations
    webRouter.get(
      '/user/github-sync/orgs',
      AuthenticationController.requireLogin(),
      GitHubSyncController.getUserAndOrgs
    )

    // list user's repos
    webRouter.get(
      '/user/github-sync/repos',
      AuthenticationController.requireLogin(),
      GitHubSyncController.listUserRepos
    )

    // create a new project from git server repo
    webRouter.post(
      '/project/new/github-sync',
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(rateLimiters.import),
      GitHubSyncController.importRepo
    )

    // export project to git server
    webRouter.post(
      '/project/:project_id/github-sync/export',
      AuthenticationController.requireLogin(),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      RateLimiterMiddleware.rateLimit(rateLimiters.export),
      GitHubSyncController.exportProject
    )

    // get project sync state
    webRouter.get(
      '/project/:project_id/github-sync/state',
      AuthenticationController.requireLogin(),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      GitHubSyncController.getProjectState
    )

    // get overview of the coming merge:
    // merge state (clean or diverged), unmerged commits, is OL version changed?
    webRouter.get(
      '/project/:project_id/github-sync/merge/overview',
      AuthenticationController.requireLogin(),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      GitHubSyncController.getMergeOverview
    )

    // merge OL project with Git server repo
    webRouter.post(
      '/project/:project_id/github-sync/merge',
      AuthenticationController.requireLogin(),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      RateLimiterMiddleware.rateLimit(rateLimiters.merge),
      GitHubSyncController.gitMerge
    )

    // unlink Git repo from Git server
    webRouter.delete(
      '/project/:project_id/github-sync',
      AuthenticationController.requireLogin(),
      AuthorizationMiddleware.ensureUserCanWriteProjectContent,
      GitHubSyncController.unlinkRepo
    )
  },
}
