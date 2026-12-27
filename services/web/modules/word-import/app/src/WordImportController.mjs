import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import AnalyticsManager from '../../../../app/src/Features/Analytics/AnalyticsManager.mjs'
import ProjectOptionsHandler from '../../../../app/src/Features/Project/ProjectOptionsHandler.mjs'
import ProjectUploadManager from '../../../../app/src/Features/Uploads/ProjectUploadManager.mjs'
import { parseReq, z } from '../../../../app/src/infrastructure/Validation.mjs'
import StorageQuotaController from '../../../storage-quota/app/src/StorageQuotaController.mjs'
import { convertWordFile, WordImportRefusedError } from './WordImportClient.mjs'

const importIdSchema = z.strictObject({ importId: z.string().uuid() })

const createProjectSchema = z.object({
  params: importIdSchema,
  body: z.object({ name: z.string().trim().min(1).max(150) }),
})

const discardSchema = z.object({ params: importIdSchema })

/** The name of the upload, as it appears in the report and the project name */
export function cleanFileName(name) {
  const base = Path.basename(String(name || '').replaceAll('\\', '/'))
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
    .trim()
  return base.slice(0, 150) || 'document.docx'
}

/**
 * Handlers of the Word import. A Word file is converted first; the user then
 * sees what was kept, changed and left out, and only their yes makes a
 * project.
 *
 * @param {import('./WordImportStore.mjs').WordImportStore} store
 */
export function createController(store) {
  async function convert(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const upload = req.file?.path
    if (!upload) {
      return res.status(400).json({ error: 'no-file' })
    }
    const fileName = cleanFileName(req.body?.name || req.file.originalname)
    let id
    try {
      const reserved = await store.reserve(userId)
      id = reserved.id
      const report = await convertWordFile(upload, fileName, reserved.archive)
      const { engine, counts, items } = report
      await store.save(userId, id, { engine, fileName })
      record(req, 'converted')
      res.json({ import: { id, fileName, engine, counts, items } })
    } catch (err) {
      if (id) await store.remove(userId, id)
      record(req, 'failure')
      if (!(err instanceof WordImportRefusedError)) throw err
      logger.debug({ err, userId }, 'Word file refused')
      res
        .status(err.code === 'busy' ? 503 : 422)
        .json({ error: err.code, message: err.message })
    } finally {
      await fs
        .rm(upload, { force: true })
        .catch(err => logger.warn({ err }, 'could not remove a Word upload'))
    }
  }

  async function createProject(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const { params, body } = parseReq(req, createProjectSchema)
    const { importId } = params
    const taken = await store.claim(userId, importId)
    if (!taken) {
      return res.status(404).json({ error: 'not-found' })
    }
    let project
    try {
      const { size } = await fs.stat(taken.archive)
      if (
        await StorageQuotaController.refuseIfExceeds(
          req,
          res,
          userId,
          size,
          () =>
            store.release(userId, importId).catch(err => {
              logger.warn({ err, importId }, 'could not release Word import')
            })
        )
      ) {
        return
      }
      const compiler = ProjectOptionsHandler.promises.normalizeCompiler(
        taken.details.engine
      )
      ;({ project } =
        await ProjectUploadManager.promises.createProjectFromZipArchiveWithName(
          userId,
          body.name,
          taken.archive,
          { compiler },
          {
            alreadyChargedBytes: req.quotaChargedBytes || 0,
            commitQuota: req.commitQuota,
          }
        ))
    } catch (err) {
      await req.releaseQuota?.()
      await store.release(userId, importId)
      if (err?.name === 'StorageQuotaExceededError') {
        return res.status(422).json({
          success: false,
          error: req.i18n.translate('storage_quota_exceeded'),
        })
      }
      throw err
    }
    await store
      .remove(userId, importId)
      .catch(err =>
        logger.warn({ err, userId, importId }, 'could not remove Word import')
      )
    record(req, 'success')
    res.json({ project_id: project._id })
  }

  async function discard(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const { params } = parseReq(req, discardSchema)
    await store.remove(userId, params.importId, { keepClaimed: true })
    res.sendStatus(204)
  }

  return {
    convert: expressify(convert),
    createProject: expressify(createProject),
    discard: expressify(discard),
  }
}

function record(req, status) {
  AnalyticsManager.recordEventForSession(req.session, 'convert-format', {
    sourceFormat: 'docx',
    targetFormat: 'latex',
    status,
    operation: 'import',
  })
}
