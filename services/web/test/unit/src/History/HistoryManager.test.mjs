import { beforeEach, describe, expect, it, vi } from 'vitest'
import sinon from 'sinon'

async function loadHistoryManager() {
  vi.resetModules()
  vi.doMock('../../../../app/src/infrastructure/mongodb.mjs', () => ({
    waitForDb: async () => {},
    db: { projectHistoryGlobalBlobs: { find: () => [] } },
  }))
  vi.doMock('../../../../app/src/Features/User/UserGetter.mjs', () => ({
    default: {},
  }))
  vi.doMock('../../../../app/src/Features/Project/ProjectGetter.mjs', () => ({
    default: {
      promises: {
        getProject: async () => ({ overleaf: { history: { id: 42 } } }),
      },
    },
  }))
  vi.doMock(
    '../../../../app/src/Features/History/HistoryBackupDeletionHandler.mjs',
    () => ({ default: {} })
  )

  const hangUntilAborted = (_url, { signal } = {}) =>
    new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason))
    })
  const fetchJson = sinon.stub().callsFake(hangUntilAborted)
  const fetchNothing = sinon.stub().callsFake(hangUntilAborted)
  vi.doMock('@overleaf/fetch-utils', async importOriginal => ({
    ...(await importOriginal()),
    fetchJson,
    fetchNothing,
  }))
  const { default: HistoryManager } =
    await import('../../../../app/src/Features/History/HistoryManager.mjs')
  return { HistoryManager, fetchJson, fetchNothing }
}

async function expectGivesUpAfter(call, expectedMs, stub) {
  const deadline = new AbortController()
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(deadline.signal)
  try {
    const result = call().catch(err => err)
    await vi.waitFor(() => {
      expect(stub.calledOnce).to.equal(true)
    })
    deadline.abort(new Error('request timed out'))
    const stopped = await Promise.race([
      result,
      new Promise(resolve => setImmediate(resolve, 'still waiting')),
    ])
    expect(stopped).to.equal(deadline.signal.reason)
    expect(timeout).toHaveBeenCalledExactlyOnceWith(expectedMs)
  } finally {
    timeout.mockRestore()
  }
}

describe('HistoryManager', function () {
  let HistoryManager
  let fetchJson
  let fetchNothing

  beforeEach(async function () {
    ;({ HistoryManager, fetchJson, fetchNothing } = await loadHistoryManager())
  })

  it('gives up on a storage size request that history accepts but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getBlobStats(42, ['hash']),
      30_000,
      fetchJson
    )
  })

  it('gives up on a blob copy that history accepts but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.copyBlob(41, 42, 'hash'),
      5 * 60_000,
      fetchNothing
    )
  })

  it('gives up on a version snapshot read that history accepts but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getContentAtVersion('proj-1', 7),
      5 * 60_000,
      fetchJson
    )
  })

  it('gives up on a latest history chunk read that history accepts but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getLatestHistoryWithHistoryId(42),
      5 * 60_000,
      fetchJson
    )
  })

  it('gives up on a history changes read that history accepts but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getChangesWithHistoryId(42, { since: 1 }),
      5 * 60_000,
      fetchJson
    )
  })

  it('gives up on initializing a project when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.initializeProject('proj-1'),
      5 * 60_000,
      fetchJson
    )
  })

  it('gives up on deleting project history when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.deleteProjectHistory('proj-1'),
      5 * 60_000,
      fetchNothing
    )
  })

  it('gives up on reading current content when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getCurrentContent('proj-1'),
      5 * 60_000,
      fetchJson
    )
  })

  it('gives up on reading debug info when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getDebugInfo('proj-1'),
      30_000,
      fetchJson
    )
  })

  it('gives up on reading history failures when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getHistoryFailures(),
      60_000,
      fetchJson
    )
  })

  it('gives up on batch project storage size stats when history accepts the request but never answers', async function () {
    await expectGivesUpAfter(
      () => HistoryManager.promises.getProjectBlobStats([42, 43]),
      5 * 60_000,
      fetchJson
    )
  })
})
