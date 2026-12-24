import crypto from 'node:crypto'
import fs from 'node:fs'
import Path from 'node:path'
import { pipeline } from 'node:stream/promises'
import multer from 'multer'
import logger from '@overleaf/logger'
import Metrics from '@overleaf/metrics'
import Settings from '@overleaf/settings'
import ConversionManager from './ConversionManager.js'
import { ConversionError, TooManyCompileRequestsError } from './Errors.js'

// The last step of PDF to Word (services/web/modules/conversion-pilot): the web
// service sends the LaTeX draft it made of a PDF, and the PDF, whose figures the
// draft shows. Pandoc makes the Word file in the sandbox, as for the export of
// a project. The draft is made of text from a file that nobody has checked, so
// it is only ever read there.

const ORIGINALS = new Set(['original.pdf', 'original.jpg', 'original.png'])

const upload = multer({
  dest: Settings.path.uploadFolder,
  limits: { fileSize: Settings.maxUploadSize, files: 2, fields: 0 },
}).fields([
  { name: 'draft', maxCount: 1 },
  { name: 'original', maxCount: 1 },
])

async function removeUploadedFiles(files) {
  const paths = [...(files?.draft ?? []), ...(files?.original ?? [])]
    .map(file => file?.path)
    .filter(Boolean)
  for (const path of paths) {
    await fs.promises
      .rm(path, { force: true })
      .catch(err => logger.warn({ err }, 'could not remove a draft'))
  }
}

function receiveFiles(req, res, next) {
  upload(req, res, err => {
    if (!err) return next()
    removeUploadedFiles(req.files).finally(() => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(422).json({ error: 'too-large' })
        }
        return res.status(400).json({ error: 'invalid-request' })
      }
      next(err)
    })
  })
}

function requireEnabled(req, res, next) {
  // Never without the container
  if (!Settings.pdfToWord?.enabled || Settings.clsi?.dockerRunner !== true) {
    return res.sendStatus(404)
  }
  next()
}

async function convertDraftToWord(req, res) {
  const draft = req.files?.draft?.[0]
  const original = req.files?.original?.[0]
  const conversionId = crypto.randomUUID()
  const directory = Path.join(Settings.path.compilesDir, conversionId)
  let closed = false
  res.on('close', () => {
    if (!res.writableEnded) closed = true
  })
  try {
    if (!draft || !original || !ORIGINALS.has(original.originalname)) {
      return res.status(400).json({ error: 'invalid-request' })
    }
    await fs.promises.mkdir(directory, { recursive: true })
    await fs.promises.copyFile(draft.path, Path.join(directory, 'main.tex'))
    await fs.promises.copyFile(
      original.path,
      Path.join(directory, original.originalname)
    )
    let document
    try {
      document =
        await ConversionManager.promises.convertLaTeXToDocumentInDirWithLock(
          conversionId,
          directory,
          'main.tex',
          'docx'
        )
    } catch (err) {
      if (err instanceof TooManyCompileRequestsError) {
        Metrics.inc('draft-to-word', 1, { status: 'busy' })
        return res.status(503).json({ error: 'busy' })
      }
      if (!(err instanceof ConversionError)) throw err
      logger.warn({ err, conversionId }, 'draft could not be made a Word file')
      Metrics.inc('draft-to-word', 1, { status: 'refused' })
      const code = err.cause?.timedout
        ? 'timeout'
        : err.cause?.memoryLimitReached
          ? 'memory'
          : 'failed'
      return res.status(422).json({ error: code })
    }
    if (closed) return
    const { size } = await fs.promises.stat(document)
    Metrics.inc('draft-to-word', 1, { status: 'ok' })
    res.setHeader('Content-Length', size)
    res.setHeader('Content-Type', 'application/octet-stream')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    try {
      await pipeline(fs.createReadStream(document), res)
    } catch (err) {
      // The caller cancelled or left before the whole file was read
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err
    }
  } finally {
    const paths = [directory, draft?.path, original?.path].filter(Boolean)
    for (const path of paths) {
      await fs.promises
        .rm(path, { recursive: true, force: true })
        .catch(err => logger.warn({ err }, 'could not remove a draft'))
    }
  }
}

export default {
  requireEnabled,
  receiveFiles,
  convertDraftToWord: (req, res, next) =>
    convertDraftToWord(req, res).catch(err => {
      if (res.headersSent) {
        logger.warn({ err }, 'draft download failed after headers were sent')
        return res.destroy()
      }
      next(err)
    }),
}
