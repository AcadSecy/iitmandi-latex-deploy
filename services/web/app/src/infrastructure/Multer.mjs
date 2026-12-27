import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import crypto from 'node:crypto'
import multer from 'multer'
import lodash from 'lodash'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { getRawReqInput } from '@overleaf/validation-tools'

const defaultsDeep = lodash.defaultsDeep

export { multer }

/* multer upload handler with automatic cleanup to work around
 * https://github.com/expressjs/multer/issues/259
 */

function filenameWithCleanup(uploadDir) {
  return function (req, file, cb) {
    const name = crypto.randomUUID()
    // add an event handler to clean up files on aborted requests
    req.once('close', () => {
      if (!req.complete) {
        const uploadPath = Path.join(uploadDir, name)
        fs.unlink(uploadPath, err => {
          if (err && err.code !== 'ENOENT') {
            logger.warn(
              { err, uploadPath },
              'error deleting uploaded file on multer cleanup'
            )
          }
        })
      }
    })
    cb(null, name)
  }
}

export function multerUploadHandler(options = {}) {
  const mergedOptions = defaultsDeep({}, options, Settings.multerOptions)
  const { dest, ...multerConfig } = mergedOptions
  // replace dest parameter with custom storage that cleans up leaked files
  if (dest) {
    const storage = multer.diskStorage({
      destination: dest,
      filename: filenameWithCleanup(dest),
    })
    const handleFile = storage._handleFile.bind(storage)
    storage._handleFile = (req, file, callback) => {
      handleFile(req, file, (err, info) => {
        if (isDiskFullError(err) && file.path) {
          // Multer removes finished uploads, but drops this failed file
          // from its cleanup list when the storage callback reports an error.
          return safeUnlink(file.path).then(() => callback(err))
        }
        callback(err, info)
      })
    }
    multerConfig.storage = storage
  }
  return multer(multerConfig)
}

export function isDiskFullError(error) {
  let current = error
  const seen = new Set()
  while (current && typeof current === 'object' && !seen.has(current)) {
    if (current.code === 'ENOSPC') {
      return true
    }
    seen.add(current)
    current = current.cause
  }
  return false
}

/* remove the uploaded file when an error reaches the end of the route,
 * so route handlers don't each have to unlink on every error path
 */
export function multerErrorHandler(err, req, res, next) {
  if (req.file?.path) {
    fs.unlink(req.file.path, unlinkErr => {
      if (unlinkErr && unlinkErr.code !== 'ENOENT') {
        logger.warn(
          { err: unlinkErr, uploadPath: req.file.path },
          'error deleting uploaded file on multer error cleanup'
        )
      }
    })
  }
  const sendResponseOrNext = () => {
    if (isDiskFullError(err) && !res.headersSent) {
      logger.error({ err }, 'disk full while handling upload')
      return res.status(507).json({
        success: false,
        error: getRawReqInput(req).params?.Project_id
          ? 'upload_disk_full'
          : req.i18n?.translate?.('upload_disk_full') ||
            'There isn’t enough space on the server to save this upload. Please try again later or tell an administrator.',
      })
    }
    next(err)
  }
  if (typeof req.releaseQuota === 'function') {
    return Promise.resolve(req.releaseQuota())
      .catch(() => {})
      .then(sendResponseOrNext)
      .catch(next)
  }
  return sendResponseOrNext()
}

function getUploadEncodingHeader(req) {
  const value =
    typeof req.get === 'function'
      ? req.get('x-overleaf-upload-encoding')
      : req.headers?.['x-overleaf-upload-encoding']
  if (typeof value !== 'string') {
    return null
  }
  const normalized = value.trim().toLowerCase()
  return normalized || null
}

function decodeStrictBase64(text) {
  const clean = text.replace(/[ \t\r\n]+/g, '')
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
    return null
  }
  return Buffer.from(clean, 'base64')
}

async function safeUnlink(filePath) {
  if (!filePath) return
  try {
    await fsPromises.unlink(filePath)
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      logger.warn(
        { err, uploadPath: filePath },
        'error deleting temporary upload file'
      )
    }
  }
}

/**
 * Decodes a base64-encoded `qqfile` stored by multer when the browser marked
 * the request with `X-Overleaf-Upload-Encoding: base64` to bypass proxy
 * body-pattern and rule-200004 filters.
 */
export async function decodeEncodedUpload(req, res, next) {
  if (getUploadEncodingHeader(req) !== 'base64' || !req.file?.path) {
    return next()
  }
  const encodedPath = req.file.path
  let decodedPath
  try {
    const raw = await fsPromises.readFile(encodedPath, 'utf8')
    const decoded = decodeStrictBase64(raw)
    if (decoded === null) {
      await safeUnlink(encodedPath)
      return res
        .status(400)
        .json({ success: false, error: 'invalid_upload_encoding' })
    }
    const dir = Path.dirname(encodedPath)
    const decodedFilename = crypto.randomUUID()
    decodedPath = Path.join(dir, decodedFilename)
    await fsPromises.writeFile(decodedPath, decoded)
    await safeUnlink(encodedPath)
    req.file.path = decodedPath
    req.file.size = decoded.length
    if ('filename' in req.file) {
      req.file.filename = decodedFilename
    }
    return next()
  } catch (err) {
    await Promise.all([safeUnlink(decodedPath), safeUnlink(encodedPath)])
    return next(err)
  }
}
