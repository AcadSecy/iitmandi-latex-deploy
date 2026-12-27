import { randomUUID } from 'node:crypto'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import Settings from '@overleaf/settings'
import { ObjectId } from 'mongodb'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import DocumentUpdaterHandler from '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs'
import ProjectGetter from '../../../../app/src/Features/Project/ProjectGetter.mjs'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'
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
async function reserveUsage(userId, incomingBytes) {
  try {
    const reservationId = randomUUID()
    const wouldExceed = async options => {
      const status = await StorageQuota.getStatus(userId, options)
      if (isExceeded(status, incomingBytes)) return true
      if (incomingBytes <= 0) return false
      return await StorageQuota.addToUsage(
        userId,
        incomingBytes,
        status.limitBytes,
        reservationId
      )
    }
    // Recount before refusing, even if other uploads are still reserved.
    if ((await wouldExceed()) && (await wouldExceed({ refresh: true }))) {
      return { exceeded: true, charged: 0 }
    }
    if (incomingBytes <= 0) return { exceeded: false, charged: 0 }
    // Nobody may be left to release it, so it is not renewed for ever.
    const renewUntil = Date.now() + 60 * 60_000
    const timer = setInterval(() => {
      if (Date.now() > renewUntil) return clearInterval(timer)
      StorageQuota.renewUsage(userId, reservationId).catch(err => {
        logger.warn({ err, userId }, 'could not renew storage reservation')
      })
    }, 60_000)
    timer.unref()
    let settled = false
    // A null size means the operation may have written data before it failed.
    const release = async (retainedBytes = 0) => {
      if (settled) return
      settled = true
      clearInterval(timer)
      try {
        await StorageQuota.settleUsage(
          userId,
          retainedBytes === null
            ? null
            : Math.min(incomingBytes, retainedBytes),
          reservationId
        )
      } catch (err) {
        logger.warn({ err, userId }, 'could not settle storage reservation')
      }
    }
    return { exceeded: false, charged: incomingBytes, release }
  } catch (err) {
    logger.err({ err, userId }, 'could not check storage quota, allowing it')
    return { exceeded: false, charged: 0 }
  }
}

async function isAtLimit(userId) {
  const { exceeded } = await reserveUsage(userId, 0)
  return exceeded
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
    /^multipart\/form-data\b/i.test(req.headers['content-type'] || '') ||
    req.headers[UPLOAD_CHUNK_FINALIZE_HEADER.toLowerCase()] !== undefined ||
    isBase64EncodedUpload(req) ||
    req.headers['transfer-encoding'] !== undefined ||
    contentLength(req) <= 0
  )
}

function attachRelease(
  req,
  res,
  reservation = { charged: 0 },
  started = false
) {
  let closed = res.destroyed
  req.startQuotaUsage = () => {
    if (closed) return false
    started = true
    return true
  }
  req.quotaChargedBytes = reservation.charged
  req.releaseQuota = async (retainedBytes = 0) => {
    const { release } = reservation
    reservation = { charged: 0 }
    req.quotaChargedBytes = 0
    await release?.(retainedBytes)
  }
  req.commitQuota = (retainedBytes = Infinity) =>
    req.releaseQuota(retainedBytes)
  // A later middleware can reject a request before the upload handler runs.
  res.on('finish', () => {
    closed = true
    return req.releaseQuota?.()
  })
  const close = () => {
    closed = true
    if (!started) return req.releaseQuota?.()
  }
  res.on('close', close)
  if (closed) void close()
  return result => {
    if (closed) return result.release?.()
    reservation = result
    req.quotaChargedBytes = result.charged
  }
}

// Multipart framing and base64 make the request larger than the file.
// Check the size once the file is read, decoded or assembled.
async function uploadWouldExceed(req, res, userId, answer) {
  if (!isDeferredUpload(req)) {
    const reservation = await reserveUsage(userId, contentLength(req))
    if (!reservation.exceeded) attachRelease(req, res, reservation)
    return reservation.exceeded
  }
  const setReservation = attachRelease(req, res)
  let checked = false
  req.refuseUploadOf = async bytes => {
    if (checked) return null
    checked = true
    const reservation = await reserveUsage(userId, bytes)
    if (reservation.exceeded) return answer
    await setReservation(reservation)
    return null
  }
  return await isAtLimit(userId)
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
  if (!ownerId || !(await uploadWouldExceed(req, res, ownerId, answer))) {
    return next()
  }
  res.status(422).json(answer)
}

// Whether `incomingBytes` more in a project would take its owner past the limit
async function reserveProjectUsage(projectId, incomingBytes) {
  if (!StorageQuota.enabled()) return { exceeded: false }
  const ownerId = await getOwnerId(projectId)
  if (!ownerId) return { exceeded: false }
  return await reserveUsage(ownerId, incomingBytes)
}

// Refuse with 422 when adding `incomingBytes` would take the user past their limit
async function refuseIfExceeds(req, res, userId, incomingBytes, beforeRefusal) {
  if (!StorageQuota.enabled() || !userId) return false
  const reservation = await reserveUsage(userId, incomingBytes)
  if (!reservation.exceeded) {
    attachRelease(req, res, reservation, true)
    return false
  }
  await beforeRefusal?.()
  res.status(422).json({ success: false, error: quotaExceededText(req) })
  return true
}

// A new project uploaded as a zip file
async function checkProjectUpload(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const userId = SessionManager.getLoggedInUserId(req.session)
  const answer = { success: false, error: quotaExceededText(req) }
  if (!userId || !(await uploadWouldExceed(req, res, userId, answer))) {
    return next()
  }
  res.status(422).json(answer)
}

// A copy of a project counts against the quota of the user who makes it
async function checkClone(req, res, next) {
  if (!StorageQuota.enabled()) return next()
  const userId = SessionManager.getLoggedInUserId(req.session)
  if (!userId) return next()
  const projectId = req.params.Project_id
  let reservation
  try {
    const projectBytes = await StorageQuota.getProjectBytes(projectId)
    reservation = await reserveUsage(userId, projectBytes)
    if (reservation.exceeded) {
      // The copy uses the text in the editor, which may be shorter.
      await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
      const savedBytes = await StorageQuota.getProjectBytes(projectId)
      reservation = await reserveUsage(userId, savedBytes)
    }
  } catch (err) {
    logger.err({ err }, 'could not size project for storage quota')
    if (!reservation?.exceeded) return next()
  }
  if (!reservation.exceeded) {
    attachRelease(req, res, reservation)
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
  if (!ownerId || !(await isAtLimit(ownerId))) return next()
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

async function getAdminStorage(req, res) {
  if (!StorageQuota.enabled()) return res.json({ enabled: false })
  const { userId } = req.params
  if (
    !ObjectId.isValid(userId) ||
    !(await UserGetter.promises.getUser(userId, { _id: 1 }))
  ) {
    return res.sendStatus(404)
  }
  const [quotaMB, usedBytes] = await Promise.all([
    StorageQuota.getQuotaOverrideMB(userId),
    StorageQuota.getUsage(userId, { fresh: true }),
  ])
  res.json({
    enabled: true,
    quotaMB,
    defaultMB: Settings.storageQuota.defaultMB,
    // How far everybody may go while the server has room
    maxMB: StorageQuota.flexible() ? Settings.storageQuota.maxMB : null,
    usedBytes,
  })
}

async function setAdminStorage(req, res) {
  if (!StorageQuota.enabled()) return res.sendStatus(404)
  const input = req.body?.quotaMB
  const value = typeof input === 'string' ? input.trim() : undefined
  const quotaMB = value === '' ? null : Number(value)
  if (
    quotaMB !== null &&
    (!/^\d+$/.test(value) || !Number.isSafeInteger(quotaMB))
  ) {
    return res.status(422).json({
      message: req.i18n.translate('storage_limit_invalid'),
    })
  }

  const { userId } = req.params
  if (
    !ObjectId.isValid(userId) ||
    !(await UserGetter.promises.getUser(userId, { _id: 1 }))
  ) {
    return res.sendStatus(404)
  }
  await StorageQuota.setQuotaMB(userId, quotaMB)
  const actorUserId = SessionManager.getLoggedInUserId(req.session)
  logger.info({ actorUserId, userId, quotaMB }, 'updated user storage quota')
  res.json({ quotaMB })
}

export default {
  isEnabled: () => StorageQuota.enabled(),
  reserveUsage,
  checkFileUpload: expressify(checkFileUpload),
  checkProjectUpload: expressify(checkProjectUpload),
  refuseIfExceeds,
  reserveProjectUsage,
  checkClone: expressify(checkClone),
  checkLinkedFile: expressify(checkLinkedFile),
  getUserStorage: expressify(getUserStorage),
  getUserProjectSizes: expressify(getUserProjectSizes),
  getAdminStorage: expressify(getAdminStorage),
  setAdminStorage: expressify(setAdminStorage),
}
