import { createHash } from 'crypto'
import { Readable } from 'stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import UpdateMerger from '../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs'
import api from '../../app/src/GitHubApiClient.mjs'
import { doGitMerge, generateBranchName } from '../../app/src/GitMerge.mjs'
import {
  GitConflictError,
  InvalidTokenError,
} from '../../app/src/GitSyncErrors.mjs'
import HistoryManager from '../../app/src/HistoryManager.mjs'
import SyncStateManager from '../../app/src/SyncStateManager.mjs'
import TokenManager from '../../app/src/TokenManager.mjs'

const lockState = vi.hoisted(() => ({ timeout: null }))
const lockWithTimeout = vi.hoisted(() =>
  vi.fn(timeout => {
    lockState.timeout = timeout
    return {
      promises: { runWithLock: (namespace, id, runner) => runner() },
    }
  })
)

vi.mock('@overleaf/settings', () => ({ default: { appName: 'Test LaTeX' } }))
vi.mock('../../../../app/src/infrastructure/mongodb.mjs', () => ({
  ObjectId: String,
}))
vi.mock('../../../../app/src/infrastructure/LockManager.mjs', () => ({
  default: { withTimeout: lockWithTimeout },
}))
vi.mock(
  '../../../../app/src/Features/Project/ProjectEntityHandler.mjs',
  () => ({
    default: {},
  })
)
vi.mock(
  '../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs',
  () => ({
    default: { promises: { mergeUpdate: vi.fn(), deleteUpdate: vi.fn() } },
  })
)
vi.mock(
  '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs',
  () => ({
    default: { promises: { flushProjectToMongo: vi.fn() } },
  })
)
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
    // read at the start of the sync, before applying updates, then after
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12)
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: 'last-sync-blob' },
    ])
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
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (project, version) => ({
        'main.tex': {
          data: { hash: version === 11 ? 'editor-blob' : 'merged-blob' },
        },
      })
    )
  })

  it('merges on GitHub instead of failing or forcing', async function () {
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.listBlobsAtCommit.mockImplementation(async (token, repo, commit) => [
      {
        path: 'main.tex',
        sha: commit === 'merge-commit' ? 'merged-blob' : 'last-sync-blob',
      },
    ])
    api.getBlobStream.mockResolvedValue('merged-stream')

    const result = await doGitMerge(
      'editor',
      'project',
      'Editor: add comment',
      false
    )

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
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        lastSyncVersion: 12,
        lastSyncCommit: 'merge-commit',
      }
    )
    expect(result).to.deep.equal({
      mergeStatus: 'clean',
      repoFullName: 'fixture/repo',
      unmergedBranchName: null,
    })
  })

  it('leaves the editor text alone and names a branch when the merge conflicts', async function () {
    api.mergeBranch.mockRejectedValue(
      new GitConflictError('Git conflict', { status: 409 })
    )

    const result = await doGitMerge(
      'editor',
      'project',
      'Editor: add comment',
      false
    )

    expect(result.mergeStatus).toBe('conflict')
    expect(result.unmergedBranchName).toMatch(BRANCH_NAME)
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'conflict',
        lastSyncCommit: 'last-sync',
        unmergedBranchName: result.unmergedBranchName,
        unmergedBranchHead: 'editor-commit',
        conflictVersion: 11,
      }
    )
  })
})

// Everything but GitHub's side and the history service is real here: `project`
// holds the files of each version, `commits` those of each commit.
describe('changes that people make while a sync runs', function () {
  const hash = text =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest('hex')
  let project, commits, blobs, state

  const setVersions = versions => {
    project = versions
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValueOnce(11).mockResolvedValue(12)
  }

  beforeEach(function () {
    vi.clearAllMocks()
    commits = {
      'last-sync': { 'main.tex': 'one\n' },
      github: { 'main.tex': 'one\ntwo\n' },
    }
    blobs = {}
    state = {
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'last-sync',
      lastSyncVersion: 11,
    }
    SyncStateManager.getProjectState.mockImplementation(async () => ({
      ...state,
    }))
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    api.getBranchHead.mockResolvedValue('github')
    api.listBlobsAtCommit.mockImplementation(async (token, repo, commit) =>
      Object.entries(commits[commit]).map(([path, text]) => ({
        path,
        sha: hash(text),
      }))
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
        Object.entries(project[version]).map(([path, text]) => [
          path,
          { data: { hash: hash(text) } },
        ])
      )
    )
    HistoryManager.getProjectFileBuffer.mockImplementation(
      async (id, version, path) =>
        Buffer.from(project[version][path]).toString('base64')
    )
  })

  const sync = () => doGitMerge('editor', 'project', 'message', false)
  const savedState = () => SyncStateManager.updateProjectState.mock.calls[0][1]

  it('gives the text that the sync started from, so that new words can stay', async function () {
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'one\ntwo\n' },
    })
    await sync()
    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/main.tex',
      expect.anything(),
      'github',
      'one\n'
    )
    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
  })

  it('keeps the older version when words were typed, so the next sync sends them', async function () {
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'typed one\ntwo\n' },
    })
    await sync()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('leaves a file alone that was added after the sync started', async function () {
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'one\ntwo\n', 'new.tex': 'new' },
    })
    await sync()
    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('does not take Windows line ends for a change by somebody else', async function () {
    commits.github = { 'main.tex': 'one\r\ntwo\r\n' }
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'one\ntwo\n' },
    })
    await sync()
    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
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
    HistoryManager.getPathsAtVersion.mockResolvedValue({
      paths: Object.keys(project[9]),
    })
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockResolvedValue('new-commit')
    api.updateBranch.mockReset()
    api.updateBranch.mockResolvedValue({})
    commits['new-commit'] = project[11]
    await sync()
    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      [{ path: 'other.tex', sha: hash('typed x') }],
      'tree'
    )
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'new-commit',
    })
  })

  it('passes an empty baseText when GitHub adds a file that may also be added locally', async function () {
    commits = {
      'last-sync': { 'main.tex': 'one\n' },
      github: { 'main.tex': 'one\n', 'new.tex': 'from gh\n' },
    }
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'one\n', 'new.tex': 'from ol\n' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(13)
    UpdateMerger.promises.mergeUpdate.mockImplementationOnce(
      async (user, id, path, stream, source, baseText) => {
        expect(baseText).toBe('')
        project[13] = { 'main.tex': 'one\n', 'new.tex': 'from gh\nfrom ol\n' }
      }
    )

    await sync()

    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/new.tex',
      expect.anything(),
      'github',
      ''
    )
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('keeps a file edited during the sync when GitHub deletes it', async function () {
    commits = {
      'last-sync': { 'main.tex': 'one\n', 'old.tex': 'old\n' },
      github: { 'main.tex': 'one\n' },
    }
    setVersions({
      11: { 'main.tex': 'one\n', 'old.tex': 'old\n' },
      12: { 'main.tex': 'one\n', 'old.tex': 'old edited\n' },
    })

    await sync()

    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('keeps a folder and skips a conflicting file when someone adds a file inside it during sync', async function () {
    commits = {
      'last-sync': { 'main.tex': 'one\n', 'part/old.tex': 'old\n' },
      github: { 'main.tex': 'one\n', part: 'file\n' },
    }
    setVersions({
      11: { 'main.tex': 'one\n', 'part/old.tex': 'old\n' },
      12: {
        'main.tex': 'one\n',
        'part/old.tex': 'old\n',
        'part/added.tex': 'added\n',
      },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(13)
    UpdateMerger.promises.deleteUpdate.mockImplementationOnce(async () => {
      project[13] = { 'main.tex': 'one\n', 'part/added.tex': 'added\n' }
    })

    await sync()

    expect(UpdateMerger.promises.deleteUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/part/old.tex',
      'github'
    )
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('keeps an edited file and skips a conflicting child path when GitHub turns it into a folder', async function () {
    commits = {
      'last-sync': { 'main.tex': 'one\n', part: 'old\n' },
      github: { 'main.tex': 'one\n', 'part/new.tex': 'new\n' },
    }
    setVersions({
      11: { 'main.tex': 'one\n', part: 'old\n' },
      12: { 'main.tex': 'one\n', part: 'edited\n' },
    })

    await sync()

    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('deletes the old file before creating a child path when the file was not edited', async function () {
    const order = []
    commits = {
      'last-sync': { 'main.tex': 'one\n', part: 'old\n' },
      github: { 'main.tex': 'one\n', 'part/new.tex': 'new\n' },
    }
    setVersions({
      11: { 'main.tex': 'one\n', part: 'old\n' },
      12: { 'main.tex': 'one\n', 'part/new.tex': 'new\n' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(11)
      .mockResolvedValueOnce(12)
    UpdateMerger.promises.deleteUpdate.mockImplementationOnce(async () => {
      order.push('delete')
    })
    UpdateMerger.promises.mergeUpdate.mockImplementationOnce(async () => {
      order.push('update')
    })

    await sync()

    expect(order).toEqual(['delete', 'update'])
    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
  })

  it('does not pass binary bytes as baseText when merging from a binary base snapshot', async function () {
    const binary = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff])
    commits = {
      'last-sync': { 'data.txt': 'bin' },
      github: { 'data.txt': 'plain text\n' },
    }
    setVersions({
      11: { 'data.txt': 'placeholder' },
      12: { 'data.txt': 'plain text\n' },
    })
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'data.txt': {
          data: {
            hash:
              version === 11
                ? createHash('sha1')
                    .update(`blob ${binary.length}\0`)
                    .update(binary)
                    .digest('hex')
                : hash('plain text\n'),
          },
        },
      })
    )
    HistoryManager.getProjectFileBuffer.mockResolvedValueOnce(
      binary.toString('base64')
    )

    await sync()

    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/data.txt',
      expect.anything(),
      'github',
      ''
    )
  })

  it('detects a local binary replacement even when the GitHub blob is empty', async function () {
    const binary = Buffer.from([0x00, 0x01, 0x02])
    const binHash = createHash('sha1')
      .update(`blob ${binary.length}\0`)
      .update(binary)
      .digest('hex')
    commits = {
      'last-sync': { 'data.txt': 'old\n' },
      github: { 'data.txt': '' },
    }
    setVersions({ 11: { 'data.txt': 'old\n' }, 12: { 'data.txt': '' } })
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'data.txt': {
          data: { hash: version === 11 ? hash('old\n') : binHash },
        },
      })
    )
    HistoryManager.getProjectFileBuffer.mockImplementation(
      async (id, version) =>
        version === 11
          ? Buffer.from('old\n').toString('base64')
          : binary.toString('base64')
    )

    await sync()

    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('skips GitHub paths that SafePath rejects instead of failing partway through updates', async function () {
    commits = {
      'last-sync': { 'main.tex': 'one\n' },
      github: {
        'main.tex': 'one\ntwo\n',
        'a*b.tex': 'bad',
        'f/ c.tex': 'bad2',
        '..': 'bad3',
      },
    }
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': 'one\ntwo\n' },
    })

    await sync()

    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/main.tex',
      expect.anything(),
      'github',
      'one\n'
    )
    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
  })

  it('handles Hindi file names and content with Windows line ends without repeating a commit', async function () {
    const path = 'अध्याय/मुख्य.tex'
    commits = {
      'last-sync': { [path]: 'नमस्ते\n' },
      github: { [path]: 'नमस्ते\r\nभारत\r\n' },
    }
    setVersions({
      11: { [path]: 'नमस्ते\n' },
      12: { [path]: 'नमस्ते\nभारत\n' },
    })

    await sync()

    expect(UpdateMerger.promises.mergeUpdate).toHaveBeenCalledExactlyOnceWith(
      'editor',
      'project',
      '/' + path,
      expect.anything(),
      'github',
      'नमस्ते\n'
    )
    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
  })

  it('keeps a leading UTF-8 BOM from repeating a commit on CRLF files', async function () {
    commits = {
      'last-sync': { 'main.tex': '\uFEFFone\n' },
      github: { 'main.tex': '\uFEFFone\r\ntwo\r\n' },
    }
    setVersions({
      11: { 'main.tex': '\uFEFFone\n' },
      12: { 'main.tex': '\uFEFFone\ntwo\n' },
    })

    await sync()

    expect(savedState()).toEqual({
      lastSyncVersion: 12,
      lastSyncCommit: 'github',
    })
  })

  it('handles a file renamed during sync without deleting the new name', async function () {
    commits = { 'last-sync': { 'old.tex': 'old\n' }, github: {} }
    setVersions({
      11: { 'old.tex': 'old\n' },
      12: { 'renamed.tex': 'old\n' },
    })

    await sync()

    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'github',
    })
  })

  it('refuses a remembered sync version that is missing or newer than project history', async function () {
    state = { ...state, lastSyncVersion: 50 }
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)

    await expect(sync()).to.be.rejectedWith(
      'Saved sync version is not available in project history'
    )
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()

    state = { ...state, lastSyncVersion: null }
    await expect(sync()).to.be.rejectedWith(
      'Saved sync version is not available in project history'
    )
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
  })

  it('encodes empty doc content directly in detached sync without fetching from history', async function () {
    state = {
      ...state,
      mergeStatus: 'diverged',
      lastSyncCommit: 'gone',
      lastSyncVersion: 11,
    }
    commits = { github: { 'main.tex': 'one\n' } }
    setVersions({
      11: { 'main.tex': 'one\n' },
      12: { 'main.tex': '' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(12)
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': { data: { content: project[version]['main.tex'] } },
      })
    )
    HistoryManager.getProjectFileBuffer.mockClear()
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockResolvedValue('new-commit')
    api.updateBranch.mockReset()
    api.updateBranch.mockResolvedValue({})
    commits['new-commit'] = { 'main.tex': '' }

    await sync()

    expect(HistoryManager.getProjectFileBuffer).not.toHaveBeenCalled()
    expect(api.uploadBlob).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      ''
    )
    expect(savedState()).toEqual({
      mergeStatus: 'clean',
      lastSyncVersion: 12,
      lastSyncCommit: 'new-commit',
    })
  })

  it('retries cleanly when the process died after updateBranch without repeating commits forever', async function () {
    // First sync pushed v11 to github (commit pushed-1), then failed before saving state.
    commits = {
      'last-sync': { 'main.tex': 'one\n' },
      'pushed-1': { 'main.tex': 'one\ntwo\n' },
    }
    state = { ...state, lastSyncCommit: 'last-sync', lastSyncVersion: 10 }
    setVersions({
      10: { 'main.tex': 'one\n' },
      11: { 'main.tex': 'one\ntwo\n' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    api.getBranchHead.mockResolvedValue('pushed-1')
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockResolvedValue('retry-commit')
    api.createBranch.mockResolvedValue({})
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.deleteBranch.mockResolvedValue({})
    commits['merge-commit'] = { 'main.tex': 'one\ntwo\n' }

    await sync()

    expect(savedState()).toEqual({
      lastSyncVersion: 11,
      lastSyncCommit: 'merge-commit',
    })

    // Next sync sees nothing new to push or pull.
    state = { ...state, ...savedState() }
    api.getBranchHead.mockResolvedValue('merge-commit')
    api.createCommit.mockClear()
    await sync()
    expect(api.createCommit).not.toHaveBeenCalled()
  })

  it('leaves state untouched if updateBranch fails after creating the commit', async function () {
    commits = { 'last-sync': { 'main.tex': 'one\n' } }
    state = { ...state, lastSyncCommit: 'last-sync', lastSyncVersion: 10 }
    setVersions({
      10: { 'main.tex': 'one\n' },
      11: { 'main.tex': 'one\ntwo\n' },
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    api.getBranchHead.mockResolvedValue('last-sync')
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockResolvedValue('editor-commit')
    api.updateBranch.mockReset()
    api.updateBranch.mockRejectedValue(new Error('GitHub request timed out'))

    await expect(sync()).to.be.rejectedWith('GitHub request timed out')
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
  })
})

describe('sync lock timeout', function () {
  it('holds the lock at least as long as a long GitHub request (600s)', function () {
    expect(lockState.timeout).toBeGreaterThanOrEqual(600)
  })
})

describe('conflict resolution guards', function () {
  const hash = text =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest('hex')

  beforeEach(function () {
    vi.clearAllMocks()
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'conflict',
      lastSyncCommit: 'conflict-gh',
      lastSyncVersion: 10,
      conflictVersion: 11,
      unmergedBranchName: 'overleaf-2026-12-26-000000-abcdef',
      unmergedBranchHead: 'ol-conflict-commit',
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    api.getBranchHead.mockReset()
    api.getBranchHead.mockResolvedValue('conflict-gh')
    api.listBlobsAtCommit.mockReset()
  })

  it('refuses to overwrite local work when continuing before the conflict branch is merged', async function () {
    const error = await doGitMerge('editor', 'project', 'message', true).catch(
      err => err
    )

    expect(error).toBeInstanceOf(GitConflictError)
    expect(UpdateMerger.promises.mergeUpdate).not.toHaveBeenCalled()
    expect(UpdateMerger.promises.deleteUpdate).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
  })

  it('refuses to create another conflict branch when continuing with local edits before merging', async function () {
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(12)

    const error = await doGitMerge('editor', 'project', 'message', true).catch(
      err => err
    )

    expect(error).toBeInstanceOf(GitConflictError)
    expect(api.createCommit).not.toHaveBeenCalled()
    expect(api.createBranch).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
  })

  it('saves the moved branch head as lastSyncCommit when a clean push falls back to a conflicting merge', async function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'last-sync',
      lastSyncVersion: 10,
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    HistoryManager.getProjectFileBuffer.mockResolvedValue(
      Buffer.from('ol\n').toString('base64')
    )
    api.getBranchHead
      .mockResolvedValueOnce('last-sync')
      .mockResolvedValueOnce('moved-gh')
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('base\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('ol\n'))
    api.getCommitTree.mockResolvedValue('base-tree')
    api.createTree.mockResolvedValue('ol-tree')
    api.createCommit.mockResolvedValue('ol-commit')
    api.updateBranch.mockRejectedValue(
      new GitConflictError('The branch has moved', { status: 409 })
    )
    api.createBranch.mockResolvedValue({})
    api.mergeBranch.mockRejectedValue(
      new GitConflictError('Git conflict', { status: 409 })
    )

    const result = await doGitMerge('editor', 'project', 'edit', false)

    expect(result.mergeStatus).toBe('conflict')
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'conflict',
        lastSyncCommit: 'moved-gh',
        unmergedBranchName: result.unmergedBranchName,
        unmergedBranchHead: 'ol-commit',
        conflictVersion: 11,
      }
    )
  })

  it('saves the moved branch head when a follow-up conflict happens during conflict resolution', async function () {
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(12)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    HistoryManager.getProjectFileBuffer.mockResolvedValue(
      Buffer.from('ol2\n').toString('base64')
    )
    api.getBranchHead
      .mockResolvedValueOnce('gh-after-merge')
      .mockResolvedValueOnce('gh-moved-again')
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('ol1\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('ol2\n'))
    api.getCommitTree.mockResolvedValue('prev-tree')
    api.createTree.mockResolvedValue('ol2-tree')
    api.createCommit.mockResolvedValue('ol2-commit')
    api.createBranch.mockResolvedValue({})
    api.mergeBranch.mockRejectedValue(
      new GitConflictError('Git conflict', { status: 409 })
    )

    const result = await doGitMerge('editor', 'project', 'edit', true)

    expect(result.mergeStatus).toBe('conflict')
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'conflict',
        lastSyncCommit: 'gh-moved-again',
        unmergedBranchName: result.unmergedBranchName,
        unmergedBranchHead: 'ol2-commit',
        conflictVersion: 12,
      }
    )
  })
})

describe('token revocation mid-sync', function () {
  const hash = text =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest('hex')

  beforeEach(function () {
    vi.clearAllMocks()
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'main.tex', operation: 'edited' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    HistoryManager.getProjectFileBuffer.mockResolvedValue(
      Buffer.from('two\n').toString('base64')
    )
    HistoryManager.getProjectSnapshot.mockReset()
    HistoryManager.getProjectSnapshot.mockResolvedValue({
      'main.tex': { data: { content: 'two\n' } },
    })
    api.getBranchHead.mockReset()
    api.listBlobsAtCommit.mockReset()
    api.uploadBlob.mockResolvedValue(hash('two\n'))
    api.getCommitTree.mockResolvedValue('base-tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockReset()
    api.createCommit.mockResolvedValue('ol-commit')
    api.updateBranch.mockReset()
    api.updateBranch.mockResolvedValue({})
    api.createBranch.mockReset()
    api.createBranch.mockResolvedValue({})
    api.mergeBranch.mockReset()
    api.deleteBranch.mockReset()
    api.deleteBranch.mockResolvedValue({})
  })

  it('checkpoints the pushed commit when the token is revoked after fast-forward push', async function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'base-commit',
      lastSyncVersion: 10,
    })
    api.getBranchHead.mockResolvedValue('base-commit')
    api.listBlobsAtCommit
      .mockResolvedValueOnce([{ path: 'main.tex', sha: hash('one\n') }])
      .mockRejectedValueOnce(
        new InvalidTokenError('Invalid token', { status: 401 })
      )

    const error = await doGitMerge('editor', 'project', 'edit', false).catch(
      err => err
    )

    expect(error).toBeInstanceOf(InvalidTokenError)
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      { lastSyncVersion: 11, lastSyncCommit: 'ol-commit' },
      { mergeStatus: 'clean', lastSyncCommit: 'base-commit' }
    )
  })

  it('rethrows the original token error even if saving the checkpoint fails', async function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'base-commit',
      lastSyncVersion: 10,
    })
    api.getBranchHead.mockResolvedValue('base-commit')
    api.listBlobsAtCommit
      .mockResolvedValueOnce([{ path: 'main.tex', sha: hash('one\n') }])
      .mockRejectedValueOnce(
        new InvalidTokenError('Invalid token', { status: 401 })
      )
    SyncStateManager.updateProjectState.mockRejectedValueOnce(
      new Error('mongo down')
    )

    const error = await doGitMerge('editor', 'project', 'edit', false).catch(
      err => err
    )

    expect(error).toBeInstanceOf(InvalidTokenError)
  })

  it('checkpoints olBranchHead (not mergeCommit) when the token is revoked after a clean merge', async function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'base-commit',
      lastSyncVersion: 10,
    })
    api.getBranchHead.mockResolvedValue('gh-commit')
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.listBlobsAtCommit
      .mockResolvedValueOnce([{ path: 'main.tex', sha: hash('one\n') }])
      .mockRejectedValueOnce(
        new InvalidTokenError('Invalid token', { status: 401 })
      )

    const error = await doGitMerge('editor', 'project', 'edit', false).catch(
      err => err
    )

    expect(error).toBeInstanceOf(InvalidTokenError)
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      { lastSyncVersion: 11, lastSyncCommit: 'ol-commit' },
      { mergeStatus: 'clean', lastSyncCommit: 'base-commit' }
    )
  })

  it('clears conflict state to newOlBranchHead when the token is revoked after conflict resolution merge', async function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'conflict',
      lastSyncCommit: 'old-gh',
      lastSyncVersion: 9,
      conflictVersion: 10,
      unmergedBranchName: 'overleaf-old',
      unmergedBranchHead: 'ol-prev',
    })
    api.getBranchHead.mockResolvedValue('gh-merged')
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.listBlobsAtCommit
      .mockResolvedValueOnce([{ path: 'main.tex', sha: hash('one\n') }])
      .mockRejectedValueOnce(
        new InvalidTokenError('Invalid token', { status: 401 })
      )

    const error = await doGitMerge('editor', 'project', 'edit', true).catch(
      err => err
    )

    expect(error).toBeInstanceOf(InvalidTokenError)
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'clean',
        lastSyncVersion: 11,
        lastSyncCommit: 'ol-commit',
        conflictVersion: null,
        unmergedBranchName: null,
        unmergedBranchHead: null,
      },
      { mergeStatus: 'conflict', lastSyncCommit: 'old-gh' }
    )
  })
})

describe('detached sync safety', function () {
  const hash = text =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest('hex')

  beforeEach(function () {
    vi.clearAllMocks()
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'diverged',
      lastSyncCommit: 'gone-commit',
      lastSyncVersion: 10,
    })
    HistoryManager.latestVersion.mockReset()
    HistoryManager.latestVersion.mockResolvedValue(11)
    HistoryManager.getProjectSnapshot.mockReset()
    api.getBranchHead.mockReset()
    api.getBranchHead.mockResolvedValue('force-pushed-head')
    api.listBlobsAtCommit.mockReset()
    api.getCommitTree.mockResolvedValue('tree')
    api.createTree.mockResolvedValue('new-tree')
    api.createCommit.mockReset()
    api.createCommit
      .mockResolvedValueOnce('base-commit')
      .mockResolvedValueOnce('remote-replay-commit')
      .mockResolvedValueOnce('ol-replay-commit')
    api.createBranch.mockReset()
    api.createBranch.mockResolvedValue({})
    api.mergeBranch.mockReset()
    api.deleteBranch.mockReset()
    api.deleteBranch.mockResolvedValue({})
    api.updateBranch.mockReset()
    api.updateBranch.mockResolvedValue({})
  })

  it('does not modify the default branch when token is revoked while merging a detached conflict', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': {
          data: { content: version === 10 ? 'base\n' : 'local\n' },
        },
      })
    )
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('remote\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('local\n'))
    api.mergeBranch.mockRejectedValue(
      new InvalidTokenError('Invalid token', { status: 401 })
    )

    const error = await doGitMerge('editor', 'project', 'edit', false).catch(
      err => err
    )

    expect(error).toBeInstanceOf(InvalidTokenError)
    expect(api.updateBranch).not.toHaveBeenCalled()
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
  })

  it('fast-forwards default branch directly to the merge commit when a detached conflict auto-merges', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': {
          data: { content: version === 10 ? 'base\n' : 'local\n' },
        },
      })
    )
    api.listBlobsAtCommit.mockImplementation(async (token, repo, commit) =>
      commit === 'merge-commit'
        ? [{ path: 'main.tex', sha: hash('local\n') }]
        : [{ path: 'main.tex', sha: hash('remote\n') }]
    )
    api.uploadBlob.mockResolvedValue(hash('local\n'))
    api.mergeBranch.mockResolvedValue('merge-commit')
    api.getBlobStream.mockResolvedValue(Readable.from([Buffer.from('local\n')]))

    const result = await doGitMerge('editor', 'project', 'edit', false)

    expect(api.updateBranch).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      'main',
      'merge-commit'
    )
    expect(result.mergeStatus).toBe('clean')
  })

  it('pushes replay commit and saves conflict state only after temp merge confirms conflict', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': {
          data: { content: version === 10 ? 'base\n' : 'local\n' },
        },
      })
    )
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('remote\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('local\n'))
    api.mergeBranch.mockRejectedValue(
      new GitConflictError('Git conflict', { status: 409 })
    )

    const result = await doGitMerge('editor', 'project', 'edit', false)

    expect(api.createBranch).toHaveBeenCalledTimes(2)
    const remoteTempBranch = api.createBranch.mock.calls[0][2]
    const olTempBranch = api.createBranch.mock.calls[1][2]
    expect(remoteTempBranch).not.toBe('main')
    expect(olTempBranch).not.toBe('main')
    expect(olTempBranch).not.toBe(remoteTempBranch)
    expect(api.mergeBranch).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      remoteTempBranch,
      olTempBranch
    )
    expect(api.mergeBranch.mock.invocationCallOrder[0]).toBeLessThan(
      api.updateBranch.mock.invocationCallOrder[0]
    )
    expect(api.updateBranch).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      'main',
      'remote-replay-commit'
    )
    expect(result.mergeStatus).toBe('conflict')
    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'conflict',
        lastSyncCommit: 'remote-replay-commit',
        unmergedBranchName: result.unmergedBranchName,
        unmergedBranchHead: 'ol-replay-commit',
        conflictVersion: 11,
      }
    )
  })

  it('cleans up temp conflict branch and leaves state diverged if replay push fails', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': {
          data: { content: version === 10 ? 'base\n' : 'local\n' },
        },
      })
    )
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('remote\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('local\n'))
    api.mergeBranch.mockRejectedValue(
      new GitConflictError('Git conflict', { status: 409 })
    )
    api.updateBranch.mockRejectedValue(
      new GitConflictError('The branch has moved', { status: 409 })
    )

    const error = await doGitMerge('editor', 'project', 'edit', false).catch(
      err => err
    )

    expect(error).toBeInstanceOf(GitConflictError)
    expect(api.deleteBranch).toHaveBeenCalledTimes(2)
    expect(SyncStateManager.updateProjectState).not.toHaveBeenCalled()
  })

  it('uses the SHA returned by uploadBlob instead of discarding it', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(
      async (id, version) => ({
        'main.tex': {
          data: { content: version === 10 ? 'base\n' : 'local\n' },
        },
      })
    )
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'main.tex', sha: hash('base\n') },
    ])
    api.uploadBlob.mockResolvedValue('uploaded-blob-sha')
    api.createCommit.mockReset()
    api.createCommit.mockResolvedValue('new-commit')

    await doGitMerge('editor', 'project', 'edit', false)

    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      [{ path: 'main.tex', sha: 'uploaded-blob-sha' }],
      'tree'
    )
  })

  it('does not treat Object.prototype keys as existing remote files', async function () {
    HistoryManager.getProjectSnapshot.mockImplementation(async (id, version) =>
      version === 10
        ? { toString: { data: { content: 'old\n' } } }
        : { 'main.tex': { data: { content: 'ok\n' } } }
    )
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      { pathname: 'toString', operation: 'removed' },
      { pathname: 'main.tex', operation: 'added' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['toString'] })
    HistoryManager.getProjectFileBuffer.mockResolvedValue(
      Buffer.from('ok\n').toString('base64')
    )
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'base-commit',
      lastSyncVersion: 10,
    })
    api.getBranchHead.mockResolvedValue('base-commit')
    api.listBlobsAtCommit.mockResolvedValue([
      { path: 'other.tex', sha: hash('other\n') },
    ])
    api.uploadBlob.mockResolvedValue(hash('ok\n'))
    api.createCommit.mockReset()
    api.createCommit.mockResolvedValue('new-commit')

    await doGitMerge('editor', 'project', 'edit', false)

    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      [{ path: 'main.tex', sha: hash('ok\n') }],
      'tree'
    )
  })

  it('ignores multiple Object.prototype keys while handling a Hindi rename and empty file', async function () {
    const protoKeys = ['toString', 'constructor', 'hasOwnProperty', 'valueOf']
    const oldHindi = 'अध्याय/पुराना.tex'
    const newHindi = 'अध्याय/नया.tex'
    HistoryManager.getProjectSnapshot.mockResolvedValue({
      [newHindi]: { data: { content: 'नमस्ते\n' } },
      'empty.tex': { data: { content: '' } },
    })
    HistoryManager.getProjectFileTreeDiff.mockResolvedValue([
      ...protoKeys.map(pathname => ({ pathname, operation: 'removed' })),
      { pathname: oldHindi, newPathname: newHindi, operation: 'renamed' },
      { pathname: 'empty.tex', operation: 'added' },
    ])
    HistoryManager.getPathsAtVersion.mockResolvedValue({
      paths: [...protoKeys, oldHindi],
    })
    HistoryManager.getProjectFileBuffer.mockImplementation(
      async (id, version, path) =>
        path === 'empty.tex' ? '' : Buffer.from('नमस्ते\n').toString('base64')
    )
    SyncStateManager.getProjectState.mockResolvedValue({
      projectId: 'project',
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      mergeStatus: 'clean',
      lastSyncCommit: 'base-commit',
      lastSyncVersion: 10,
    })
    api.getBranchHead.mockResolvedValue('base-commit')
    api.listBlobsAtCommit.mockResolvedValue([
      { path: oldHindi, sha: hash('old\n') },
    ])
    api.uploadBlob.mockImplementation(async (token, repo, base64) =>
      hash(Buffer.from(base64, 'base64').toString('utf8'))
    )
    api.createCommit.mockReset()
    api.createCommit.mockResolvedValue('new-commit')

    await doGitMerge('editor', 'project', 'rename', false)

    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      [
        { path: oldHindi, sha: null },
        { path: newHindi, sha: hash('नमस्ते\n') },
        { path: 'empty.tex', sha: hash('') },
      ],
      'tree'
    )
  })

  it('uses uploaded SHA for empty and very long Hindi files in detached sync', async function () {
    const longHindi = 'नमस्ते भारत '.repeat(10000)
    const hindiPath = 'अध्याय/लंबा.tex'
    HistoryManager.getProjectSnapshot.mockImplementation(async (id, version) =>
      version === 10
        ? {
            [hindiPath]: { data: { content: 'शुरुआत\n' } },
            'empty.tex': { data: { content: 'x' } },
          }
        : {
            [hindiPath]: { data: { content: longHindi } },
            'empty.tex': { data: { content: '' } },
          }
    )
    api.listBlobsAtCommit.mockResolvedValue([
      { path: hindiPath, sha: hash('शुरुआत\n') },
      { path: 'empty.tex', sha: hash('x') },
    ])
    api.uploadBlob.mockImplementation(async (token, repo, base64) =>
      base64 === '' ? 'uploaded-empty-sha' : 'uploaded-long-hindi-sha'
    )
    api.createCommit.mockReset()
    api.createCommit.mockResolvedValue('new-commit')

    await doGitMerge('editor', 'project', 'edit', false)

    expect(api.createTree).toHaveBeenCalledExactlyOnceWith(
      'editor-token',
      'fixture/repo',
      [
        { path: hindiPath, sha: 'uploaded-long-hindi-sha' },
        { path: 'empty.tex', sha: 'uploaded-empty-sha' },
      ],
      'tree'
    )
  })

  it('generates 200 distinct branch names in the same millisecond', function () {
    const now = new Date(2026, 11, 26, 2, 55, 0)
    const names = new Set()
    for (let i = 0; i < 200; i++) {
      const name = generateBranchName(now)
      expect(name).toMatch(BRANCH_NAME)
      names.add(name)
    }
    expect(names.size).toBe(200)
  })
})
