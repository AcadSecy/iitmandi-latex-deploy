import { normalize } from 'path/posix'
import pLimit from 'p-limit'
import { createHash, randomBytes } from 'crypto'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import SyncStateManager from './SyncStateManager.mjs'
import api from './GitHubApiClient.mjs'
import HistoryManager from './HistoryManager.mjs'
import { GitConflictError, GitNotLinkedError } from './GitSyncErrors.mjs'
import TokenManager from './TokenManager.mjs'
import { ObjectId } from '../../../../app/src/infrastructure/mongodb.mjs'
import LockManager from '../../../../app/src/infrastructure/LockManager.mjs'
import ProjectEntityHandler from '../../../../app/src/Features/Project/ProjectEntityHandler.mjs'
import SafePath from '../../../../app/src/Features/Project/SafePath.mjs'
import UpdateMerger from '../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs'
import DocumentUpdaterHandler from '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs'

const SyncLockManager = LockManager.withTimeout(600) // 10 min, match GitHubApiClient long request timeout

export async function doGitMerge(
  userId,
  projectId,
  message,
  claimConflictIsResolved
) {
  return await SyncLockManager.promises.runWithLock('gitSync', projectId, () =>
    doGitMergeWithoutLock(userId, projectId, message, claimConflictIsResolved)
  )
}

async function doGitMergeWithoutLock(
  userId,
  projectId,
  message,
  claimConflictIsResolved
) {
  const projectSyncState = await SyncStateManager.getProjectState(projectId)
  if (!projectSyncState) throw new GitNotLinkedError(projectId)
  const { repoFullName, defaultBranchName, mergeStatus, unmergedBranchName } =
    projectSyncState

  const token = await TokenManager.getProjectToken(userId, repoFullName)
  // do nothing if conflict is not yet resolved and 'Sync' button is pushed
  // do nothing if conflict is already resolved and 'I have manually merged' button is pushed
  if (
    (!claimConflictIsResolved && mergeStatus === 'conflict') ||
    (claimConflictIsResolved && mergeStatus !== 'conflict')
  )
    return { mergeStatus, repoFullName, unmergedBranchName }

  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)

  const currentVersion = await HistoryManager.latestVersion(projectId)
  if (
    mergeStatus !== 'conflict' &&
    (projectSyncState.lastSyncVersion == null ||
      projectSyncState.lastSyncVersion > currentVersion)
  ) {
    throw new Error('Saved sync version is not available in project history')
  }
  if (
    mergeStatus === 'conflict' &&
    (projectSyncState.conflictVersion == null ||
      projectSyncState.conflictVersion > currentVersion)
  ) {
    throw new Error(
      'Saved conflict version is not available in project history'
    )
  }
  const defaultBranchHead = await api.getBranchHead(
    token,
    repoFullName,
    defaultBranchName
  )

  let newUnmergedBranchName

  switch (mergeStatus) {
    case 'clean':
      newUnmergedBranchName = await resolveCleanSyncState(
        token,
        userId,
        projectSyncState,
        currentVersion,
        defaultBranchHead,
        message
      )
      break

    case 'conflict':
      newUnmergedBranchName = await resolveConflictSyncState(
        token,
        userId,
        projectSyncState,
        currentVersion,
        defaultBranchHead
      )
      break

    case 'diverged':
      newUnmergedBranchName = await resolveDetachedSyncState(
        token,
        userId,
        projectSyncState,
        currentVersion,
        defaultBranchHead,
        message
      )
      break

    default:
      throw new Error('Bad mergeStatus')
  }

  const newMergeStatus = newUnmergedBranchName ? 'conflict' : 'clean'
  return {
    mergeStatus: newMergeStatus,
    repoFullName,
    unmergedBranchName: newUnmergedBranchName,
  }
}

// ----------- clean flow
async function resolveCleanSyncState(
  token,
  userId,
  projectSyncState,
  currentVersion,
  defaultBranchHead,
  message
) {
  const { projectId, repoFullName, defaultBranchName } = projectSyncState

  // No changes in OL
  if (currentVersion === projectSyncState.lastSyncVersion) {
    // No changes in GH too: everything is up to date
    if (projectSyncState.lastSyncCommit === defaultBranchHead) return null

    // Need to apply only GH changes
    const lastSyncCommit = defaultBranchHead
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })

    await SyncStateManager.updateProjectState(projectId, {
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }

  // Possible changes in OL
  const olBranchHead = await exportChangesToGit({
    token,
    projectId,
    repoFullName,
    lastSyncVersion: projectSyncState.lastSyncVersion,
    currentVersion,
    message,
    baseCommit: projectSyncState.lastSyncCommit,
  })

  if (!olBranchHead) {
    if (defaultBranchHead === projectSyncState.lastSyncCommit) {
      await SyncStateManager.updateProjectState(projectId, {
        lastSyncVersion: currentVersion,
      })
      return null
    }

    const lastSyncCommit = defaultBranchHead
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })
    await SyncStateManager.updateProjectState(projectId, {
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }

  if (defaultBranchHead === projectSyncState.lastSyncCommit) {
    // Trying to FF
    try {
      await api.updateBranch(
        token,
        repoFullName,
        defaultBranchName,
        olBranchHead
      )

      const lastSyncCommit = olBranchHead
      let lastSyncVersion
      try {
        lastSyncVersion = await applyGitSnapshotToProject({
          token,
          baseVersion: currentVersion,
          userId,
          projectId,
          repoFullName,
          lastSyncCommit,
        })
      } catch (err) {
        await saveSyncCheckpoint(
          projectId,
          { lastSyncVersion: currentVersion, lastSyncCommit: olBranchHead },
          {
            mergeStatus: 'clean',
            lastSyncCommit: projectSyncState.lastSyncCommit,
          }
        )
        throw err
      }
      await SyncStateManager.updateProjectState(projectId, {
        lastSyncVersion,
        lastSyncCommit,
      })
      return null
    } catch (err) {
      if (!(err instanceof GitConflictError)) {
        throw err
      }
    }
  }

  // FF failed, fallback to merge
  const { mergeCommit, tempBranchName, conflict } = await mergeWithTempBranch(
    token,
    repoFullName,
    defaultBranchName,
    olBranchHead
  )

  if (conflict) {
    const conflictBaseCommit = await api.getBranchHead(
      token,
      repoFullName,
      defaultBranchName
    )
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'conflict',
      lastSyncCommit: conflictBaseCommit,
      unmergedBranchName: tempBranchName,
      unmergedBranchHead: olBranchHead,
      conflictVersion: currentVersion,
    })
    return tempBranchName
  } else {
    const lastSyncCommit = mergeCommit
    let lastSyncVersion
    try {
      lastSyncVersion = await applyGitSnapshotToProject({
        token,
        baseVersion: currentVersion,
        userId,
        projectId,
        repoFullName,
        lastSyncCommit,
      })
    } catch (err) {
      // Checkpoint olBranchHead (an ancestor of mergeCommit), never
      // mergeCommit, so the next sync pulls GitHub's changes without
      // conflicting against Overleaf's own commit.
      await saveSyncCheckpoint(
        projectId,
        { lastSyncVersion: currentVersion, lastSyncCommit: olBranchHead },
        {
          mergeStatus: 'clean',
          lastSyncCommit: projectSyncState.lastSyncCommit,
        }
      )
      throw err
    }
    await SyncStateManager.updateProjectState(projectId, {
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }
}

// ----------- conflict flow
async function resolveConflictSyncState(
  token,
  userId,
  projectSyncState,
  currentVersion,
  defaultBranchHead
) {
  const { projectId, repoFullName, defaultBranchName, conflictVersion } =
    projectSyncState

  // Guard against continuing before the conflict branch has been merged on
  // GitHub; otherwise pulling defaultBranchHead discards local edits.
  if (defaultBranchHead === projectSyncState.lastSyncCommit) {
    throw new GitConflictError(
      'Merge the conflict branch into the default branch on GitHub before continuing',
      { status: 409 }
    )
  }

  // No OL changes after manual conflict resolving: pull GH changes only
  if (currentVersion === conflictVersion) {
    const lastSyncCommit = defaultBranchHead
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })

    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
      conflictVersion: null,
      unmergedBranchName: null,
      unmergedBranchHead: null,
    })
    return null
  }

  // OL was changed after manual conflict resolution: need to merge
  const prevOlBranchHead = projectSyncState.unmergedBranchHead

  const newOlBranchHead = await exportChangesToGit({
    token,
    projectId,
    repoFullName,
    lastSyncVersion: conflictVersion,
    currentVersion,
    message: `[Updates in ${Settings.appName} during conflict resolution]`,
    baseCommit: prevOlBranchHead,
  })

  // Are there really were changes? (e.g.: file created, then removedi: no changes)
  if (!newOlBranchHead) {
    // nothing to push to GH
    const lastSyncCommit = defaultBranchHead
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })

    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
      conflictVersion: null,
      unmergedBranchName: null,
      unmergedBranchHead: null,
    })
    return null
  }

  // merge
  const { mergeCommit, tempBranchName, conflict } = await mergeWithTempBranch(
    token,
    repoFullName,
    defaultBranchName,
    newOlBranchHead
  )

  if (conflict) {
    // conflict must be resolved manually
    const conflictBaseCommit = await api.getBranchHead(
      token,
      repoFullName,
      defaultBranchName
    )
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'conflict',
      lastSyncCommit: conflictBaseCommit,
      unmergedBranchName: tempBranchName,
      unmergedBranchHead: newOlBranchHead,
      conflictVersion: currentVersion,
    })
    return tempBranchName
  } else {
    // merge succeeded
    const lastSyncCommit = mergeCommit
    let lastSyncVersion
    try {
      lastSyncVersion = await applyGitSnapshotToProject({
        token,
        baseVersion: currentVersion,
        userId,
        projectId,
        repoFullName,
        lastSyncCommit,
      })
    } catch (err) {
      await saveSyncCheckpoint(
        projectId,
        {
          mergeStatus: 'clean',
          lastSyncVersion: currentVersion,
          lastSyncCommit: newOlBranchHead,
          conflictVersion: null,
          unmergedBranchName: null,
          unmergedBranchHead: null,
        },
        {
          mergeStatus: 'conflict',
          lastSyncCommit: projectSyncState.lastSyncCommit,
        }
      )
      throw err
    }
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
      conflictVersion: null,
      unmergedBranchName: null,
      unmergedBranchHead: null,
    })
    return null
  }
}

// ----------- detached flow
// GH repo was force pushed, lastSybc commit possibly anavailable
async function resolveDetachedSyncState(
  token,
  userId,
  projectSyncState,
  currentVersion,
  defaultBranchHead,
  message
) {
  const { projectId, repoFullName, defaultBranchName } = projectSyncState

  // No changes in OL: re-anchor
  if (currentVersion === projectSyncState.lastSyncVersion) {
    const lastSyncCommit = defaultBranchHead
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }

  // Need to compare lastSync OL version (base), current OL version (local) and GH version (remote)
  const baseSnapshot = await HistoryManager.getProjectSnapshot(
    projectId,
    projectSyncState.lastSyncVersion
  )
  const localSnapshot = await HistoryManager.getProjectSnapshot(
    projectId,
    currentVersion
  )
  const remoteBlobMap = await getGitBlobMap(
    token,
    repoFullName,
    defaultBranchHead
  )

  const {
    cleanLocalEntries,
    conflictRemoteEntries,
    conflictLocalEntries,
    conflictBaseEntries,
    hasConflicts,
    hasChanges,
  } = await buildDetachedSyncPlan({
    token,
    repoFullName,
    projectId,
    currentVersion,
    baseSnapshot,
    localSnapshot,
    remoteBlobMap,
  })

  // were any changes introduced in GH?
  if (!hasChanges) {
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion: currentVersion,
      lastSyncCommit: defaultBranchHead,
    })
    return null
  }

  if (!hasConflicts) {
    let lastSyncCommit = defaultBranchHead
    if (cleanLocalEntries.length !== 0) {
      lastSyncCommit = await createCommitFromEntries({
        token,
        repoFullName,
        parentCommit: defaultBranchHead,
        entries: cleanLocalEntries,
        message,
      })
      await api.updateBranch(
        token,
        repoFullName,
        defaultBranchName,
        lastSyncCommit
      )
    }
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }

  // Resolve potential conflict.
  // Build synthetic merge topology:
  //
  //              GH
  //             /
  // H --- B ---
  //             \
  //              OL
  //
  // merge(GH <- OL)
  //
  // B: conflicted files are restored to lastSyncVersion (merge base)
  // GH: in conflicted files remote changes after lastSyncVersion are replayed
  // OL: all changes done in Overleaf after lastSyncVersion are applied

  // Blobs referenced in conflictBaseEntries in theory could be lost, but for GitHub,
  // GitLab and Gitea, blobs from historical commits are normally retained for a
  // very long time so the practical probability of failure is likely close to zero.
  // TODO: anyway, if error is thrown by api.createTree, upload all blobs
  // referenced in conflictBaseEntries and try again

  // H --- B
  const baseCommit = await createCommitFromEntries({
    token,
    repoFullName,
    parentCommit: defaultBranchHead,
    entries: conflictBaseEntries,
    message: `[${Settings.appName} GitSync conflict resolution: restore last sync]`,
  })

  // H --- B --- GH
  const remoteChangesCommit = await createCommitFromEntries({
    token,
    repoFullName,
    parentCommit: baseCommit,
    entries: conflictRemoteEntries,
    message: `[${Settings.appName} GitSync conflict resolution: replay repo changes]`,
  })

  // H --- B --- OL
  const olChangesCommit = await createCommitFromEntries({
    token,
    repoFullName,
    parentCommit: baseCommit,
    entries: [...cleanLocalEntries, ...conflictLocalEntries],
    message,
  })

  // Test merge on temporary branches first so a failed API call or revoked
  // token does not leave unconfirmed commits on the default branch.
  const remoteTempBranchName = generateBranchName()
  const tempBranchName = generateBranchName()
  await api.createBranch(
    token,
    repoFullName,
    remoteTempBranchName,
    remoteChangesCommit
  )
  try {
    await api.createBranch(token, repoFullName, tempBranchName, olChangesCommit)
  } catch (err) {
    await deleteTempBranch(token, repoFullName, remoteTempBranchName)
    throw err
  }

  let mergeCommit = null
  let conflict = false
  try {
    mergeCommit = await api.mergeBranch(
      token,
      repoFullName,
      remoteTempBranchName,
      tempBranchName
    )
  } catch (err) {
    if (err instanceof GitConflictError) {
      conflict = true
    } else {
      await deleteTempBranch(token, repoFullName, tempBranchName)
      await deleteTempBranch(token, repoFullName, remoteTempBranchName)
      throw err
    }
  }

  await deleteTempBranch(token, repoFullName, remoteTempBranchName)

  // auto-merge succeeded, conflicts in editable files were resolved?
  if (!conflict) {
    await deleteTempBranch(token, repoFullName, tempBranchName)
    await api.updateBranch(token, repoFullName, defaultBranchName, mergeCommit)
    const lastSyncCommit = mergeCommit
    const lastSyncVersion = await applyGitSnapshotToProject({
      token,
      baseVersion: currentVersion,
      userId,
      projectId,
      repoFullName,
      lastSyncCommit,
    })
    await SyncStateManager.updateProjectState(projectId, {
      mergeStatus: 'clean',
      lastSyncVersion,
      lastSyncCommit,
    })
    return null
  }

  // merge failed: push the replay base only now so the conflict branch can
  // be merged manually against the restored sync base
  try {
    await api.updateBranch(
      token,
      repoFullName,
      defaultBranchName,
      remoteChangesCommit
    )
  } catch (err) {
    await deleteTempBranch(token, repoFullName, tempBranchName)
    throw err
  }

  await SyncStateManager.updateProjectState(projectId, {
    mergeStatus: 'conflict',
    lastSyncCommit: remoteChangesCommit,
    unmergedBranchName: tempBranchName,
    unmergedBranchHead: olChangesCommit,
    conflictVersion: currentVersion,
  })
  return tempBranchName
}

// ----------- Helpers
// baseVersion is the version of the project that went into the commit. What
// people typed, added or renamed since then is not in it, and has to stay.
async function applyGitSnapshotToProject({
  token,
  userId,
  projectId,
  repoFullName,
  lastSyncCommit,
  baseVersion,
}) {
  const invalidFiles = []
  const updates = []
  const deletions = []

  const historySnapshot = await HistoryManager.getProjectSnapshot(
    projectId,
    baseVersion
  )
  const blobMap = await getGitBlobMap(token, repoFullName, lastSyncCommit)
  const blobPaths = new Set()

  for (const [path, sha] of Object.entries(blobMap)) {
    const invalid = validateFileName(path)

    if (invalid) {
      invalidFiles.push(invalid.name)
      continue
    }

    blobPaths.add(path)

    const hstSha = getEntryHash(historySnapshot[path])
    // File at path is not changed, do not touch it
    if (hstSha === sha) continue

    updates.push(path)
  }

  for (const path of Object.keys(historySnapshot)) {
    if (blobPaths.has(path)) continue
    deletions.push(path)
  }

  // TODO: do not silently ignore invalidFiles, inform user about them
  if (invalidFiles.length > 0) {
    logger.warn(
      { projectId, invalidFiles },
      'Invalid file paths detected at Git server'
    )
  }
  const appliedUpdates = []
  if (deletions.length > 0 || updates.length > 0) {
    // Check live changes before deleting or creating files, so a file that
    // someone edited during the sync is not deleted, and a file and folder
    // do not end up with the same name.
    if (deletions.length > 0) {
      await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
    }
    const beforeApplyVersion = await HistoryManager.latestVersion(projectId)
    const beforeApplySnapshot =
      beforeApplyVersion === baseVersion
        ? historySnapshot
        : await HistoryManager.getProjectSnapshot(projectId, beforeApplyVersion)

    const remainingPaths = new Set(
      Object.keys(beforeApplySnapshot).filter(
        path => beforeApplySnapshot[path]?.data
      )
    )
    const safeDeletions = []
    for (const path of deletions) {
      if (!remainingPaths.has(path)) continue
      if (
        getEntryHash(beforeApplySnapshot[path]) !==
        getEntryHash(historySnapshot[path])
      ) {
        logger.warn(
          { projectId, path },
          'Keeping file edited during GitHub sync despite remote deletion'
        )
        continue
      }
      safeDeletions.push(path)
      remainingPaths.delete(path)
    }

    const localLimit = pLimit(5)
    await Promise.all(
      safeDeletions.map(path =>
        localLimit(() => {
          return UpdateMerger.promises.deleteUpdate(
            userId,
            projectId,
            '/' + path,
            'github'
          )
        })
      )
    )

    const safeUpdates = updates.filter(path => {
      if (hasPathCollision(remainingPaths, path)) {
        logger.warn(
          { projectId, path },
          'Skipping GitHub update that collides with a local file or folder'
        )
        return false
      }
      return true
    })
    appliedUpdates.push(...safeUpdates)

    const limit = pLimit(api.maxConcurrency)
    await Promise.all(
      safeUpdates.map(path =>
        limit(async () => {
          const stream = await api.getBlobStream(
            token,
            repoFullName,
            lastSyncCommit,
            path
          )
          const baseText = await getTextInSnapshot(
            projectId,
            baseVersion,
            historySnapshot,
            path
          )
          return UpdateMerger.promises.mergeUpdate(
            userId,
            projectId,
            '/' + path,
            stream,
            'github',
            baseText
          )
        })
      )
    )
  }

  const latestVersion = await HistoryManager.latestVersion(projectId)
  if (latestVersion === baseVersion) return latestVersion

  // With other people's changes in it, the project is not what the commit
  // holds. Then keep the older version, so the next sync sends their changes.
  const latestSnapshot = await HistoryManager.getProjectSnapshot(
    projectId,
    latestVersion
  )
  const otherChanges = await hasOtherChanges({
    token,
    projectId,
    repoFullName,
    commit: lastSyncCommit,
    version: latestVersion,
    snapshot: latestSnapshot,
    blobMap,
    updates: new Set(appliedUpdates),
    blobPaths,
  })
  return otherChanges ? baseVersion : latestVersion
}

// Keep a leading UTF-8 BOM because Buffer.toString('utf8') and UpdateMerger do.
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function decodeUtf8Text(bytes) {
  if (bytes.includes(0)) return null
  try {
    return UTF8_DECODER.decode(bytes)
  } catch {
    return null
  }
}

function hasPathCollision(existingPaths, targetPath) {
  const prefix = targetPath + '/'
  for (const existing of existingPaths) {
    if (existing.startsWith(prefix)) return true
  }
  let slash = targetPath.lastIndexOf('/')
  while (slash > 0) {
    if (existingPaths.has(targetPath.slice(0, slash))) return true
    slash = targetPath.lastIndexOf('/', slash - 1)
  }
  return false
}

async function getTextInSnapshot(projectId, version, snapshot, path) {
  const data = snapshot[path]?.data
  if (!data) return ''
  if (data.content != null) return data.content
  const buffer = await HistoryManager.getProjectFileBuffer(
    projectId,
    version,
    path
  )
  return decodeUtf8Text(Buffer.from(buffer, 'base64')) ?? ''
}

async function hasOtherChanges({
  token,
  projectId,
  repoFullName,
  commit,
  version,
  snapshot,
  blobMap,
  updates,
  blobPaths,
}) {
  for (const [path, entry] of Object.entries(snapshot)) {
    if (entry?.data && !blobPaths.has(path)) return true
  }
  for (const path of blobPaths) {
    const hash = getEntryHash(snapshot[path])
    if (hash === blobMap[path]) continue
    if (!hash || !updates.has(path)) return true
    // a document is stored with \n at the end of its lines
    const stream = await api.getBlobStream(token, repoFullName, commit, path)
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const remoteText = decodeUtf8Text(Buffer.concat(chunks))
    if (remoteText == null) return true
    const data = snapshot[path]?.data
    const localText =
      data?.content != null
        ? data.content
        : decodeUtf8Text(
            Buffer.from(
              await HistoryManager.getProjectFileBuffer(
                projectId,
                version,
                path
              ),
              'base64'
            )
          )
    if (localText == null || remoteText.replace(/\r\n?/g, '\n') !== localText) {
      return true
    }
  }
  return false
}

async function buildDetachedSyncPlan({
  token,
  repoFullName,
  projectId,
  currentVersion,
  baseSnapshot,
  localSnapshot,
  remoteBlobMap,
}) {
  const cleanLocalEntries = []
  const conflictRemoteEntries = []
  const conflictLocalEntries = []
  const conflictBaseEntries = []

  let hasConflicts = false
  let hasChanges = false

  const allPaths = new Set([
    ...Object.keys(baseSnapshot || {}),
    ...Object.keys(localSnapshot || {}),
    ...Object.keys(remoteBlobMap || {}),
  ])

  for (const path of allPaths) {
    const baseHash = getEntryHash(baseSnapshot?.[path])
    const localHash = getEntryHash(localSnapshot?.[path])
    const remoteHash = remoteBlobMap?.[path] || null

    // currentVesion of the file is not known to git server, uploading blob
    let localSha = localHash
    if (localHash && localHash !== baseHash && localHash !== remoteHash) {
      let buffer
      if (localSnapshot[path].data?.content != null) {
        buffer = Buffer.from(localSnapshot[path].data.content, 'utf8').toString(
          'base64'
        )
      } else {
        buffer = await HistoryManager.getProjectFileBuffer(
          projectId,
          currentVersion,
          path
        )
      }
      localSha = await api.uploadBlob(token, repoFullName, buffer)
    }

    // OL == GH, do nothing
    if (localHash === remoteHash) continue

    if (baseHash === remoteHash) {
      // changed in OL
      hasChanges = true
      cleanLocalEntries.push({ path, sha: localSha })
      continue
    }

    if (baseHash === localHash) {
      // changed in GH
      hasChanges = true
      continue
    }
    // conflict: changed both in GH and OL
    hasChanges = true
    hasConflicts = true

    conflictRemoteEntries.push({ path, sha: remoteHash })
    conflictLocalEntries.push({ path, sha: localSha })
    conflictBaseEntries.push({ path, sha: baseHash })
  }
  return {
    cleanLocalEntries,
    conflictRemoteEntries,
    conflictLocalEntries,
    conflictBaseEntries,
    hasConflicts,
    hasChanges,
  }
}

async function createCommitFromEntries({
  token,
  repoFullName,
  parentCommit,
  entries,
  message,
}) {
  const baseTree = await api.getCommitTree(token, repoFullName, parentCommit)
  const newTree = await api.createTree(token, repoFullName, entries, baseTree)
  return api.createCommit(token, repoFullName, {
    tree: newTree,
    parents: [parentCommit],
    message,
  })
}

async function saveSyncCheckpoint(projectId, data, condition) {
  try {
    await SyncStateManager.updateProjectState(projectId, data, condition)
  } catch (checkpointErr) {
    logger.warn(
      { err: checkpointErr, projectId },
      'Failed to save GitHub sync checkpoint'
    )
  }
}

async function deleteTempBranch(token, repoFullName, tempBranchName) {
  try {
    await api.deleteBranch(token, repoFullName, tempBranchName)
  } catch (err) {
    logger.warn(
      { err, repoFullName, tempBranchName },
      'Delete temp branch failed'
    )
  }
}

async function mergeWithTempBranch(
  token,
  repoFullName,
  branchName,
  updateCommit
) {
  const tempBranchName = generateBranchName()

  await api.createBranch(token, repoFullName, tempBranchName, updateCommit)

  try {
    const mergeCommit = await api.mergeBranch(
      token,
      repoFullName,
      branchName,
      tempBranchName
    )

    await deleteTempBranch(token, repoFullName, tempBranchName)

    return { conflict: false, mergeCommit }
  } catch (err) {
    if (err instanceof GitConflictError) {
      return { conflict: true, tempBranchName }
    }
    throw err
  }
}

async function exportChangesToGit({
  token,
  projectId,
  repoFullName,
  lastSyncVersion,
  currentVersion,
  message,
  baseCommit,
}) {
  const diff = await HistoryManager.getProjectFileTreeDiff(
    projectId,
    lastSyncVersion,
    currentVersion
  )

  const { paths } = await HistoryManager.getPathsAtVersion(
    projectId,
    lastSyncVersion
  )
  const existedAtLastSync = new Set(paths)

  const deletePaths = new Set()
  const upsertPaths = new Set()

  for (const item of diff) {
    const oldPath = item.pathname

    if (item.operation === 'removed') {
      // it can happen that removed file was created after last sync
      if (existedAtLastSync.has(oldPath)) deletePaths.add(oldPath)
      continue
    }

    if (item.operation === 'renamed') {
      if (existedAtLastSync.has(oldPath)) deletePaths.add(oldPath)
      upsertPaths.add(item.newPathname)
      continue
    }
    if (item.operation === 'added' || item.operation === 'edited') {
      upsertPaths.add(oldPath)
    }
  }
  // if a file is renamed and a new file with the old name is created,
  // then the name will be in both sets, need to exclude it from deletePaths
  for (const path of upsertPaths) {
    if (deletePaths.has(path)) deletePaths.delete(path)
  }

  // this can happen when a file is created and then removed
  if (deletePaths.size === 0 && upsertPaths.size === 0) return null

  const limit = pLimit(api.maxConcurrency)
  const upsertEntries = await Promise.all(
    [...upsertPaths].map(path =>
      limit(async () => {
        const buffer = await HistoryManager.getProjectFileBuffer(
          projectId,
          currentVersion,
          path
        )
        const sha = await api.uploadBlob(token, repoFullName, buffer)
        return { path, sha }
      })
    )
  )

  // The commit can hold some of these changes already, when the last sync kept
  // the version from before it
  const blobMap = await getGitBlobMap(token, repoFullName, baseCommit)
  const deleteEntries = [...deletePaths]
    .filter(path => path in blobMap)
    .map(path => ({ path, sha: null }))
  const entries = [
    ...deleteEntries,
    ...upsertEntries.filter(({ path, sha }) => blobMap[path] !== sha),
  ]
  if (entries.length === 0) return null

  const newCommit = await createCommitFromEntries({
    token,
    repoFullName,
    parentCommit: baseCommit,
    entries,
    message,
  })

  return newCommit
}

// overleaf-YYYY-MM-DD-HHMMSS-xxxxxx: the random suffix keeps two conflicts in
// the same second from asking GitHub for a branch that already exists, which
// would stop the sync with an error.
export function generateBranchName(date = new Date()) {
  const pad = n => `${n}`.padStart(2, '0')
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `overleaf-${day}-${time}-${randomBytes(3).toString('hex')}`
}

async function getGitBlobMap(token, repoFullName, commit) {
  const blobEntries = await api.listBlobsAtCommit(token, repoFullName, commit)
  const blobMap = Object.create(null)
  for (const { path, sha } of blobEntries) {
    blobMap[path] = sha
  }
  return blobMap
}

function getEntryHash(entry) {
  if (!entry?.data) return null
  return entry.data.hash || gitBlobShaFromString(entry.data.content)
}

function gitBlobShaFromString(str) {
  if (str == null) return null
  const content = Buffer.from(str, 'utf8')
  const header = Buffer.from(`blob ${content.length}\0`, 'utf8')
  const store = Buffer.concat([header, content])

  return createHash('sha1').update(store).digest('hex')
}

function validateFileName(name) {
  if (typeof name !== 'string' || name.length === 0 || name.includes('\0'))
    return { name }

  const normalized = normalize(name)

  if (
    normalized !== name ||
    normalized.startsWith('/') ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    !SafePath.isCleanPath(name)
  )
    return { name }

  return null
}
