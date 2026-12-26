import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import ProjectGetter from '../../../../app/src/Features/Project/ProjectGetter.mjs'
import {
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
} from '../../../../shared/upload-bypass.mjs'
import StorageQuota from './StorageQuota.mjs'

function isExceeded({ usedBytes, limitBytes }, incomingBytes) {
  if (limitBytes == null) return false
  return incomingBytes > 0
    ? usedBytes + incomingBytes > limitBytes
    : usedBytes >= limitBytes
}

/**
 * Whether adding `incomingBytes` would take the user past what they may use
 * right now (see StorageQuota.getStatus). When the size is not known up front
 * (0), refuse only once the user is at the limit. Allowed uploads are added to
 * the cached usage. If usage cannot be worked out, the upload is allowed
 * rather than blocked.
 */
async function wouldExceed(userId, incomingBytes) {
  try {
    let exceeded = isExceeded(
      await StorageQuota.getStatus(userId),
      incomingBytes
    )
    if (exceeded) {
      // The figure can be some minutes old, from before the user made room
      exceeded = isExceeded(
        await StorageQuota.getStatus(userId, { fresh: true }),
        incomingBytes
      )
    }
    if (!exceeded && incomingBytes > 0) {
      await StorageQuota.addToUsage(userId, incomingBytes)
    }
    return exceeded
  } catch (err) {
    logger.err({ err, userId }, 'could not check storage quota, allowing it')
    return false
  }
}

// Close to the size of an upload, available before the body is read
function contentLength(req) {
  const raw = req.headers['content-length']
  if (typeof raw !== 'string') return 0
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return 0
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value > 0 ? value : 0
}

function isBase64EncodedUpload(req) {
  const raw = req.headers[UPLOAD_ENCODING_HEADER.toLowerCase()]
  return (
    typeof raw === 'string' &&
    raw.trim().toLowerCase() === UPLOAD_ENCODING_BASE64
  )
}

function isDeferredUpload(req) {
  return (
    req.headers[UPLOAD_CHUNK_FINALIZE_HEADER.toLowerCase()] !== undefined ||
    isBase64EncodedUpload(req) ||
    req.headers['transfer-encoding'] !== undefined ||
    contentLength(req) <= 0
  )
}

function attachRelease(req, userId, initialBytes) {
  let charged = initialBytes
  req.quotaChargedBytes = initialBytes
  req.releaseQuota = async () => {
    const bytes = charged
    charged = 0
    req.quotaChargedBytes = 0
    if (bytes > 0) await releaseUsage(userId, bytes)
  }
  return bytes => {
    charged = bytes
    req.quotaChargedBytes = bytes
  }
}

async function releaseUsage(userId, bytes) {
  if (!StorageQuota.enabled() || !userId || !(bytes > 0)) return
  try {
    await StorageQuota.subtractFromUsage(userId, bytes)
  } catch (err) {
    logger.warn({ err, userId, bytes }, 'could not release storage quota usage')
  }
}

async function releaseProjectUsage(projectId, bytes) {
  if (!StorageQuota.enabled() || !projectId || !(bytes > 0)) return
  try {
    const ownerId = await getOwnerId(projectId)
    if (ownerId) await releaseUsage(ownerId, bytes)
  } catch (err) {
    logger.warn(
      { err, projectId, bytes },
      'could not release project storage quota usage'
    )
  }
}

// A large upload arrives in parts, a base64 upload is larger on the wire than
// the file itself, and a chunked transfer has no Content-Length. Check the
// exact size once the file is decoded or assembled; until then, refuse only a
// user already at the limit.
async function uploadWouldExceed(req, userId, answer) {
  if (!isDeferredUpload(req)) {
    const bytes = contentLength(req)
    const exceeded = await wouldExceed(userId, bytes)
    if (!exceeded) attachRelease(req, userId, bytes)
    return exceeded
  }
  const setCharged = attachRelease(req, userId, 0)
  let checked = false
  req.refuseUploadOf = async bytes => {
    if (checked) return null
    checked = true
    if (await wouldExceed(userId, bytes)) return answer
    setCharged(bytes)
    return null
  }
  return await wouldExceed(userId, 0)
}

async function getOwnerId(projectId) {
  const project = await ProjectGetter.promises.getProject(projectId, {
    owner_ref: 1,
  })
  return project?.owner_ref?.toString()
}

function quotaExceededText(req) {
  return req.i18n.translate('storage_quota_exceeded')
}

// Uploads into a project count against the project owner's quota. The file
// tree uploader maps this error code to a message.
async function checkFileUpload(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const ownerId = await getOwnerId(req.params.Project_id)
  const answer = { success: false, error: 'storage-quota-exceeded' }
  if (!ownerId || !(await uploadWouldExceed(req, ownerId, answer))) {
    return next()
  }
  res.status(422).json(answer)
}

// Whether `incomingBytes` more in a project would take its owner past the limit
async function projectWouldExceed(projectId, incomingBytes) {
  if (!StorageQuota.enabled()) return false
  const ownerId = await getOwnerId(projectId)
  return Boolean(ownerId) && (await wouldExceed(ownerId, incomingBytes))
}

// Refuse with 422 when adding `incomingBytes` would take the user past their limit
async function refuseIfExceeds(req, res, userId, incomingBytes) {
  if (!StorageQuota.enabled() || !userId) return false
  if (!(await wouldExceed(userId, incomingBytes))) return false
  res.status(422).json({ success: false, error: quotaExceededText(req) })
  return true
}

// A new project uploaded as a zip file
async function checkProjectUpload(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const userId = SessionManager.getLoggedInUserId(req.session)
  const answer = { success: false, error: quotaExceededText(req) }
  if (!userId || !(await uploadWouldExceed(req, userId, answer))) {
    return next()
  }
  res.status(422).json(answer)
}

// A copy of a project counts against the quota of the user who makes it
async function checkClone(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const userId = SessionManager.getLoggedInUserId(req.session)
  if (!userId) return next()
  let projectBytes
  try {
    projectBytes = await StorageQuota.getProjectBytes(req.params.Project_id)
  } catch (err) {
    logger.err({ err }, 'could not size project for storage quota')
    return next()
  }
  if (!(await wouldExceed(userId, projectBytes))) {
    attachRelease(req, userId, projectBytes)
    return next()
  }
  // The clone dialog shows the message of a 400 response
  res.status(400).json({ message: quotaExceededText(req) })
}

// Linked files: the size is only known after fetching, so refuse only when
// the owner is already at their quota
async function checkLinkedFile(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const ownerId = await getOwnerId(req.params.project_id)
  if (!ownerId || !(await wouldExceed(ownerId, 0))) return next()
  res.status(400).json({ message: quotaExceededText(req) })
}

// For the account settings page (?fresh=true, the figure as of now) and the
// project list (the cached figure, which is cheaper)
async function getUserStorage(req, res) {
  if (!StorageQuota.enabled()) {
    return res.json({ enabled: false })
  }
  const userId = SessionManager.getLoggedInUserId(req.session)
  const status = await StorageQuota.getStatus(userId, {
    fresh: req.query.fresh === 'true',
  })
  res.json({ enabled: true, ...status })
}

// The size of each project the user owns, largest first
async function getUserProjectSizes(req, res) {
  if (!StorageQuota.enabled()) {
    return res.json({ projects: [] })
  }
  const userId = SessionManager.getLoggedInUserId(req.session)
  const projects = await StorageQuota.getProjectSizes(userId)
  res.json({ projects })
}

export default {
  isEnabled: () => StorageQuota.enabled(),
  wouldExceed,
  releaseUsage,
  releaseProjectUsage,
  checkFileUpload: expressify(checkFileUpload),
  checkProjectUpload: expressify(checkProjectUpload),
  refuseIfExceeds,
  projectWouldExceed,
  checkClone: expressify(checkClone),
  checkLinkedFile: expressify(checkLinkedFile),
  getUserStorage: expressify(getUserStorage),
  getUserProjectSizes: expressify(getUserProjectSizes),
}
