import crypto from 'node:crypto'
import { expressify } from '@overleaf/promise-utils'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import OError from '@overleaf/o-error'
import HttpErrorHandler from '../../../../app/src/Features/Errors/HttpErrorHandler.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import GitHubSyncHandler from './GitHubSyncHandler.mjs'
import TokenManager from './TokenManager.mjs'
import api from './GitHubApiClient.mjs'
import { doGitMerge } from './GitMerge.mjs'
import { InvalidTokenError, GitNotLinkedError, AlreadyExistsError } from './GitSyncErrors.mjs'

async function getConnectionStatus(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)

  try {
    const isConnected = await GitHubSyncHandler.getGitConnState(userId)
    res.json(isConnected)
  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info }, "failed to check user connection")
    return res.status(errStatus).json({ message: err.message })
  }
}

async function getProjectState(req, res) {
  const { project_id: projectId } = req.params
  const userId = SessionManager.getLoggedInUserId(req.session)

  try {
    const pss = await GitHubSyncHandler.getProjectState(userId, projectId)
    return res.json(pss)
  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info }, "failed get project sync state")
    return res.status(errStatus).json({ message: err.message })
  }
}

async function getUserAndOrgs(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const userAndOrgs = await GitHubSyncHandler.getUserAndOrgs(userId)
  res.json(userAndOrgs)
}
async function listUserRepos(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)

  try {
    const repos = await GitHubSyncHandler.listUserRepos(userId)
    res.json({ repos })

  } catch (err) {
    if (err instanceof InvalidTokenError) {
      return res.json(null)
    }
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ userId, info }, 'Failed to get repositories list')
    return res.status(errStatus).json({ message: err.message })
  }
}

async function getMergeOverview(req, res) {
  const { project_id: projectId } = req.params
  const userId = SessionManager.getLoggedInUserId(req.session)
  try {
    const commitsAndStatus = await GitHubSyncHandler.getMergeOverview(userId, projectId)
    res.json(commitsAndStatus)

  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info, projectId }, 'Error listing commits since last sync')
    return res.status(errStatus).json({ message: err.message })
  }
}

// GitHub's naming rules: an owner is up to 39 letters, digits and single
// hyphens; a repository name is up to 100 letters, digits, '.', '-' and '_'.
const GITHUB_OWNER_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/
const REPO_FULL_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/[A-Za-z0-9._-]{1,100}$/

function isRepoFullName(value) {
  return (
    typeof value === 'string' &&
    REPO_FULL_NAME.test(value) &&
    !/\/\.{1,2}$/.test(value)
  )
}

// A branch name git accepts (git check-ref-format), kept short
function isBranchName(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 255 &&
    // no control characters, space or ~ ^ : ? * [ \
    !/[\u0000-\u0020\u007f~^:?*[\\]/.test(value) &&
    !/^[-/.]|[/.]$|\.\.|\/\/|@\{|\.lock$|\/\./.test(value) &&
    value !== '@'
  )
}

// Statuses an import failure may report to the browser; anything else is 500
const IMPORT_ERROR_STATUSES = new Set([401, 403, 404, 413, 429])

// Import a GitHub repository as a new project
async function importRepo(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const { name, fullName, defaultBranchName } = req.body || {}

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    !isRepoFullName(fullName) ||
    !isBranchName(defaultBranchName)
  ) {
    return res.status(400).json({ message: 'Invalid repository' })
  }

  try {
    const projectId = await GitHubSyncHandler.importRepo(userId, name, fullName, defaultBranchName)
    res.json({ projectId })
  } catch (error) {
    // the status is in the error's info (OError), not on the error itself
    const status = OError.getFullInfo(error)?.status
    logger.error({ err: error, userId, status }, 'Failed to import git repository from server')
    if (IMPORT_ERROR_STATUSES.has(status)) {
      return res.status(status).json({ message: error.message })
    }
    res.status(500).json({ message: 'Failed to import the repository' })
  }
}

// Redirect user to Git server OAuth2 authorization URL.
// The state is a single-use random value kept in the session. It is not the
// session's CSRF token, which would otherwise travel to GitHub and back in
// URLs, and so into browser history and proxy logs.
async function oauth2(req, res) {
  const state = crypto.randomBytes(32).toString('hex')
  req.session.githubSyncOAuthState = state
  const oauth2Url = api.getOAuth2Url()
  oauth2Url.searchParams.append('state', state)
  res.redirect(oauth2Url.toString())
}

function consumeOAuthState(session, state) {
  const expected = session.githubSyncOAuthState
  delete session.githubSyncOAuthState
  if (typeof expected !== 'string' || typeof state !== 'string') return false
  const a = Buffer.from(expected)
  const b = Buffer.from(state)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

// callback
async function oauth2Callback(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const { code, state } = req.query

  if (!consumeOAuthState(req.session, state)) {
    HttpErrorHandler.forbidden(req, res, 'Invalid OAuth state')
    return
  }
  if (typeof code !== 'string' || !code) {
    HttpErrorHandler.badRequest(req, res, 'Failed to obtain access token from Git server')
    return
  }

  let token
  try {
    token = await api.exchangeCodeForToken(code)
    if (!token) {
      HttpErrorHandler.badRequest(req, res, 'Failed to obtain access token from Git server')
      return
    }
  } catch {
    logger.error({ userId }, 'Failed to obtain access token from Git server')
    HttpErrorHandler.badRequest(req, res, 'Failed to obtain access token from Git server')
    return
  }

  try {
    await TokenManager.saveUserToken(userId, token)
  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info, userId }, 'Error saving user token')
    HttpErrorHandler.handleErrorByStatusCode(req, res, err, errStatus)
    return
  }

  // Save success message in session to display on redirect
  req.session.projectSyncSuccessMessage =
    req.i18n.translate('github_successfully_linked_description')
  res.redirect('/user/settings?oauth-complete=github#project-sync')
}

// Unlink user's Git server account
async function unlink(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  try {
    await TokenManager.removeUserToken(userId)
  } catch {
    logger.error({ userId }, 'Error removing user credentials')
    return res.status(500).json({ message: 'Failed to unlink GitHub account' })
  }
  res.sendStatus(200)
}

// Export project to Git server
// Expected req.body:
//   name (string): repository name
//   description (string, optional): repository description
//   isPublic (boolean, optional): if true, the repository is public
//   org (string, optional): if provided, repository will be created under this organization

async function exportProject(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const { project_id: projectId } = req.params
  const body = req.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return res.status(400).json({ message: 'Invalid repository options' })
  }
  const { name, description, isPublic, org } = body
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 100 ||
    (description !== undefined && typeof description !== 'string') ||
    (isPublic !== undefined && typeof isPublic !== 'boolean') ||
    (org !== undefined &&
      (typeof org !== 'string' || !GITHUB_OWNER_NAME.test(org)))
  ) {
    return res.status(400).json({ message: 'Invalid repository options' })
  }

  try {
    await GitHubSyncHandler.exportProject(userId, projectId, {
      name,
      description,
      isPublic,
      org,
    })

  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info, projectId }, 'Error exporting project')
    let key = 'github_validation_check'
    if (err instanceof AlreadyExistsError) key = 'github_validation_name_exists'
    else if (errStatus === 401 || errStatus === 403) key = 'github_validation_check_auth'
    return res.status(errStatus).json({ key, message: err.message })
  }
  res.sendStatus(200)
}

async function gitMerge(req, res) {
  const { project_id: projectId } = req.params
  try {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const commitMessage =  req.body?.message || `Updates from ${Settings.appName}`
    const claimConflictIsResolved = req.body.claimConflictIsResolved

    const mergeResult = await doGitMerge(userId, projectId, commitMessage, claimConflictIsResolved)

    res.json(mergeResult)
  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info, projectId }, 'Error syncing project to GitHub')
    return res.status(errStatus).json({ message: err.message })
  }
}

// Unlink user's Git server account
async function unlinkRepo(req, res) {
  const { project_id: projectId } = req.params
  const userId = SessionManager.getLoggedInUserId(req.session)
  try {
    const ownerEmail = await GitHubSyncHandler.unlinkRepo(userId, projectId)
    if (ownerEmail) return res.status(403).json({ ownerEmail })
  } catch (err) {
    const info = OError.getFullInfo(err)
    const errStatus  = info?.status || 500
    logger.error(OError.getFullStack(err))
    logger.error({ info, projectId }, 'Error unlinking repo from project')
    return res.status(errStatus).json({ message: err.message })
  }
  res.sendStatus(200)
}
export default {
  getConnectionStatus: expressify(getConnectionStatus),
  getProjectState: expressify(getProjectState),
  oauth2: expressify(oauth2),
  unlink: expressify(unlink),
  getUserAndOrgs: expressify(getUserAndOrgs),
  oauth2Callback: expressify(oauth2Callback),
  listUserRepos: expressify(listUserRepos),
  importRepo: expressify(importRepo),
  exportProject: expressify(exportProject),
  getMergeOverview: expressify(getMergeOverview),
  gitMerge: expressify(gitMerge),
  unlinkRepo: expressify(unlinkRepo),
}
