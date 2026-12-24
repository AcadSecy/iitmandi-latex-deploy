import { createHash } from 'crypto'
import { Readable } from 'stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UpdateMerger from '../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs'
import api from '../../app/src/GitHubApiClient.mjs'
import { doGitMerge, generateBranchName } from '../../app/src/GitMerge.mjs'
import { GitConflictError } from '../../app/src/GitSyncErrors.mjs'
import HistoryManager from '../../app/src/HistoryManager.mjs'
import SyncStateManager from '../../app/src/SyncStateManager.mjs'
import TokenManager from '../../app/src/TokenManager.mjs'

vi.mock('@overleaf/settings', () => ({ default: { appName: 'Test LaTeX' } }))
vi.mock('../../../../app/src/infrastructure/mongodb.mjs', () => ({ ObjectId: String }))
vi.mock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
  default: {
    withTimeout: () => ({
      promises: { runWithLock: (namespace, id, runner) => runner() },
    }),
  },
}))
vi.mock('../../../../app/src/Features/Project/ProjectEntityHandler.mjs', () => ({
  default: {},
}))
vi.mock('../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs', () => ({
  default: { promises: { mergeUpdate: vi.fn(), deleteUpdate: vi.fn() } },
}))
vi.mock('../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs', () => ({
  default: { promises: { flushProjectToMongo: vi.fn() } },
}))
vi.mock('../../app/src/GitHubApiClient.mjs', () => ({
  default: {
    maxConcurrency: 2,
    getBranchHead: vi.fn(),
    uploadBlob: vi.fn(),
    getCommitTree: vi.fn(),
    createTree: vi.fn(),
    createCommit: vi.fn(),
    updateBranch: vi.fn(),
    createBranch: vi.fn(),
    mergeBranch: vi.fn(),
    deleteBranch: vi.fn(),
    listBlobsAtCommit: vi.fn(),
    getBlobStream: vi.fn(),
  },
}))
vi.mock('../../app/src/HistoryManager.mjs', () => ({
  default: {
    latestVersion: vi.fn(),
    getProjectFileTreeDiff: vi.fn(),
    getPathsAtVersion: vi.fn(),
    getProjectFileBuffer: vi.fn(),
    getProjectSnapshot: vi.fn(),
  },
}))
vi.mock('../../app/src/SyncStateManager.mjs', () => ({
  default: { getProjectState: vi.fn(), updateProjectState: vi.fn() },
}))
vi.mock('../../app/src/TokenManager.mjs', () => ({
  default: { getProjectToken: vi.fn() },
}))

const BRANCH_NAME = /^overleaf-\d{4}-\d{2}-\d{2}-\d{6}-[0-9a-f]{6}$/

describe('conflict branch names', function () {
  it('are distinct for two conflicts in the same second', function () {
    const now = new Date(2026, 11, 12, 9, 5, 7)
    const first = generateBranchName(now)
    const second = generateBranchName(now)

    expect(first).toMatch(BRANCH_NAME)
    expect(first.startsWith('overleaf-2026-12-12-090507-')).toBe(true)
    expect(second).not.toBe(first)
  })
})

describe('clean sync when the default branch moves during the push', function () {
  beforeEach(function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'last-sync',
      lastSyncVersion: 10,
    })
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    // read at the start of the sync, then after the files from GitHub are in
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12)
    api.listBlobsAtCommit.mockResolvedValue([{ path: 'main.tex', sha: 'last-sync-blob' }])
    // the head is still the last sync when it is read, so a fast-forward is tried
    api.getBranchHead.mockResolvedValue('last-sync')
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    HistoryManager.getProjectFileBuffer.mockResolvedValue('bWFpbg==')
    api.uploadBlob.mockResolvedValue('editor-blob')
    api.getCommitTree.mockResolvedValue('last-sync-tree')
    api.createTree.mockResolvedValue('editor-tree')
    api.createCommit.mockResolvedValue('editor-commit')
    // someone pushed in between: GitHub refuses the fast-forward
    api.updateBranch.mockRejectedValue(
      new GitConflictError('The branch has moved', { status: 409 })
    )
    api.createBranch.mockResolvedValue({})
    HistoryManager.getProjectSnapshot.mockImplementation(async (project, version) => ({
      'main.tex': { data: { hash: version === 11 ? 'editor-blob' : 'merged-blob' } },
    }))
  })

  it('merges on GitHub instead of failing or forcing', async function () {
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.listBlobsAtCommit.mockImplementation(async (token, repo, commit) => [
      { path: 'main.tex', sha: commit === 'merge-commit' ? 'merged-blob' : 'last-sync-blob' },
    ])
    api.getBlobStream.mockResolvedValue('merged-stream')

    const result = await doGitMerge('editor', 'project', 'Editor: add comment', false)

    expect(api.updateBranch).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      'main',
      'editor-commit'
    )
    const [, , tempBranch, head] = api.createBranch.mock.calls[0]
    expect(tempBranch).toMatch(BRANCH_NAME)
    expect(head).toBe('editor-commit')
    expect(api.mergeBranch).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      'main',
      tempBranch
    )
    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/main.tex',
      'merged-stream',
      'github',
      'main'
    )
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith('project', {
      lastSyncVersion: 12,
      lastSyncCommit: 'merge-commit',
    })
    expect(result).to.deep.equal({
      mergeStatus: 'clean',
      repoFullName: 'fixture/repo',
      unmergedBranchName: null,
    })
  })

  it('leaves the editor text alone and names a branch when the merge conflicts', async function () {
    api.mergeBranch.mockRejectedValue(new GitConflictError('Git conflict', { status: 409 }))

    const result = await doGitMerge('editor', 'project', 'Editor: add comment', false)

    expect(result.mergeStatus).toBe('conflict')
    expect(result.unmergedBranchName).toMatch(BRANCH_NAME)
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith('project', {
      mergeStatus: 'conflict',
      lastSyncCommit: 'last-sync',
      unmergedBranchName: result.unmergedBranchName,
      unmergedBranchHead: 'editor-commit',
      conflictVersion: 11,
    })
  })
})

// Everything but GitHub's side and the history service is real here: `project`
// holds the files of each version, `commits` those of each commit.
describe('changes that people make while a sync runs', function () {
  const hash = text =>
    createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0${text}`).digest('hex')
  let project, commits, blobs, state

  const setVersions = versions => {
    project = versions
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValueOnce(11).mockResolvedValue(12)
  }

  beforeEach(function () {
    vi.clearAllMocks()
    commits = { 'last-sync': { 'main.tex': 'one\n' }, github: { 'main.tex': 'one\ntwo\n' } }
    blobs = {}
    state = {
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'last-sync',
      lastSyncVersion: 11,
    }
    SyncStateManager.getProjectState.mockImplementation(async () => ({ ...state }))
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    api.getBranchHead.mockResolvedValue('github')
    api.listBlobsAtCommit.mockImplementation(async (token, repo, commit) =>
      Object.entries(commits[commit]).map(([path, text]) => ({ path, sha: hash(text) }))
    )
    api.getBlobStream.mockImplementation(async (token, repo, commit, path) =>
      Readable.from([Buffer.from(commits[commit][path])])
    )
    api.uploadBlob.mockImplementation(async (token, repo, base64) => {
      const text = Buffer.from(base64, 'base64').toString()
      blobs[hash(text)] = text
      return hash(text)
    })
    HistoryManager.getProjectSnapshot.mockImplementation(async (id, version) =>
      Object.fromEntries(
        Object.entries(project[version]).map(([path, text]) => [path, { data: { hash: hash(text) } }])
      )
    )
    HistoryManager.getProjectFileBuffer.mockImplementation(async (id, version, path) =>
      Buffer.from(project[version][path]).toString('base64')
    )
  })

  const sync = () => doGitMerge('editor', 'project', 'message', false)
  const savedState = () => SyncStateManager.updateProjectState.mock.calls[0][1]

  it('gives the text that the sync started from, so that new words can stay', async function () {
    setVersions({ 11: { 'main.tex': 'one\n' }, 12: { 'main.tex': 'one\ntwo\n' } })
    await sync()
    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor', 'project', '/main.tex', expect.anything(), 'github', 'one\n'
    )
    expect(savedState()).toEqual({ lastSyncVersion: 12, lastSyncCommit: 'github' })
  })

  it('keeps the older version when words were typed, so the next sync sends them', async function () {
    setVersions({ 11: { 'main.tex': 'one\n' }, 12: { 'main.tex': 'typed one\ntwo\n' } })
    await sync()
    expect(savedState()).toEqual({ lastSyncVersion: 11, lastSyncCommit: 'github' })
  })

  it('leaves a file alone that was added after the sync started', async function () {
    setVersions({ 11: { 'main.tex': 'one\n' }, 12: { 'main.tex': 'one\ntwo\n', 'new.tex': 'new' } })
    await sync()
    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({ lastSyncVersion: 11, lastSyncCommit: 'github' })
  })

  it('does not take Windows line ends for a change by somebody else', async function () {
    commits.github = { 'main.tex': 'one\r\ntwo\r\n' }
    setVersions({ 11: { 'main.tex': 'one\n' }, 12: { 'main.tex': 'one\ntwo\n' } })
    await sync()
    expect(savedState()).toEqual({ lastSyncVersion: 12, lastSyncCommit: 'github' })
  })

  it('sends only what the commit does not hold yet', async function () {
    // the last sync brought two and removed old.tex, while somebody typed
    commits = { github: { 'main.tex': 'one\ntwo\n', 'other.tex': 'x' } }
    state = { ...state, lastSyncCommit: 'github', lastSyncVersion: 9 }
    setVersions({
      9: { 'main.tex': 'one\n', 'old.tex': 'old', 'other.tex': 'x' },
      11: { 'main.tex': 'one\ntwo\n', 'other.tex': 'typed x' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
      { pathname: 'old.tex', operation: 'removed' },
      { pathname: 'other.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: Object.keys(project[9]) })
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockResolvedValue('new-commit')
    api.updateBranch.mockReset()
    api.updateBranch.mockResolvedValue({})
    commits['new-commit'] = project[11]
    await sync()
    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token', 'fixture/repo', [{ path: 'other.tex', sha: hash('typed x') }], 'tree'
    )
    expect(savedState()).toEqual({ lastSyncVersion: 11, lastSyncCommit: 'new-commit' })
  })
})
