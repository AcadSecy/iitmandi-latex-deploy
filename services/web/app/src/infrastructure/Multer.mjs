import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import crypto from 'node:crypto'
import multer from 'multer'
import lodash from 'lodash'
import Settings from '@overleaf/settings'
import logger from '@overleaf/logger'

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
    multerConfig.storage = multer.diskStorage({
      destination: dest,
      filename: filenameWithCleanup(dest),
    })
  }
  return multer(multerConfig)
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
  if (typeof req.releaseQuota === 'function') {
    Promise.resolve(req.releaseQuota())
      .catch(() => {})
      .finally(() => next(err))
    return
  }
  next(err)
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
