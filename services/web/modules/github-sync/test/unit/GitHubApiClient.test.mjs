import { expect, it, vi } from 'vitest'
import Settings from '@overleaf/settings'
import { fetchJson } from '@overleaf/fetch-utils'
import api from '../../app/src/GitHubApiClient.mjs'
import {
  GitConflictError,
  ProviderRequestError,
  RateLimitError,
} from '../../app/src/GitSyncErrors.mjs'

vi.mock('@overleaf/settings', () => ({ default: {} }))
vi.mock('@overleaf/fetch-utils', () => {
  class RequestFailedError extends Error {
    constructor(status, body) {
      super('request failed')
      this.response = { status, headers: new Map() }
      this.body = body
    }
  }
  return { fetchJson: vi.fn(), RequestFailedError }
})

async function requestFailed(status, body) {
  const { RequestFailedError } = await import('@overleaf/fetch-utils')
  return new RequestFailedError(status, JSON.stringify(body))
}

it('allows only fast-forward branch updates', async function () {
  fetchJson.mockResolvedValue({})

  await api.updateBranch('mock-token', 'fixture/repo', 'main', 'commit-sha')

  expect(fetchJson).toHaveBeenCalledExactlyOnceWith(
    'https://api.github.com/repos/fixture/repo/git/refs/heads/main',
    expect.objectContaining({
      method: 'PATCH',
      json: { sha: 'commit-sha', force: false },
    })
  )
})

it('asks the OAuth token endpoint for a JSON reply', async function () {
  Settings.githubSync = {
    clientID: 'mock-client-id',
    clientSecret: 'mock-client-secret',
    callbackURL: 'http://localhost/user/github-sync/oauth2/callback',
  }
  fetchJson.mockResolvedValue({ access_token: 'mock-user-token' })

  const token = await api.exchangeCodeForToken('mock-code')

  expect(token).toBe('mock-user-token')
  expect(fetchJson).toHaveBeenCalledExactlyOnceWith(
    'https://github.com/login/oauth/access_token',
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Accept: 'application/json' }),
      json: {
        code: 'mock-code',
        client_id: 'mock-client-id',
        client_secret: 'mock-client-secret',
        redirect_uri: 'http://localhost/user/github-sync/oauth2/callback',
      },
    })
  )
})

it('reports a refused non-fast-forward update as a conflict, not a request failure', async function () {
  // what github.com answers to PATCH /git/refs with force: false after the branch moved
  fetchJson.mockRejectedValue(
    await requestFailed(422, { message: 'Update is not a fast forward' })
  )

  const error = await api
    .updateBranch('mock-token', 'fixture/repo', 'main', 'commit-sha')
    .catch(err => err)

  expect(error).toBeInstanceOf(GitConflictError)
  expect(error.info.status).toBe(409)
})

it('keeps other validation failures as request failures', async function () {
  fetchJson.mockRejectedValue(
    await requestFailed(422, { message: 'Reference does not exist' })
  )

  const error = await api
    .updateBranch('mock-token', 'fixture/repo', 'main', 'commit-sha')
    .catch(err => err)

  expect(error).toBeInstanceOf(ProviderRequestError)
  expect(error.info.status).toBe(422)
})

it('reports a merge conflict with a status', async function () {
  fetchJson.mockRejectedValue(
    await requestFailed(409, { message: 'Merge conflict' })
  )

  const error = await api
    .mergeBranch('mock-token', 'fixture/repo', 'main', 'overleaf-branch')
    .catch(err => err)

  expect(error).toBeInstanceOf(GitConflictError)
  expect(error.info.status).toBe(409)
})

it('reads the number of parallel requests from the environment as a number', async function () {
  vi.stubEnv('GITHUB_API_MAX_CONCURRENCY', '3')
  vi.resetModules()
  const { default: fresh } = await import('../../app/src/GitHubApiClient.mjs')
  vi.unstubAllEnvs()
  expect(fresh.maxConcurrency).toBe(3)
  expect(api.maxConcurrency).toBe(5)
})

it('takes a 429 for a rate limit when GitHub sends no headers about it', async function () {
  fetchJson.mockRejectedValue(
    await requestFailed(429, { message: 'Too many requests' })
  )
  const error = await api.getUser('mock-token').catch(err => err)
  expect(error).toBeInstanceOf(RateLimitError)
})

it('returns the changed files of a comparison', async function () {
  fetchJson.mockResolvedValue({ files: [{ filename: 'main.tex' }] })

  expect(
    await api.compareCommits('mock-token', 'fixture/repo', 'a', 'b')
  ).to.deep.equal([{ filename: 'main.tex' }])
})

it('refuses a truncated repository tree instead of hiding omitted files', async function () {
  fetchJson.mockResolvedValue({
    tree: [{ path: 'main.tex', sha: 'blob-sha', type: 'blob' }],
    truncated: true,
  })

  const error = await api
    .listBlobsAtCommit('mock-token', 'fixture/repo', 'commit-sha')
    .catch(err => err)

  expect(error).toBeInstanceOf(ProviderRequestError)
  expect(error.info.status).toBe(413)
})

it.each([
  ['null body', null],
  ['empty object', {}],
  ['non-array tree', { tree: 'not-an-array' }],
])(
  'refuses a malformed repository tree (%s) instead of returning an empty list',
  async function ([, body]) {
    fetchJson.mockResolvedValue(body)

    const error = await api
      .listBlobsAtCommit('mock-token', 'fixture/repo', 'commit-sha')
      .catch(err => err)

    expect(error).toBeInstanceOf(ProviderRequestError)
    expect(error.info.status).toBe(502)
  }
)

it('accepts an empty tree and preserves Hindi and long blob paths', async function () {
  fetchJson.mockResolvedValueOnce({ tree: [], truncated: false })
  expect(
    await api.listBlobsAtCommit('mock-token', 'fixture/repo', 'empty-sha')
  ).toEqual([])

  const longPath = `${'अ'.repeat(40)}/${'x'.repeat(200)}.tex`
  fetchJson.mockResolvedValueOnce({
    tree: [
      { path: 'sub', sha: 'tree-sha', type: 'tree' },
      { path: longPath, sha: 'blob-sha', type: 'blob' },
    ],
    truncated: false,
  })
  expect(
    await api.listBlobsAtCommit('mock-token', 'fixture/repo', 'commit-sha')
  ).toEqual([{ sha: 'blob-sha', path: longPath }])
})
