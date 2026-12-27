import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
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
import DocstoreManager from '../../../../app/src/Features/Docstore/DocstoreManager.mjs'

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

// Admin overrides live in their own collection.
async function getQuotaOverrides() {
  return await getCollectionInternal('storageQuotas')
}

async function getQuotaOverrideMB(userId) {
  const overrides = await getQuotaOverrides()
  const override = await overrides.findOne({ userId: new ObjectId(userId) })
  return override?.quotaMB ?? null
}

/**
 * The user's quota in bytes, or null for no limit. An admin-set quota of
 * 0 MB means no limit.
 */
async function getQuotaBytes(userId) {
  const quotaMB =
    (await getQuotaOverrideMB(userId)) ?? Settings.storageQuota.defaultMB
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
async function getDocBytesByProject(projectIds) {
  if (projectIds.length === 0) return new Map()
  const rows = await db.docs
    .aggregate([
      { $match: { project_id: { $in: projectIds }, deleted: { $ne: true } } },
      {
        $group: {
          _id: '$project_id',
          archivedDocIds: {
            $push: { $cond: ['$inS3', '$_id', '$$REMOVE'] },
          },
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
  const archivedDocs = rows.flatMap(({ _id, archivedDocIds }) =>
    archivedDocIds.map(docId => ({ projectId: _id, docId }))
  )
  const bytesByProject = new Map(
    rows.map(row => [row._id.toString(), row.bytes])
  )
  await promiseMapWithLimit(5, archivedDocs, async ({ projectId, docId }) => {
    const { lines } = await DocstoreManager.promises.getDoc(projectId, docId, {
      peek: true,
    })
    const bytes = lines.reduce(
      (sum, line) => sum + Buffer.byteLength(line) + 1,
      0
    )
    const key = projectId.toString()
    bytesByProject.set(key, bytesByProject.get(key) + bytes)
  })
  return bytesByProject
}

async function getDocBytes(projectIds) {
  const bytesByProject = await getDocBytesByProject(projectIds)
  let total = 0
  for (const bytes of bytesByProject.values()) total += bytes
  return total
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

function readBalance(cached) {
  if (cached?.startsWith('{')) return JSON.parse(cached)
  return null
}

function usedBytes(balance) {
  const now = Date.now()
  return Object.values(balance.reservations).reduce(
    (usage, { bytes, expiresAt }) => usage + (expiresAt > now ? bytes : 0),
    balance.usage
  )
}

async function getUsage(userId, { fresh = false, refresh = false } = {}) {
  const client = getClient()
  const key = usageKey(userId)
  const startedAt = Date.now()
  const recount = fresh || refresh
  while (true) {
    const cached = await client.get(key)
    const balance = readBalance(cached)
    // Older entries are a byte count with a fixed Redis expiry.
    if (!balance && !recount && cached?.trim()) {
      const usage = Number(cached)
      if (Number.isFinite(usage) && usage >= 0) return usage || 0
    }
    const countedAt = Date.now()
    if (
      balance &&
      balance.countedAt > countedAt - USAGE_CACHE_SECONDS * 1000 &&
      (!recount || balance.countedAt > startedAt)
    ) {
      return fresh ? balance.usage : usedBytes(balance)
    }
    const usage = await computeUsage(userId)
    const current = await client.eval(
      REFRESH_BALANCE,
      1,
      key,
      balance?.revision ?? '',
      usage,
      countedAt,
      randomUUID(),
      USAGE_CACHE_SECONDS
    )
    if (current) {
      const refreshed = readBalance(current)
      return fresh ? refreshed.usage : usedBytes(refreshed)
    }
  }
}

const READ_BALANCE = `
local current = redis.call('GET', KEYS[1])
local balance
if current and string.sub(current, 1, 1) == '{' then
  balance = cjson.decode(current)
end
`

// Uploads can reserve or renew during the count. Retry if an operation settled
// during the count, as it may have changed the stored data.
const REFRESH_BALANCE = `
${READ_BALANCE}
if (balance and balance.revision or '') ~= ARGV[1] then return false end
balance = balance or { reservations = {} }
balance.usage = tonumber(ARGV[2])
balance.countedAt = tonumber(ARGV[3])
balance.revision = ARGV[4]
for _, reservation in pairs(balance.reservations) do
  reservation.recounted = true
end
local next = cjson.encode(balance)
redis.call('SET', KEYS[1], next, 'EX', ARGV[5])
return next`

const RESERVE_IF_CACHED = `
${READ_BALANCE}
if not balance then return -1 end
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
if (balance.countedAt or 0) <= now - tonumber(ARGV[4]) * 1000 then
  return -1
end
local bytes = tonumber(ARGV[1])
local next = balance.usage + bytes
for id, reservation in pairs(balance.reservations) do
  if reservation.expiresAt > now then
    next = next + reservation.bytes
  else
    balance.reservations[id] = nil
  end
end
local limit = tonumber(ARGV[2])
if limit and next > limit then return 1 end
balance.reservations[ARGV[3]] = {
  bytes = bytes, expiresAt = now + tonumber(ARGV[4]) * 1000
}
redis.call('SET', KEYS[1], cjson.encode(balance), 'EX', ARGV[4])
return 0`

const SETTLE_IF_RESERVED = `
${READ_BALANCE}
local reservation = balance and balance.reservations[ARGV[2]]
if reservation then
  balance.reservations[ARGV[2]] = nil
  local retained = tonumber(ARGV[1])
  if not retained or reservation.recounted then
    balance.countedAt = 0
  elseif retained > 0 then
    balance.usage = balance.usage + retained
  end
  balance.revision = ARGV[2]
  redis.call('SET', KEYS[1], cjson.encode(balance), 'EX', ARGV[3])
end
`

const RENEW_IF_RESERVED = `
${READ_BALANCE}
local reservation = balance and balance.reservations[ARGV[1]]
if reservation then
  local time = redis.call('TIME')
  local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
  reservation.expiresAt = now + tonumber(ARGV[2]) * 1000
  redis.call('SET', KEYS[1], cjson.encode(balance), 'EX', ARGV[2])
end
`

function normalizeUsageDelta(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return 0
  const rounded = Math.ceil(value)
  return Number.isSafeInteger(rounded) ? rounded : 0
}

// Check the limit and reserve the bytes in the same Redis command.
async function addToUsage(userId, bytes, limitBytes, reservationId) {
  const amount = normalizeUsageDelta(bytes)
  if (amount === 0) return false
  const client = getClient()
  const key = usageKey(userId)
  while (true) {
    const result = await client.eval(
      RESERVE_IF_CACHED,
      1,
      key,
      amount,
      limitBytes ?? '',
      reservationId,
      USAGE_CACHE_SECONDS
    )
    if (result !== -1) return result === 1
    await getUsage(userId, { refresh: true })
  }
}

// Move stored bytes to settled usage, or invalidate the count if their size is
// unknown. A count made during the reservation may already include the bytes.
async function settleUsage(userId, retainedBytes, reservationId) {
  await getClient().eval(
    SETTLE_IF_RESERVED,
    1,
    usageKey(userId),
    retainedBytes === null ? '' : normalizeUsageDelta(retainedBytes),
    reservationId,
    USAGE_CACHE_SECONDS
  )
}

async function renewUsage(userId, reservationId) {
  await getClient().eval(
    RENEW_IF_RESERVED,
    1,
    usageKey(userId),
    reservationId,
    USAGE_CACHE_SECONDS
  )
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
  const docBytes = await getDocBytesByProject(
    projects.map(project => project._id)
  )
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
  getQuotaOverrideMB,
  setQuotaMB,
  getProjectBytes,
  addToUsage,
  settleUsage,
  renewUsage,
  collectFileHashes,
}
