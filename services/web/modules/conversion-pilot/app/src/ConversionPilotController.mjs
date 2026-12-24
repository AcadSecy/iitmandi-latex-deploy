import fs from 'node:fs'
import Path from 'node:path'
import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import { ConversionError, jobView } from './ConversionJobManager.mjs'

/**
 * Express handlers for the conversion pilot. The job manager is passed in, so
 * the handlers can be tested without a server.
 *
 * @param {import('./ConversionJobManager.mjs').ConversionJobManager} jobs
 * @param {{ latex: boolean, word: boolean }} [offered] what is turned on
 */
export function createController(jobs, offered = { latex: true, word: false }) {
  // The name of the upload, for the draft's first comment and the project name
  function cleanFileName(name) {
    const base = Path.basename(String(name || 'upload'))
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
    return base.slice(0, 150) || 'upload'
  }

  async function startJob(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    if (!req.file?.path) {
      return res.status(400).json({ error: 'no-file' })
    }
    const rawTarget = req.query?.target
    if (
      rawTarget !== undefined &&
      rawTarget !== 'latex' &&
      rawTarget !== 'word'
    ) {
      await fs.promises.rm(req.file.path, { force: true })
      return res.status(400).json({ error: 'invalid-target' })
    }
    const target = rawTarget === 'word' ? 'word' : 'latex'
    if (!offered[target]) {
      await fs.promises.rm(req.file.path, { force: true })
      return res.status(404).json({ error: 'not-found' })
    }
    try {
      const job = await jobs.start({
        userId,
        uploadPath: req.file.path,
        fileName: cleanFileName(req.file.originalname),
        target,
      })
      res.json({ job: jobView(job) })
    } catch (error) {
      if (error instanceof ConversionError) {
        return res
          .status(error.code === 'busy' ? 503 : 409)
          .json({ error: error.code })
      }
      throw error
    }
  }

  function getJob(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const job = jobs.get(userId, req.params.jobId)
    if (!job) return res.status(404).json({ error: 'not-found' })
    res.json({ job: jobView(job) })
  }

  function sendImage(res, path, type) {
    res.set({
      'Content-Type': type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Disposition': 'inline',
    })
    fs.createReadStream(path)
      .on('error', error => {
        logger.warn({ err: error }, 'conversion preview unavailable')
        if (!res.headersSent) res.status(404).end()
        else res.destroy()
      })
      .pipe(res)
  }

  function getPreview(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const job = jobs.get(userId, req.params.jobId)
    const page = Number(req.params.page)
    const path =
      job && Number.isInteger(page) ? jobs.previewPath(job, page) : null
    if (!path) return res.status(404).json({ error: 'not-found' })
    sendImage(res, path, 'image/png')
  }

  // Only photos are shown as they were uploaded; PDF pages are shown as previews
  function getOriginal(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const job = jobs.get(userId, req.params.jobId)
    const path = job?.kind === 'image' ? jobs.originalPath(job) : null
    if (!path) return res.status(404).json({ error: 'not-found' })
    sendImage(res, path, job.format === 'jpeg' ? 'image/jpeg' : 'image/png')
  }

  // The finished Word file, named after the upload
  async function getWord(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const job = jobs.get(userId, req.params.jobId)
    const path = job && jobs.wordPath(job)
    if (!path) return res.status(404).json({ error: 'not-found' })
    let stat
    try {
      stat = await fs.promises.stat(path)
      if (!stat.isFile()) return res.status(404).json({ error: 'not-found' })
    } catch (error) {
      logger.warn({ err: error }, 'converted Word file unavailable')
      return res.status(404).json({ error: 'not-found' })
    }
    const name =
      job.fileName.replace(/\.(pdf|png|jpe?g)$/i, '').trim() || 'document'
    res.attachment(`${name}.docx`)
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Length': stat.size,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    const stream = fs.createReadStream(path)
    res.once('close', () => stream.destroy())
    stream
      .on('error', error => {
        logger.warn({ err: error }, 'converted Word file unavailable')
        if (!res.headersSent) res.status(404).end()
        else res.destroy()
      })
      .pipe(res)
  }

  // Cancel a running job or discard a finished one. Nothing is created.
  async function deleteJob(req, res) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const found = await jobs.cancel(userId, req.params.jobId)
    res.status(found ? 204 : 404).end()
  }

  return {
    startJob: expressify(startJob),
    getJob,
    getPreview,
    getOriginal,
    getWord: expressify(getWord),
    deleteJob: expressify(deleteJob),
    cleanFileName,
  }
}
