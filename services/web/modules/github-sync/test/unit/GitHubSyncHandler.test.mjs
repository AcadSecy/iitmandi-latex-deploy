import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Settings from '@overleaf/settings'
import ProjectUploadManager from '../../../../app/src/Features/Uploads/ProjectUploadManager.mjs'
import ProjectGetter from '../../../../app/src/Features/Project/ProjectGetter.mjs'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'
import api from '../../app/src/GitHubApiClient.mjs'
import Handler from '../../app/src/GitHubSyncHandler.mjs'
import {
  GitConflictError,
  NotFoundError,
  PermissionDeniedError,
} from '../../app/src/GitSyncErrors.mjs'
import HistoryManager from '../../app/src/HistoryManager.mjs'
import SyncStateManager from '../../app/src/SyncStateManager.mjs'
import TokenManager from '../../app/src/TokenManager.mjs'

vi.mock('@overleaf/settings', () => ({ default: { appName: 'Test LaTeX' } }))
vi.mock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
  default: { promises: { getProject: vi.fn() } },
}))
vi.mock('../../../../app/src/Features/User/UserGetter.mjs', () => ({
  default: { promises: { getUserEmail: vi.fn() } },
}))
vi.mock(
  '../../../../app/src/Features/Uploads/ProjectUploadManager.mjs',
  () => ({
    default: { promises: { createProjectFromZipArchiveWithName: vi.fn() } },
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
    createRepo: vi.fn(),
    getBranchHead: vi.fn(),
    getCommit: vi.fn(),
    listBlobsAtCommit: vi.fn(),
    uploadBlob: vi.fn(),
    createTree: vi.fn(),
    createCommit: vi.fn(),
    updateBranch: vi.fn(),
    listNewCommitsWithStatus: vi.fn(),
    getRepoZipball: vi.fn(),
  },
}))
vi.mock('../../app/src/HistoryManager.mjs', () => ({
  default: {
    latestVersion: vi.fn(),
    getPathsAtVersion: vi.fn(),
    getProjectFileBuffer: vi.fn(),
  },
}))
vi.mock('../../app/src/SyncStateManager.mjs', () => ({
  default: {
    getProjectState: vi.fn(),
    createProjectState: vi.fn(),
    updateProjectState: vi.fn(),
  },
}))
vi.mock('../../app/src/TokenManager.mjs', () => ({
  default: { getUserToken: vi.fn(), getProjectToken: vi.fn() },
}))

describe('GitHubSyncHandler export', function () {
  beforeEach(function () {
    ProjectGetter.promises.getProject.mockResolvedValue({ owner_ref: 'owner' })
    TokenManager.getUserToken.mockResolvedValue('owner-token')
    api.createRepo.mockResolvedValue({
      full_name: 'fixture/repo',
      default_branch: 'main',
    })
    api.getBranchHead.mockResolvedValue('seed-head')
    api.getCommit.mockResolvedValue({ parents: [] })
    api.listBlobsAtCommit.mockResolvedValue([{ path: 'README.md' }])
    HistoryManager.latestVersion.mockResolvedValue(42)
    HistoryManager.getPathsAtVersion.mockResolvedValue({ paths: ['main.tex'] })
    api.uploadBlob.mockResolvedValue('latex-blob')
    api.createTree.mockResolvedValue('latex-tree')
    api.createCommit.mockResolvedValue('export-commit')
  })

  it('allows only the owner to export', async function () {
    await assert.rejects(
      Handler.exportProject('editor', 'project', {}),
      /Only the project owner/
    )
    expect(TokenManager.getUserToken).not.toHaveBeenCalled()
    expect(api.createRepo).not.toHaveBeenCalled()
  })

  it('publishes a fast-forward commit from the seed and then records sync state', async function () {
    await Handler.exportProject('owner', 'project', { name: 'repo' })

    expect(api.createCommit).toHaveBeenCalledExactlyOnceWith(
      'owner-token',
      'fixture/repo',
      {
        tree: 'latex-tree',
        parents: ['seed-head'],
        message: 'Initial Test LaTeX import',
      }
    )
    expect(api.updateBranch).toHaveBeenCalledExactlyOnceWith(
      'owner-token',
      'fixture/repo',
      'main',
      'export-commit'
    )
    expect(SyncStateManager.createProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      {
        mergeStatus: 'clean',
        defaultBranchName: 'main',
        lastSyncCommit: 'export-commit',
        lastSyncVersion: 42,
        repoFullName: 'fixture/repo',
      }
    )
  })

  it('stops before uploading when the default branch has advanced before export', async function () {
    api.getCommit.mockResolvedValue({ parents: [{ sha: 'seed-head' }] })

    await assert.rejects(
      Handler.exportProject('owner', 'project', {}),
      /repository has changed/
    )
    expect(api.uploadBlob).not.toHaveBeenCalled()
    expect(api.updateBranch).not.toHaveBeenCalled()
  })

  it('leaves sync state unset after a concurrent default branch update', async function () {
    api.updateBranch.mockRejectedValue(
      new GitConflictError('reference advanced')
    )

    await assert.rejects(
      Handler.exportProject('owner', 'project', {}),
      GitConflictError
    )
    expect(api.updateBranch).toHaveBeenCalledTimes(1)
    expect(SyncStateManager.createProjectState).not.toHaveBeenCalled()
  })
})

describe('GitHubSyncHandler private repository access', function () {
  beforeEach(function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      repoFullName: 'fixture/private',
      unmergedBranchName: 'private-conflict-branch',
      mergeStatus: 'conflict',
    })
    ProjectGetter.promises.getProject.mockResolvedValue({ owner_ref: 'owner' })
    UserGetter.promises.getUserEmail.mockResolvedValue('owner@example.test')
    TokenManager.getProjectToken.mockRejectedValue(
      new PermissionDeniedError('denied')
    )
  })

  it('omits repository and conflict branch details from a denied user’s state', async function () {
    expect(await Handler.getProjectState('editor', 'project')).to.deep.equal({
      mergeStatus: 'need-permission',
      ownerEmail: 'owner@example.test',
    })
  })

  it('checks caller access before returning the merge overview', async function () {
    await assert.rejects(
      Handler.getMergeOverview('editor', 'project'),
      PermissionDeniedError
    )
    expect(api.listNewCommitsWithStatus).not.toHaveBeenCalled()
  })
})

describe('GitHubSyncHandler merge overview state updates', function () {
  beforeEach(function () {
    SyncStateManager.getProjectState.mockResolvedValue({
      repoFullName: 'fixture/repo',
      defaultBranchName: 'main',
      lastSyncCommit: 'c1',
      lastSyncVersion: 5,
      mergeStatus: 'clean',
    })
    TokenManager.getProjectToken.mockResolvedValue('editor-token')
    HistoryManager.latestVersion.mockResolvedValue(5)
    SyncStateManager.updateProjectState.mockClear()
  })

  it('guards diverged updates so a concurrent conflict state is not overwritten', async function () {
    api.listNewCommitsWithStatus.mockResolvedValue({
      commits: [],
      diverged: true,
    })

    await Handler.getMergeOverview('editor', 'project')

    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      { mergeStatus: 'diverged' },
      { mergeStatus: 'clean', lastSyncCommit: 'c1' }
    )
  })

  it('guards diverged updates after a missing-commit 404', async function () {
    api.listNewCommitsWithStatus.mockRejectedValue(
      new NotFoundError('missing commit')
    )
    api.getPushPermission = vi.fn().mockResolvedValue(true)

    await Handler.getMergeOverview('editor', 'project')

    expect(SyncStateManager.updateProjectState).toHaveBeenCalledExactlyOnceWith(
      'project',
      { mergeStatus: 'diverged' },
      { mergeStatus: 'clean', lastSyncCommit: 'c1' }
    )
  })
})

describe('GitHubSyncHandler import', function () {
  beforeEach(function () {
    Settings.path = {
      dumpFolder: fs.mkdtempSync(Path.join(os.tmpdir(), 'github-import-')),
    }
    Settings.maxUploadSize = 1024
    TokenManager.getUserToken.mockResolvedValue('student-token')
    api.getBranchHead.mockResolvedValue('repo-head')
  })

  afterEach(function () {
    fs.rmSync(Settings.path.dumpFolder, { recursive: true, force: true })
    delete Settings.path
    delete Settings.maxUploadSize
  })

  it('stops a repository archive larger than a project upload and leaves nothing behind', async function () {
    api.getRepoZipball.mockResolvedValue(
      Readable.from([Buffer.alloc(600), Buffer.alloc(600)])
    )

    const error = await Handler.importRepo(
      'student',
      'Thesis',
      'fixture/repo',
      'main'
    ).catch(err => err)

    expect(error.message).toBe('Repository is too large to import')
    expect(error.info.status).toBe(413)
    expect(
      ProjectUploadManager.promises.createProjectFromZipArchiveWithName
    ).not.toHaveBeenCalled()
    expect(SyncStateManager.createProjectState).not.toHaveBeenCalled()
    await vi.waitFor(() =>
      expect(fs.readdirSync(Settings.path.dumpFolder)).to.deep.equal([])
    )
  })

  it('imports an archive within the limit and records the branch head', async function () {
    api.getRepoZipball.mockResolvedValue(Readable.from([Buffer.alloc(600)]))
    ProjectUploadManager.promises.createProjectFromZipArchiveWithName.mockResolvedValue(
      {
        project: { _id: 'new-project' },
      }
    )
    HistoryManager.latestVersion.mockResolvedValue(3)

    expect(
      await Handler.importRepo('student', 'Thesis', 'fixture/repo', 'main')
    ).toBe('new-project')
    expect(SyncStateManager.createProjectState).toHaveBeenCalledExactlyOnceWith(
      'new-project',
      {
        repoFullName: 'fixture/repo',
        mergeStatus: 'clean',
        lastSyncCommit: 'repo-head',
        defaultBranchName: 'main',
        lastSyncVersion: 3,
      }
    )
  })
})
