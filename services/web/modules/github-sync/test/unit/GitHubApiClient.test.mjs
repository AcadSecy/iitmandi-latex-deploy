import { expect, it, vi } from 'vitest'
import Settings from '@overleaf/settings'
import { fetchJson } from '@overleaf/fetch-utils'
import api from '../../app/src/GitHubApiClient.mjs'

vi.mock('@overleaf/settings', () => ({ default: {} }))
vi.mock('@overleaf/fetch-utils', () => ({ fetchJson: vi.fn() }))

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
