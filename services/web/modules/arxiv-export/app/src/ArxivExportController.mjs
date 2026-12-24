import { pipeline } from 'node:stream/promises'
import logger from '@overleaf/logger'
import Metrics from '@overleaf/metrics'
import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import CompileController from '../../../../app/src/Features/Compile/CompileController.mjs'
import DocumentUpdaterHandler from '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs'
import ProjectAuditLogHandler from '../../../../app/src/Features/Project/ProjectAuditLogHandler.mjs'
import ProjectEntityHandler from '../../../../app/src/Features/Project/ProjectEntityHandler.mjs'
import ProjectGetter from '../../../../app/src/Features/Project/ProjectGetter.mjs'
import {
  plainTextResponse,
  prepareZipAttachment,
} from '../../../../app/src/infrastructure/Response.mjs'
import Validation from '../../../../app/src/infrastructure/Validation.mjs'
import ArxivExport from './ArxivExport.mjs'

const { z, zz, parseReq } = Validation

// Without buildId the ZIP has the sources only: the editor asks for that when
// the latest compile made no .bbl or other list, and the user chose to go on.
const downloadSchema = z.object({
  params: z.object({
    Project_id: zz.objectId(),
  }),
  query: z.object({
    buildId: zz.buildId().optional(),
    clsiserverid: zz.clsiServerId().optional(),
    // the main document of that compile, when it was not the project's
    rootDocId: zz.objectId().optional(),
  }),
})

const BUILD_GONE =
  'The compile server no longer has the output of that compile, so the .bbl file for arXiv is missing. Recompile the project, then download again.'

const NO_MAIN_DOCUMENT =
  'The main document of that compile is no longer in the project, so the .bbl file for arXiv cannot be named after it. Recompile the project, then download again.'

const ZIP_FAILED =
  'The ZIP for arXiv could not be made, because a file of the project could not be read. Try the download again in a moment.'

// 409: the request is fine, but the compile output it names is not there
function refuse(res, message) {
  res.status(409)
  plainTextResponse(res, message)
}

async function download(req, res) {
  const { params, query } = parseReq(req, downloadSchema)
  const projectId = params.Project_id
  const userId = SessionManager.getLoggedInUserId(req.session)
  Metrics.inc('arxiv-zip-downloads')

  // the ZIP holds what the editors see now, as the source ZIP does
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const [project, docs, files] = await Promise.all([
    ProjectGetter.promises.getProject(projectId, {
      name: true,
      rootDoc_id: true,
    }),
    ProjectEntityHandler.promises.getAllDocs(projectId),
    ProjectEntityHandler.promises.getAllFiles(projectId),
  ])

  let compiled = []
  if (query.buildId) {
    const rootDocPath = ArxivExport.findDocPath(
      docs,
      query.rootDocId ?? project.rootDoc_id
    )
    if (!rootDocPath) {
      return refuse(res, NO_MAIN_DOCUMENT)
    }
    const found = await ArxivExport.getCompiledFiles(
      projectId,
      CompileController._getUserIdForCompile(req),
      query.clsiserverid,
      query.buildId,
      rootDocPath,
      [...Object.keys(docs), ...Object.keys(files)]
    )
    if (!found) {
      return refuse(res, BUILD_GONE)
    }
    compiled = found
  }

  const entries = ArxivExport.listEntries(
    docs,
    files,
    compiled.map(file => file.name)
  )
  const archive = ArxivExport.createArchive(projectId, entries, compiled)
  const chunks = archive[Symbol.asyncIterator]()
  let first
  try {
    // The headers go out with the first bytes. Until the archive has some, a
    // failure (a file that cannot be fetched) can still get an error status
    // rather than a broken download.
    first = await chunks.next()
  } catch (error) {
    logger.warn({ err: error, projectId }, 'arXiv ZIP could not be started')
    res.status(500)
    return plainTextResponse(res, ZIP_FAILED)
  }
  ProjectAuditLogHandler.addEntryInBackground(
    projectId,
    'project-downloaded',
    userId,
    req.ip
  )
  prepareZipAttachment(
    res,
    `${CompileController._getSafeProjectName(project)}-arxiv.zip`
  )
  try {
    await pipeline(async function* () {
      if (!first.done) yield first.value
      yield* chunks
    }, res)
  } catch (error) {
    // the response has started, so the browser can only see the download fail
    logger.warn({ err: error, projectId }, 'arXiv ZIP download failed')
  }
}

export default {
  download: expressify(download),
  BUILD_GONE,
  NO_MAIN_DOCUMENT,
  ZIP_FAILED,
}
