import fs from 'node:fs'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { promiseMapWithLimit } from '@overleaf/promise-utils'
import {
  db,
  ObjectId,
  getCollectionInternal,
} from '../../../../app/src/infrastructure/mongodb.mjs'
import RedisWrapper from '../../../../app/src/infrastructure/RedisWrapper.mjs'
import HistoryManager from '../../../../app/src/Features/History/HistoryManager.mjs'

const MB = 1024 * 1024

// Usage is expensive to work out, so it is cached for a few minutes, and
// uploads that get through are added to the cached figure straight away.
const USAGE_CACHE_SECONDS = 5 * 60

// Free disk space changes slowly, so it is checked at most once a minute
const DISK_CHECK_MS = 60 * 1000

let rclient
function getClient() {
  if (!rclient) {
    rclient = RedisWrapper.client('storageQuota')
  }
  return rclient
}

const usageKey = userId => `storage-usage:${userId}`

function enabled() {
  return Settings.storageQuota?.defaultMB > 0
}

// With a maximum above the default quota, users may go past their quota, up
// to the maximum, while the server's disk has room
function flexible() {
  const { defaultMB, maxMB } = Settings.storageQuota
  return maxMB > defaultMB
}

// Per-user quotas set by admins (scripts/set_storage_quota.mjs) live in their
// own collection, so the user model is left alone.
async function getQuotaOverrides() {
  return await getCollectionInternal('storageQuotas')
}

/**
 * The user's quota in bytes, or null for no limit. An admin-set quota of
 * 0 MB means no limit.
 */
async function getQuotaBytes(userId) {
  const overrides = await getQuotaOverrides()
  const override = await overrides.findOne({ userId: new ObjectId(userId) })
  const quotaMB = override?.quotaMB ?? Settings.storageQuota.defaultMB
  return quotaMB > 0 ? quotaMB * MB : null
}

/**
 * The user's limits in bytes, or nulls for no limit:
 * - quotaBytes: the space that is always theirs;
 * - maxBytes: how far they may go past it while the disk has room (the same
 *   as quotaBytes when storage is not flexible).
 */
async function getLimits(userId) {
  const quotaBytes = await getQuotaBytes(userId)
  if (quotaBytes == null) return { quotaBytes: null, maxBytes: null }
  const maxBytes = flexible()
    ? Math.max(quotaBytes, Settings.storageQuota.maxMB * MB)
    : quotaBytes
  return { quotaBytes, maxBytes }
}

let diskCheck = null

/**
 * Whether the disk that holds the project files has less free space than the
 * reserve. If it can't be checked, it counts as having room.
 */
async function isServerLowOnSpace() {
  const now = Date.now()
  if (diskCheck && now - diskCheck.checkedAt < DISK_CHECK_MS) {
    return diskCheck.low
  }
  let low = false
  try {
    const { blocks, bavail, bsize } = await fs.promises.statfs(
      Settings.storageQuota.diskPath
    )
    const reserve = Settings.storageQuota.diskReservePercent / 100
    low = bavail * bsize < blocks * bsize * reserve
  } catch (err) {
    logger.warn({ err }, 'could not check free disk space for storage')
  }
  diskCheck = { checkedAt: now, low }
  return low
}

async function setQuotaMB(userId, quotaMB) {
  const overrides = await getQuotaOverrides()
  if (quotaMB == null) {
    await overrides.deleteOne({ userId: new ObjectId(userId) })
  } else {
    await overrides.updateOne(
      { userId: new ObjectId(userId) },
      { $set: { quotaMB, updatedAt: new Date() } },
      { upsert: true }
    )
  }
}

function collectFileHashes(folder, hashes = []) {
  for (const file of folder?.fileRefs || []) {
    if (file.hash) hashes.push(file.hash)
  }
  for (const child of folder?.folders || []) {
    collectFileHashes(child, hashes)
  }
  return hashes
}

// Bytes used by the current files (not their history) of the given projects
async function getFileBytes(projects) {
  const sizes = await promiseMapWithLimit(5, projects, async project => {
    const historyId = project.overleaf?.history?.id
    const hashes = collectFileHashes(project.rootFolder?.[0])
    if (historyId == null || hashes.length === 0) return 0
    const stats = await HistoryManager.promises.getBlobStats(historyId, hashes)
    return stats.totalBytes
  })
  return sizes.reduce((sum, bytes) => sum + bytes, 0)
}

// Bytes used by the current text of the documents in the given projects
async function getDocBytes(projectIds) {
  if (projectIds.length === 0) return 0
  const [result] = await db.docs
    .aggregate([
      { $match: { project_id: { $in: projectIds }, deleted: { $ne: true } } },
      {
        $group: {
          _id: null,
          bytes: {
            $sum: {
              $reduce: {
                input: { $ifNull: ['$lines', []] },
                initialValue: 0,
                in: { $add: ['$$value', { $strLenBytes: '$$this' }, 1] },
              },
            },
          },
        },
      },
    ])
    .toArray()
  return result?.bytes || 0
}

const PROJECT_FIELDS = { _id: 1, rootFolder: 1, 'overleaf.history.id': 1 }

/** Bytes used by one project's current files and documents. */
async function getProjectBytes(projectId) {
  const project = await db.projects.findOne(
    { _id: new ObjectId(projectId) },
    { projection: PROJECT_FIELDS }
  )
  if (!project) return 0
  const [files, docs] = await Promise.all([
    getFileBytes([project]),
    getDocBytes([project._id]),
  ])
  return files + docs
}

/**
 * Bytes used by all projects the user owns, including archived and trashed
 * ones. Deleted projects do not count.
 */
async function computeUsage(userId) {
  const projects = await db.projects
    .find({ owner_ref: new ObjectId(userId) }, { projection: PROJECT_FIELDS })
    .toArray()
  const [files, docs] = await Promise.all([
    getFileBytes(projects),
    getDocBytes(projects.map(project => project._id)),
  ])
  return files + docs
}

async function getUsage(userId, { fresh = false } = {}) {
  const client = getClient()
  if (!fresh) {
    const cached = await client.get(usageKey(userId))
    if (cached != null && String(cached).trim() !== '') {
      const value = Number(cached)
      if (Number.isFinite(value) && value >= 0) return value === 0 ? 0 : value
    }
  }
  const usage = await computeUsage(userId)
  await client.set(usageKey(userId), usage, 'EX', USAGE_CACHE_SECONDS)
  return usage
}

// Only add to a cached figure: creating the key here would leave it without
// an expiry, and a missing figure is computed afresh anyway.
const INCREMENT_IF_CACHED = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return redis.call('INCRBY', KEYS[1], ARGV[1])
end
return false`

const DECREMENT_IF_CACHED = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  local next = redis.call('INCRBY', KEYS[1], -tonumber(ARGV[1]))
  if next < 0 then
    local ttl = redis.call('PTTL', KEYS[1])
    if ttl > 0 then
      redis.call('SET', KEYS[1], 0, 'PX', ttl)
    else
      redis.call('SET', KEYS[1], 0)
    end
    return 0
  end
  return next
end
return false`

function normalizeUsageDelta(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return 0
  const rounded = Math.ceil(value)
  return Number.isSafeInteger(rounded) ? rounded : 0
}

// Count an upload that was allowed, until the cached usage is next refreshed
async function addToUsage(userId, bytes) {
  const amount = normalizeUsageDelta(bytes)
  if (amount > 0) {
    await getClient().eval(INCREMENT_IF_CACHED, 1, usageKey(userId), amount)
  }
}

// Roll back cached usage when an allowed operation is refused later or fails
async function subtractFromUsage(userId, bytes) {
  const amount = normalizeUsageDelta(bytes)
  if (amount > 0) {
    await getClient().eval(DECREMENT_IF_CACHED, 1, usageKey(userId), amount)
  }
}

/**
 * How much the user uses and may use. `limitBytes` is what they may use right
 * now: up to `maxBytes` while the disk has room, only `quotaBytes` when the
 * server is low on space. Nulls mean no limit.
 *
 * @returns {Promise<{usedBytes: number, quotaBytes: number|null, maxBytes: number|null, limitBytes: number|null, serverLowOnSpace: boolean}>}
 */
async function getStatus(userId, options) {
  const [usedBytes, { quotaBytes, maxBytes }, serverLowOnSpace] =
    await Promise.all([
      getUsage(userId, options),
      getLimits(userId),
      flexible() ? isServerLowOnSpace() : false,
    ])
  const limitBytes = serverLowOnSpace ? quotaBytes : maxBytes
  return { usedBytes, quotaBytes, maxBytes, limitBytes, serverLowOnSpace }
}

const SIZE_FIELDS = {
  ...PROJECT_FIELDS,
  name: 1,
  trashed: 1,
  archived: 1,
  lastUpdated: 1,
}

/**
 * The size of each project the user owns, largest first, so that they can
 * see what to delete when they need space.
 */
async function getProjectSizes(userId) {
  const owner = new ObjectId(userId)
  const projects = await db.projects
    .find({ owner_ref: owner }, { projection: SIZE_FIELDS })
    .toArray()
  const fileBytes = await promiseMapWithLimit(5, projects, project =>
    getFileBytes([project])
  )
  const docBytes = new Map()
  if (projects.length > 0) {
    const perProject = await db.docs
      .aggregate([
        {
          $match: {
            project_id: { $in: projects.map(project => project._id) },
            deleted: { $ne: true },
          },
        },
        {
          $group: {
            _id: '$project_id',
            bytes: {
              $sum: {
                $reduce: {
                  input: { $ifNull: ['$lines', []] },
                  initialValue: 0,
                  in: { $add: ['$$value', { $strLenBytes: '$$this' }, 1] },
                },
              },
            },
          },
        },
      ])
      .toArray()
    for (const { _id, bytes } of perProject) {
      docBytes.set(_id.toString(), bytes)
    }
  }
  const has = (list, id) => (list || []).some(entry => entry.equals?.(id))
  return projects
    .map((project, i) => ({
      id: project._id.toString(),
      name: project.name,
      bytes: fileBytes[i] + (docBytes.get(project._id.toString()) || 0),
      trashed: has(project.trashed, owner),
      archived: has(project.archived, owner),
      lastUpdated: project.lastUpdated,
    }))
    .sort((a, b) => b.bytes - a.bytes)
}

export default {
  enabled,
  flexible,
  getStatus,
  getLimits,
  getProjectSizes,
  isServerLowOnSpace,
  getUsage,
  getQuotaBytes,
  setQuotaMB,
  getProjectBytes,
  addToUsage,
  subtractFromUsage,
  collectFileHashes,
}
