import fsSync from 'node:fs'
import fs from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { expressify } from '@overleaf/promise-utils'
import { parseReq, z, zz } from '@overleaf/validation-tools'
import WordImportManager from './WordImportManager.js'

const CONTENT_TYPE = 'application/x-word-import'

const convertWordSchema = z.object({
  query: z.object({
    name: z.string().max(300).optional().default('document.docx'),
    compileBackendClass: zz.compileBackendClass().optional(),
    compileGroup: zz.compileGroup().optional(),
  }),
  file: zz.uploadedFile(),
})

/**
 * Answers 422 with why a file can't be imported, or 200 with the report and
 * the project in one body: the report as JSON, a line end, then the archive.
 * X-Report-Length says where the archive starts.
 */
async function convertWordToProject(req, res) {
  const upload = req.file?.path
  let directory
  try {
    if (!WordImportManager.isEnabled()) {
      return res.sendStatus(404)
    }
    const { query } = parseReq(req, convertWordSchema)
    const conversion = await WordImportManager.promises.convert(
      upload,
      query.name
    )
    directory = conversion.directory
    const { result, projectPath } = conversion
    if (!result.ok) {
      return res.status(result.code === 'busy' ? 503 : 422).json(result)
    }
    const report = Buffer.from(JSON.stringify(result) + '\n')
    const { size } = await fs.stat(projectPath)
    res.setHeader('Content-Type', CONTENT_TYPE)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Report-Length', report.length)
    res.setHeader('Content-Length', report.length + size)
    res.write(report)
    try {
      await pipeline(fsSync.createReadStream(projectPath), res)
    } catch (err) {
      // Web closes the connection as soon as it has everything, or when the
      // person has left the page. It checks the length itself.
      if (err.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err
    }
  } finally {
    if (upload) await fs.unlink(upload).catch(() => {})
    await WordImportManager.promises.cleanup(directory)
  }
}

function requireEnabled(req, res, next) {
  if (!WordImportManager.isEnabled()) {
    return res.sendStatus(404)
  }
  next()
}

export default {
  requireEnabled,
  convertWordToProject: expressify(convertWordToProject),
}
