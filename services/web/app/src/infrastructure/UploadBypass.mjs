import crypto from 'node:crypto'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import SessionManager from '../Features/Authentication/SessionManager.mjs'
import {
  UPLOAD_CHUNK_ENCODED_MAX_BYTES,
  UPLOAD_CHUNK_FINALIZE_HEADER,
  UPLOAD_CHUNK_ID_HEADER,
  UPLOAD_CHUNK_INDEX_HEADER,
  UPLOAD_CHUNK_MAX_TOTAL,
  UPLOAD_CHUNK_RAW_BYTES,
  UPLOAD_CHUNK_TOTAL_HEADER,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '../../../shared/upload-bypass.mjs'
import { multer, multerUploadHandler } from './Multer.mjs'
import { getRawReqInput } from './Validation.mjs'

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('express').NextFunction} NextFunction
 */

export const CHUNK_STALE_AGE_MS = 60 * 60 * 1000
export const CHUNK_CLEANUP_INTERVAL_MS = 10 * 60 * 1000
// The upload dialog takes 180 files at once and sends the parts of all of them
// before it finishes the first, and each file sent in parts has at least two.
export const MAX_UNFINISHED_PARTS_PER_USER = 400

const CANONICAL_UUID_RX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NON_NEGATIVE_INT_RX = /^\d+$/
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

let lastChunkCleanupAt = 0

/**
 * @param {Request} req
 * @param {string} name
 * @returns {string | undefined}
 */
function getHeader(req, name) {
  const value =
    typeof req.get === 'function'
      ? req.get(name)
      : req.headers?.[name.toLowerCase()]
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : undefined
  }
  return typeof value === 'string' ? value : undefined
}

/**
 * @param {Request} req
 * @param {string} name
 * @returns {string | null}
 */
function getNormalizedHeader(req, name) {
  const value = getHeader(req, name)
  if (value === undefined) {
    return null
  }
  const normalized = value.trim().toLowerCase()
  return normalized || null
}

/**
 * Decodes UTF-8 upload metadata sent in canonical unpadded base64url (what
 * browsers send: a multipart filename containing '=' is refused by the
 * proxy, and busboy cuts a filename at '/') or canonical padded standard
 * base64 (what browsers sent before; still accepted for pages loaded
 * earlier). Anything else returns null.
 *
 * @param {string} value
 * @returns {string | null}
 */
export function decodeStrictBase64Utf8(value) {
  if (typeof value !== 'string') {
    return null
  }
  if (value.length === 0) {
    return ''
  }
  let bytes
  if (/^[A-Za-z0-9_-]+$/.test(value)) {
    if (value.length % 4 === 1) {
      return null
    }
    bytes = Buffer.from(value, 'base64url')
    if (bytes.toString('base64url') !== value) {
      return null
    }
  } else if (value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    bytes = Buffer.from(value, 'base64')
    if (bytes.toString('base64') !== value) {
      return null
    }
  } else {
    return null
  }
  try {
    return utf8Decoder.decode(bytes)
  } catch {
    return null
  }
}

/**
 * @param {string | undefined | null} filePath
 */
async function safeUnlink(filePath) {
  if (!filePath) return
  try {
    await fsPromises.unlink(filePath)
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err)?.code !== 'ENOENT') {
      logger.warn(
        { err, uploadPath: filePath },
        'error deleting temporary upload file'
      )
    }
  }
}

/**
 * @param {string | undefined} raw
 * @returns {number | null}
 */
function parseStrictInteger(raw) {
  if (typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!NON_NEGATIVE_INT_RX.test(trimmed)) {
    return null
  }
  const parsed = Number(trimmed)
  return Number.isSafeInteger(parsed) ? parsed : null
}

/**
 * @param {string | undefined} raw
 * @returns {string | null}
 */
function parseCanonicalUuid(raw) {
  if (typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!CANONICAL_UUID_RX.test(trimmed)) {
    return null
  }
  return trimmed.toLowerCase()
}

/**
 * @param {Request} req
 * @returns {string | null}
 */
function getAuthenticatedUserId(req) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  if (userId === null || userId === undefined || userId === false) {
    return null
  }
  const normalized = String(userId).trim()
  return normalized || null
}

/**
 * @param {string} uploadFolder
 * @param {string} uploadId
 * @returns {{ chunksRoot: string, chunkDir: string } | null}
 */
function resolveChunkDir(uploadFolder, uploadId) {
  if (!uploadFolder) {
    return null
  }
  const chunksRoot = Path.resolve(uploadFolder, 'chunks')
  const chunkDir = Path.resolve(chunksRoot, uploadId)
  if (!chunkDir.startsWith(chunksRoot + Path.sep)) {
    return null
  }
  return { chunksRoot, chunkDir }
}

/**
 * @param {string} metaPath
 * @returns {Promise<{ userId: string, total: number } | null>}
 */
async function readChunkMeta(metaPath) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let raw
    try {
      raw = await fsPromises.readFile(metaPath, 'utf8')
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err)?.code === 'ENOENT') {
        return null
      }
      throw err
    }
    if (raw.length > 0) {
      try {
        const parsed = JSON.parse(raw)
        if (
          parsed &&
          typeof parsed === 'object' &&
          typeof parsed.userId === 'string' &&
          parsed.userId.length > 0 &&
          Number.isSafeInteger(parsed.total) &&
          parsed.total >= 1 &&
          parsed.total <= UPLOAD_CHUNK_MAX_TOTAL
        ) {
          return { userId: parsed.userId, total: parsed.total }
        }
      } catch {
        // Fall through to retry only if concurrent wx write is in flight.
      }
    }
    if (attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, 5))
    }
  }
  return null
}

/**
 * Adds up the parts that a person's unfinished uploads announced.
 *
 * @param {string} chunksRoot
 * @param {string} userId
 * @returns {Promise<number>}
 */
async function countUnfinishedPartsForUser(chunksRoot, userId) {
  let entries
  try {
    entries = await fsPromises.readdir(chunksRoot, { withFileTypes: true })
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err)?.code === 'ENOENT') {
      return 0
    }
    throw err
  }
  let count = 0
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      continue
    }
    const meta = await readChunkMeta(
      Path.join(chunksRoot, entry.name, 'meta.json')
    )
    if (meta && meta.userId === userId) {
      count += meta.total
    }
  }
  return count
}

/**
 * Atomically creates `metaPath` on the first chunk or reads the existing
 * record created by an earlier chunk.
 *
 * @param {string} chunkDir
 * @param {string} userId
 * @param {number} total
 * @returns {Promise<{ userId: string, total: number } | null>}
 */
async function ensureChunkMeta(chunkDir, userId, total) {
  const metaPath = Path.join(chunkDir, 'meta.json')
  const payload = JSON.stringify({ userId, total })
  const tempMetaPath = Path.join(chunkDir, `.meta.${crypto.randomUUID()}`)
  try {
    await fsPromises.writeFile(tempMetaPath, payload, { mode: 0o600 })
    try {
      await fsPromises.link(tempMetaPath, metaPath)
      return { userId, total }
    } catch (linkErr) {
      const code = /** @type {NodeJS.ErrnoException} */ (linkErr)?.code
      if (code === 'EEXIST') {
        return await readChunkMeta(metaPath)
      }
      if (code === 'EPERM' || code === 'ENOSYS' || code === 'EXDEV') {
        try {
          await fsPromises.writeFile(metaPath, payload, {
            flag: 'wx',
            mode: 0o600,
          })
          return { userId, total }
        } catch (wxErr) {
          if (/** @type {NodeJS.ErrnoException} */ (wxErr)?.code === 'EEXIST') {
            return await readChunkMeta(metaPath)
          }
          throw wxErr
        }
      }
      throw linkErr
    }
  } finally {
    await safeUnlink(tempMetaPath)
  }
}

/**
 * @param {string} srcPath
 * @param {fsPromises.FileHandle} destHandle
 */
async function appendFileToHandle(srcPath, destHandle) {
  const stream = fs.createReadStream(srcPath)
  for await (const chunk of stream) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    let offset = 0
    while (offset < buffer.length) {
      const { bytesWritten } = await destHandle.write(
        buffer,
        offset,
        buffer.length - offset
      )
      offset += bytesWritten
    }
  }
}

/**
 * Expires stale chunk upload directories inside `<uploadFolder>/chunks`.
 * Never touches files or directories outside the `chunks` subdirectory.
 *
 * @param {{ uploadFolder?: string, maxAgeMs?: number, now?: number }} [options]
 * @returns {Promise<{ removed: number }>}
 */
export async function cleanupStaleUploadChunks(options = {}) {
  const uploadFolder = options.uploadFolder ?? Settings.path?.uploadFolder
  if (!uploadFolder) {
    return { removed: 0 }
  }
  const maxAgeMs = options.maxAgeMs ?? CHUNK_STALE_AGE_MS
  const now = options.now ?? Date.now()
  const chunksRoot = Path.resolve(uploadFolder, 'chunks')

  let entries
  try {
    entries = await fsPromises.readdir(chunksRoot, { withFileTypes: true })
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err)?.code === 'ENOENT') {
      return { removed: 0 }
    }
    throw err
  }

  let removed = 0
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      continue
    }
    const entryPath = Path.resolve(chunksRoot, entry.name)
    if (!entryPath.startsWith(chunksRoot + Path.sep)) {
      continue
    }
    try {
      const stat = await fsPromises.lstat(entryPath)
      if (!stat.isDirectory() || stat.isSymbolicLink()) {
        continue
      }
      if (now - stat.mtimeMs >= maxAgeMs) {
        await fsPromises.rm(entryPath, { recursive: true, force: true })
        removed++
      }
    } catch (err) {
      if (/** @type {NodeJS.ErrnoException} */ (err)?.code !== 'ENOENT') {
        logger.warn(
          { err, chunkDir: entryPath },
          'error cleaning up stale upload chunk directory'
        )
      }
    }
  }

  return { removed }
}

/**
 * @param {number} [now]
 */
export function resetChunkCleanupThrottleForTests(now = 0) {
  lastChunkCleanupAt = now
}

/**
 * @param {string} [uploadFolder]
 */
async function maybeCleanupStaleUploadChunks(uploadFolder) {
  const now = Date.now()
  if (now - lastChunkCleanupAt < CHUNK_CLEANUP_INTERVAL_MS) {
    return
  }
  lastChunkCleanupAt = now
  try {
    await cleanupStaleUploadChunks({ uploadFolder, now })
  } catch (err) {
    logger.warn({ err }, 'error during opportunistic upload chunk cleanup')
  }
}

/**
 * Decodes UTF-8 base64 upload metadata (`req.body.name`, `req.body.relativePath`,
 * and `req.file.originalname`) when `X-Overleaf-Upload-Metadata-Encoding: base64`
 * is present. Requests without the header pass through unchanged.
 *
 * @param {Request} req
 * @param {Response} res
 * @param {NextFunction} next
 */
export async function decodeEncodedUploadMetadata(req, res, next) {
  if (
    getNormalizedHeader(req, UPLOAD_METADATA_ENCODING_HEADER) !==
    UPLOAD_ENCODING_BASE64
  ) {
    return next()
  }

  const fail = async () => {
    await safeUnlink(req.file?.path)
    return res
      .status(400)
      .json({ success: false, error: 'invalid_upload_metadata' })
  }

  /** @param {unknown} raw */
  const decodeField = raw =>
    typeof raw === 'string' ? decodeStrictBase64Utf8(raw) : null

  let decodedOriginalname
  if (
    req.file &&
    Object.hasOwn(req.file, 'originalname') &&
    req.file.originalname !== undefined
  ) {
    decodedOriginalname = decodeField(req.file.originalname)
    if (decodedOriginalname === null) {
      return await fail()
    }
  }

  const { body } = getRawReqInput(req)
  let decodedName
  let hasName = false
  let decodedRelativePath
  let hasRelativePath = false

  if (body && typeof body === 'object') {
    if (Object.hasOwn(body, 'name') && body.name !== undefined) {
      hasName = true
      decodedName = decodeField(body.name)
      if (decodedName === null) {
        return await fail()
      }
    }

    if (
      Object.hasOwn(body, 'relativePath') &&
      body.relativePath !== undefined
    ) {
      hasRelativePath = true
      decodedRelativePath = decodeField(body.relativePath)
      if (decodedRelativePath === null) {
        return await fail()
      }
    }
  }

  if (req.file && decodedOriginalname !== undefined) {
    req.file.originalname = decodedOriginalname
  }
  if (hasName) {
    body.name = decodedName
  }
  if (hasRelativePath) {
    body.relativePath = decodedRelativePath
  }

  return next()
}

/**
 * Receives a single decoded chunk on `POST /upload-chunk` and stores it under
 * `<uploadFolder>/chunks/<uploadId>/<index>`, bound to the logged-in user.
 *
 * @param {Request} req
 * @param {Response} res
 * @param {NextFunction} next
 */
export async function receiveUploadChunk(req, res, next) {
  let tempPath = req.file?.path
  const fail = async (status, error) => {
    await safeUnlink(tempPath)
    tempPath = undefined
    return res.status(status).json({ success: false, error })
  }

  try {
    if (!tempPath) {
      return await fail(400, 'invalid_upload_request')
    }

    const userId = getAuthenticatedUserId(req)
    if (!userId) {
      return await fail(401, 'unauthorized')
    }

    const uploadId = parseCanonicalUuid(getHeader(req, UPLOAD_CHUNK_ID_HEADER))
    if (!uploadId) {
      return await fail(400, 'invalid_upload_id')
    }

    const index = parseStrictInteger(getHeader(req, UPLOAD_CHUNK_INDEX_HEADER))
    const total = parseStrictInteger(getHeader(req, UPLOAD_CHUNK_TOTAL_HEADER))
    if (
      index === null ||
      total === null ||
      total < 1 ||
      total > UPLOAD_CHUNK_MAX_TOTAL ||
      index < 0 ||
      index >= total
    ) {
      return await fail(400, 'invalid_chunk_metadata')
    }

    if (typeof Settings.maxUploadSize === 'number') {
      const maxChunks = Math.ceil(
        Settings.maxUploadSize / UPLOAD_CHUNK_RAW_BYTES
      )
      if (total > maxChunks) {
        return await fail(413, 'file_too_large')
      }
    }

    let chunkStat
    try {
      chunkStat = await fsPromises.lstat(tempPath)
    } catch {
      return await fail(400, 'invalid_upload_request')
    }
    if (
      !chunkStat.isFile() ||
      chunkStat.size <= 0 ||
      chunkStat.size > UPLOAD_CHUNK_RAW_BYTES
    ) {
      return await fail(400, 'invalid_chunk_size')
    }

    const uploadFolder = Settings.path?.uploadFolder || Path.dirname(tempPath)
    await maybeCleanupStaleUploadChunks(uploadFolder)

    const resolved = resolveChunkDir(uploadFolder, uploadId)
    if (!resolved) {
      return await fail(400, 'invalid_upload_id')
    }
    const { chunksRoot, chunkDir } = resolved

    // undefined when the directory was already there
    const createdDir = await fsPromises.mkdir(chunkDir, {
      recursive: true,
      mode: 0o700,
    })
    const meta = await ensureChunkMeta(chunkDir, userId, total)
    if (!meta) {
      return await fail(400, 'invalid_upload_metadata')
    }
    if (meta.userId !== userId) {
      return await fail(403, 'upload_chunk_forbidden')
    }
    if (meta.total !== total) {
      return await fail(400, 'upload_chunk_total_mismatch')
    }
    // Counted after this upload is registered, so that uploads started at the
    // same moment see each other.
    if (
      createdDir &&
      (await countUnfinishedPartsForUser(chunksRoot, userId)) >
        MAX_UNFINISHED_PARTS_PER_USER
    ) {
      await fsPromises.rm(chunkDir, { recursive: true, force: true })
      return await fail(429, 'too_many_unfinished_uploads')
    }

    const chunkFilePath = Path.join(chunkDir, String(index))
    await fsPromises.rename(tempPath, chunkFilePath)
    tempPath = undefined
    await fsPromises.chmod(chunkFilePath, 0o600).catch(() => {})

    return res.status(200).json({
      success: true,
      uploadId,
      index,
      total,
    })
  } catch (err) {
    await safeUnlink(tempPath)
    return next(err)
  }
}

/**
 * Creates a finalize middleware for chunked uploads. Activated only when
 * `X-Overleaf-Upload-Finalize` is present; assembles staged chunks into a
 * single file in `Settings.path.uploadFolder` and replaces `req.file` metadata
 * before controller validation runs.
 *
 * @param {{
 *   maxBytes?: number,
 *   tooLargeStatus?: number,
 *   tooLargeBody?: Record<string, unknown>,
 * }} [options]
 */
export function createFinalizeChunkedUpload(options = {}) {
  const tooLargeStatus = options.tooLargeStatus ?? 413
  const tooLargeBody = options.tooLargeBody ?? {
    success: false,
    error: 'too_large',
  }

  /**
   * @param {Request} req
   * @param {Response} res
   * @param {NextFunction} next
   */
  return async function finalizeChunkedUpload(req, res, next) {
    const finalizeHeader = getHeader(req, UPLOAD_CHUNK_FINALIZE_HEADER)
    if (finalizeHeader === undefined) {
      return next()
    }

    let placeholderPath = req.file?.path
    /** @type {string | undefined} */
    let assembledPath

    const fail = async (status, body) => {
      await req.releaseQuota?.()
      await Promise.all([
        safeUnlink(assembledPath),
        safeUnlink(placeholderPath),
      ])
      assembledPath = undefined
      placeholderPath = undefined
      return res.status(status).json(body)
    }

    try {
      if (!placeholderPath || !req.file) {
        return await fail(400, {
          success: false,
          error: 'invalid_upload_request',
        })
      }

      const uploadId = parseCanonicalUuid(finalizeHeader)
      if (!uploadId) {
        return await fail(400, {
          success: false,
          error: 'invalid_upload_id',
        })
      }

      const userId = getAuthenticatedUserId(req)
      if (!userId) {
        return await fail(401, {
          success: false,
          error: 'unauthorized',
        })
      }

      const total = parseStrictInteger(
        getHeader(req, UPLOAD_CHUNK_TOTAL_HEADER)
      )
      if (total === null || total < 1 || total > UPLOAD_CHUNK_MAX_TOTAL) {
        return await fail(400, {
          success: false,
          error: 'invalid_chunk_metadata',
        })
      }

      const uploadFolder =
        Settings.path?.uploadFolder || Path.dirname(placeholderPath)
      const resolved = resolveChunkDir(uploadFolder, uploadId)
      if (!resolved) {
        return await fail(400, {
          success: false,
          error: 'invalid_upload_id',
        })
      }
      const { chunkDir } = resolved

      const meta = await readChunkMeta(Path.join(chunkDir, 'meta.json'))
      if (!meta) {
        return await fail(400, {
          success: false,
          error: 'upload_chunks_not_found',
        })
      }
      if (meta.userId !== userId) {
        return await fail(403, {
          success: false,
          error: 'upload_chunk_forbidden',
        })
      }
      if (meta.total !== total) {
        return await fail(400, {
          success: false,
          error: 'upload_chunk_total_mismatch',
        })
      }

      /** @type {string[]} */
      const chunkPaths = []
      let expectedSize = 0
      for (let i = 0; i < total; i++) {
        const chunkPath = Path.join(chunkDir, String(i))
        let chunkStat
        try {
          chunkStat = await fsPromises.lstat(chunkPath)
        } catch {
          return await fail(400, {
            success: false,
            error: 'missing_upload_chunk',
          })
        }
        if (
          !chunkStat.isFile() ||
          chunkStat.size <= 0 ||
          chunkStat.size > UPLOAD_CHUNK_RAW_BYTES
        ) {
          return await fail(400, {
            success: false,
            error: 'invalid_upload_chunk',
          })
        }
        expectedSize += chunkStat.size
        chunkPaths.push(chunkPath)
      }

      const maxBytes = options.maxBytes ?? Settings.maxUploadSize
      if (typeof maxBytes === 'number' && expectedSize > maxBytes) {
        await fsPromises
          .rm(chunkDir, { recursive: true, force: true })
          .catch(() => {})
        return await fail(tooLargeStatus, tooLargeBody)
      }

      // Set by the storage quota module, which cannot know the size earlier
      const refusal = await req.refuseUploadOf?.(expectedSize)
      if (refusal) {
        await fsPromises
          .rm(chunkDir, { recursive: true, force: true })
          .catch(() => {})
        return await fail(422, refusal)
      }

      const assembledFilename = crypto.randomUUID()
      assembledPath = Path.join(uploadFolder, assembledFilename)
      const outHandle = await fsPromises.open(assembledPath, 'wx', 0o600)
      try {
        for (const chunkPath of chunkPaths) {
          await appendFileToHandle(chunkPath, outHandle)
        }
      } finally {
        await outHandle.close()
      }

      const assembledStat = await fsPromises.stat(assembledPath)
      if (assembledStat.size !== expectedSize) {
        return await fail(500, {
          success: false,
          error: 'upload_assembly_failed',
        })
      }

      req.file.path = assembledPath
      req.file.filename = assembledFilename
      req.file.destination = uploadFolder
      req.file.size = assembledStat.size

      await safeUnlink(placeholderPath)
      placeholderPath = undefined
      await fsPromises
        .rm(chunkDir, { recursive: true, force: true })
        .catch(err => {
          logger.warn({ err, chunkDir }, 'error deleting assembled chunk dir')
        })

      return next()
    } catch (err) {
      await req.releaseQuota?.()
      await Promise.all([
        safeUnlink(assembledPath),
        safeUnlink(placeholderPath),
      ])
      return next(err)
    }
  }
}

export const finalizeChunkedUpload = createFinalizeChunkedUpload()

/**
 * Creates a multer middleware for `/upload-chunk` sized for one base64-encoded
 * chunk (`UPLOAD_CHUNK_ENCODED_MAX_BYTES`).
 */
export function createChunkMulterMiddleware() {
  /** @type {ReturnType<typeof multerUploadHandler> | null} */
  let cachedUpload = null
  /** @type {string | undefined} */
  let cachedDest

  /**
   * @param {Request} req
   * @param {Response} res
   * @param {NextFunction} next
   */
  return function chunkMulterMiddleware(req, res, next) {
    const dest = Settings.path?.uploadFolder
    if (!dest) {
      return res.status(500).json({ success: false, error: 'upload_failed' })
    }
    if (!cachedUpload || cachedDest !== dest) {
      cachedDest = dest
      cachedUpload = multerUploadHandler({
        dest,
        limits: {
          fileSize: UPLOAD_CHUNK_ENCODED_MAX_BYTES,
          files: 1,
        },
      })
    }
    return cachedUpload.single('qqfile')(
      req,
      res,
      /** @param {any} err */ err => {
        if (
          err instanceof multer.MulterError &&
          err.code === 'LIMIT_FILE_SIZE'
        ) {
          return res
            .status(413)
            .json({ success: false, error: 'chunk_too_large' })
        }
        if (err) {
          if (req.destroyed) {
            if (req.file?.path) {
              fs.unlink(req.file.path, () => {})
            }
            return
          }
          return next(err)
        }
        if (!req.file?.path) {
          return res
            .status(400)
            .json({ success: false, error: 'invalid_upload_request' })
        }
        return next()
      }
    )
  }
}
