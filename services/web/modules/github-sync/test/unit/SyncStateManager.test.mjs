import { describe, expect, it, vi } from 'vitest'
import { GitHubSyncProjectStates } from '../../app/models/githubSyncProjectStates.mjs'
import SyncStateManager from '../../app/src/SyncStateManager.mjs'

vi.mock('../../../../app/src/Features/Helpers/Mongo.mjs', () => ({
  default: { normalizeQuery: query => query },
}))
vi.mock('../../app/models/githubSyncProjectStates.mjs', () => ({
  GitHubSyncProjectStates: { updateOne: vi.fn() },
}))

describe('SyncStateManager.updateProjectState', function () {
  it('applies optional preconditions without letting them override projectId', async function () {
    await SyncStateManager.updateProjectState(
      'project',
      { mergeStatus: 'diverged' },
      { projectId: 'other-project', mergeStatus: 'clean', lastSyncCommit: 'c1' }
    )

    expect(GitHubSyncProjectStates.updateOne).toHaveBeenCalledExactlyOnceWith(
      { projectId: 'project', mergeStatus: 'clean', lastSyncCommit: 'c1' },
      { $set: { mergeStatus: 'diverged' } }
    )
  })
})
