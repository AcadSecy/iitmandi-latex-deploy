import { beforeEach, describe, expect, it, vi } from 'vitest'
import logger from '@overleaf/logger'
import HttpErrorHandler from '../../../../app/src/Features/Errors/HttpErrorHandler.mjs'
import api from '../../app/src/GitHubApiClient.mjs'
import Controller from '../../app/src/GitHubSyncController.mjs'
import GitHubSyncHandler from '../../app/src/GitHubSyncHandler.mjs'
import { NotFoundError } from '../../app/src/GitSyncErrors.mjs'
import TokenManager from '../../app/src/TokenManager.mjs'
import MockResponse from '../../../../test/unit/src/helpers/MockResponse.mjs'

vi.mock('@overleaf/settings', () => ({ default: {} }))
vi.mock('../../../../app/src/Features/Errors/HttpErrorHandler.mjs', () => ({
  default: { badRequest: vi.fn(), forbidden: vi.fn() },
}))
vi.mock(
  '../../../../app/src/Features/Authentication/SessionManager.mjs',
  () => ({
    default: { getLoggedInUserId: session => session.userId },
  })
)
vi.mock('../../app/src/GitHubSyncHandler.mjs', () => ({
  default: { importRepo: vi.fn(), exportProject: vi.fn() },
}))
vi.mock('../../app/src/GitMerge.mjs', () => ({ doGitMerge: vi.fn() }))
vi.mock('../../app/src/GitHubApiClient.mjs', () => ({
  default: {
    exchangeCodeForToken: vi.fn(),
    getOAuth2Url: vi.fn(
      () =>
        new URL(
          'https://github.com/login/oauth/authorize?client_id=mock-client-id'
        )
    ),
  },
}))
vi.mock('../../app/src/TokenManager.mjs', () => ({
  default: { saveUserToken: vi.fn(), removeUserToken: vi.fn() },
}))

describe('GitHubSyncController account connection', function () {
  beforeEach(function (ctx) {
    ctx.req = {
      session: { userId: 'student', githubSyncOAuthState: 'test-state' },
      query: { code: 'test-code', state: 'test-state' },
      i18n: { translate: key => key },
      csrfToken: () => 'session-csrf-token',
    }
    ctx.res = new MockResponse(vi)
    ctx.next = vi.fn()
  })

  it('rejects a failed OAuth exchange with a generic error', async function ({
    req,
    res,
    next,
  }) {
    api.exchangeCodeForToken.mockRejectedValue(
      new Error('private exchange response')
    )

    await Controller.oauth2Callback(req, res, next)

    expect(HttpErrorHandler.badRequest).toHaveBeenCalledWith(
      req,
      res,
      'Failed to obtain access token from Git server'
    )
    expect(logger.error).toHaveBeenCalledWith(
      { userId: 'student' },
      'Failed to obtain access token from Git server'
    )
    expect(next).not.toHaveBeenCalled()
    expect(TokenManager.saveUserToken).not.toHaveBeenCalled()
  })

  it('sends GitHub a random single-use state, not the CSRF token', async function ({
    req,
    res,
    next,
  }) {
    delete req.session.githubSyncOAuthState

    await Controller.oauth2(req, res, next)

    const state = new URL(res.redirectedTo).searchParams.get('state')
    expect(state).toMatch(/^[0-9a-f]{64}$/)
    expect(state).not.toBe('session-csrf-token')
    expect(req.session.githubSyncOAuthState).toBe(state)

    await Controller.oauth2(req, res, next)
    expect(req.session.githubSyncOAuthState).not.toBe(state)
  })

  it('rejects an invalid state before exchanging the code', async function ({
    req,
    res,
    next,
  }) {
    req.query.state = 'wrong-state'

    await Controller.oauth2Callback(req, res, next)

    expect(HttpErrorHandler.forbidden).toHaveBeenCalledWith(
      req,
      res,
      'Invalid OAuth state'
    )
    expect(api.exchangeCodeForToken).not.toHaveBeenCalled()
    expect(req.session.githubSyncOAuthState).toBeUndefined()
  })

  it('rejects a callback when no link was started in this session', async function ({
    req,
    res,
    next,
  }) {
    delete req.session.githubSyncOAuthState

    await Controller.oauth2Callback(req, res, next)

    expect(HttpErrorHandler.forbidden).toHaveBeenCalledWith(
      req,
      res,
      'Invalid OAuth state'
    )
    expect(api.exchangeCodeForToken).not.toHaveBeenCalled()
  })

  it('accepts a state only once', async function ({ req, res, next }) {
    api.exchangeCodeForToken.mockResolvedValue('mock-token')

    await Controller.oauth2Callback(req, res, next)
    expect(TokenManager.saveUserToken).toHaveBeenCalledTimes(1)

    await Controller.oauth2Callback(req, new MockResponse(vi), next)
    expect(HttpErrorHandler.forbidden).toHaveBeenCalledWith(
      req,
      expect.anything(),
      'Invalid OAuth state'
    )
    expect(api.exchangeCodeForToken).toHaveBeenCalledTimes(1)
    expect(TokenManager.saveUserToken).toHaveBeenCalledTimes(1)
  })

  it('refuses a callback without a code', async function ({ req, res, next }) {
    delete req.query.code

    await Controller.oauth2Callback(req, res, next)

    expect(HttpErrorHandler.badRequest).toHaveBeenCalledWith(
      req,
      res,
      'Failed to obtain access token from Git server'
    )
    expect(api.exchangeCodeForToken).not.toHaveBeenCalled()
  })

  it('saves a successful exchange against the authenticated user', async function ({
    req,
    res,
    next,
  }) {
    api.exchangeCodeForToken.mockResolvedValue('mock-token')

    await Controller.oauth2Callback(req, res, next)

    expect(TokenManager.saveUserToken).toHaveBeenCalledWith(
      'student',
      'mock-token'
    )
    expect(res.redirectedTo).to.equal(
      '/user/settings?oauth-complete=github#project-sync'
    )
  })

  it('returns a generic error when the local account could not be unlinked', async function ({
    req,
    res,
    next,
  }) {
    TokenManager.removeUserToken.mockRejectedValue(
      new Error('private database response')
    )

    await Controller.unlink(req, res, next)

    expect(res.statusCode).to.equal(500)
    expect(JSON.parse(res.body)).to.deep.equal({
      message: 'Failed to unlink GitHub account',
    })
    expect(logger.error).toHaveBeenCalledWith(
      { userId: 'student' },
      'Error removing user credentials'
    )
    expect(next).not.toHaveBeenCalled()
  })

  it('only unlinks the authenticated account', async function ({
    req,
    res,
    next,
  }) {
    req.body = { userId: 'another-student' }

    await Controller.unlink(req, res, next)

    expect(TokenManager.removeUserToken).toHaveBeenCalledWith('student')
    expect(res.statusCode).to.equal(200)
  })
})

describe('GitHubSyncController import', function () {
  beforeEach(function (ctx) {
    ctx.req = {
      session: { userId: 'student' },
      body: {
        name: 'Thesis',
        fullName: 'student-1/thesis.tex',
        defaultBranchName: 'main',
      },
    }
    ctx.res = new MockResponse(vi)
    ctx.next = vi.fn()
  })

  it('imports a well-formed repository for the signed-in user', async function ({
    req,
    res,
    next,
  }) {
    GitHubSyncHandler.importRepo.mockResolvedValue('project-id')

    await Controller.importRepo(req, res, next)

    expect(GitHubSyncHandler.importRepo).toHaveBeenCalledExactlyOnceWith(
      'student',
      'Thesis',
      'student-1/thesis.tex',
      'main'
    )
    expect(JSON.parse(res.body)).to.deep.equal({ projectId: 'project-id' })
  })

  it.for([
    ['a path in the repository name', { fullName: 'owner/repo/../../user' }],
    ['a parent directory as the name', { fullName: 'owner/..' }],
    ['no owner', { fullName: 'repo' }],
    ['a query string', { fullName: 'owner/repo?ref=x' }],
    ['an owner starting with a hyphen', { fullName: '-owner/repo' }],
    ['a branch with ..', { defaultBranchName: 'main..other' }],
    ['a branch with a space', { defaultBranchName: 'main branch' }],
    ['a branch starting with a hyphen', { defaultBranchName: '-main' }],
    ['a branch that is not a string', { defaultBranchName: ['main'] }],
    ['an empty project name', { name: ' ' }],
  ])(
    'refuses %s before calling GitHub',
    async function ([, body], { req, res, next }) {
      Object.assign(req.body, body)

      await Controller.importRepo(req, res, next)

      expect(res.statusCode).to.equal(400)
      expect(GitHubSyncHandler.importRepo).not.toHaveBeenCalled()
    }
  )

  it('accepts branch names with slashes and dots', async function ({
    req,
    res,
    next,
  }) {
    req.body.defaultBranchName = 'release/v1.2'
    GitHubSyncHandler.importRepo.mockResolvedValue('project-id')

    await Controller.importRepo(req, res, next)

    expect(res.statusCode).to.equal(200)
  })

  it('answers 404 for a repository the account cannot read', async function ({
    req,
    res,
    next,
  }) {
    GitHubSyncHandler.importRepo.mockRejectedValue(
      new NotFoundError('Not found', { status: 404 })
    )

    await Controller.importRepo(req, res, next)

    expect(res.statusCode).to.equal(404)
    expect(JSON.parse(res.body)).to.deep.equal({ message: 'Not found' })
  })

  it('hides the detail of an unexpected failure', async function ({
    req,
    res,
    next,
  }) {
    GitHubSyncHandler.importRepo.mockRejectedValue(
      new Error('ENOSPC: /var/lib/overleaf/tmp/dumpFolder/github_import_x')
    )

    await Controller.importRepo(req, res, next)

    expect(res.statusCode).to.equal(500)
    expect(JSON.parse(res.body)).to.deep.equal({
      message: 'Failed to import the repository',
    })
  })
})

describe('GitHubSyncController export', function () {
  beforeEach(function (ctx) {
    ctx.req = {
      session: { userId: 'student' },
      params: { project_id: 'project-1' },
      body: {
        name: 'thesis',
        description: 'Notes',
        isPublic: false,
        org: 'my-org',
      },
    }
    ctx.res = new MockResponse(vi)
    ctx.next = vi.fn()
  })

  it('forwards valid export options for a personal or organization repository', async function ({
    req,
    res,
    next,
  }) {
    GitHubSyncHandler.exportProject.mockResolvedValue()
    req.body.extra = 'ignored'

    await Controller.exportProject(req, res, next)

    expect(GitHubSyncHandler.exportProject).toHaveBeenCalledExactlyOnceWith(
      'student',
      'project-1',
      { name: 'thesis', description: 'Notes', isPublic: false, org: 'my-org' }
    )
    expect(res.statusCode).to.equal(200)
  })

  it('allows omitting optional export fields', async function ({
    req,
    res,
    next,
  }) {
    GitHubSyncHandler.exportProject.mockResolvedValue()
    req.body = { name: 'thesis' }

    await Controller.exportProject(req, res, next)

    expect(GitHubSyncHandler.exportProject).toHaveBeenCalledExactlyOnceWith(
      'student',
      'project-1',
      {
        name: 'thesis',
        description: undefined,
        isPublic: undefined,
        org: undefined,
      }
    )
    expect(res.statusCode).to.equal(200)
  })

  it.for([
    ['a relative path as org', { name: 'thesis', org: '../user/keys' }],
    ['a nested path as org', { name: 'thesis', org: 'org/../../repos' }],
    ['an org starting with a hyphen', { name: 'thesis', org: '-org' }],
    ['a non-string org', { name: 'thesis', org: ['org'] }],
    ['an empty repository name', { name: ' ' }],
    ['a non-string description', { name: 'thesis', description: 123 }],
    ['a non-boolean visibility', { name: 'thesis', isPublic: 'true' }],
    ['a missing body', null],
  ])(
    'answers 400 for %s before calling GitHub',
    async function ([, body], { req, res, next }) {
      req.body = body

      await Controller.exportProject(req, res, next)

      expect(res.statusCode).to.equal(400)
      expect(GitHubSyncHandler.exportProject).not.toHaveBeenCalled()
    }
  )
})
