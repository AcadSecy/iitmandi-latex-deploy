import Metrics from '@overleaf/metrics'
import Settings from '@overleaf/settings'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import ProjectZipStreamManager from './ProjectZipStreamManager.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import {
  prepareZipAttachment,
  plainTextResponse,
} from '../../infrastructure/Response.mjs'
import SessionManager from '../Authentication/SessionManager.mjs'
import ProjectAuditLogHandler from '../Project/ProjectAuditLogHandler.mjs'
import DocumentConversionManager from '../Uploads/DocumentConversionManager.mjs'
import AnalyticsManager from '../Analytics/AnalyticsManager.mjs'
import Validation from '../../infrastructure/Validation.mjs'
import { expressify } from '@overleaf/promise-utils'
import { RequestFailedError } from '@overleaf/fetch-utils'
import { pipeline } from 'node:stream/promises'
import SplitTestHandler from '../SplitTests/SplitTestHandler.mjs'
import ProjectLocator from '../Project/ProjectLocator.mjs'
import { DocumentConversionError, NotFoundError } from '../Errors/Errors.js'

const { z, zz, parseReq } = Validation

const SUPPORTED_CONVERSION_TYPES = new Map([
  ['docx', 'docx'],
  ['markdown', 'zip'],
  ['html', 'zip'],
])

const exportProjectConversionSchema = z.object({
  params: z.strictObject({
    Project_id: zz.objectId(),
    type: z.enum([...SUPPORTED_CONVERSION_TYPES.keys()]),
  }),
  query: z.object({
    responseFormat: z.enum(['json', 'stream']).optional().default('stream'),
    rootResourcePath: zz.filepath().optional(),
  }),
})

const downloadPreparedProjectExportSchema = z.object({
  params: z.strictObject({
    Project_id: zz.objectId(),
    buildId: zz.buildId(),
    conversionId: z.uuid(),
    file: zz.filepath(),
    type: z.enum([...SUPPORTED_CONVERSION_TYPES.keys()]),
  }),
  query: z.object({
    clsiserverid: zz.clsiServerId().optional(),
  }),
})

const downloadProjectParamsSchema = z.object({
  params: z.strictObject({
    Project_id: zz.objectId(),
  }),
})

const downloadFolderParamsSchema = z.object({
  params: z.strictObject({
    Project_id: zz.objectId(),
    Folder_id: zz.objectId(),
  }),
})

// Guarded by AuthorizationMiddleware.ensureUserCanReadMultipleProjects, which
// already rejects a request unless every comma-separated id can be read by
// the current user (an empty/missing project_ids fails that check too), so
// by the time this handler runs the field is a real, non-empty id list.
const downloadMultipleProjectsSchema = z.object({
  query: z.object({
    project_ids: z
      .string()
      .transform(s => s.split(','))
      .pipe(z.array(zz.objectId())),
  }),
})

// Rollout-temporary fallback (loosened primary schema; no zod validation
// existed for this route on main); delete when this route's
// REQ_VALIDATION_MODE instrumentation is removed.
const downloadMultipleProjectsFallbackSchema = z.object({
  query: z.object({
    project_ids: z
      .string()
      .transform(s => s.split(','))
      .pipe(z.array(z.string())),
  }),
})

// Keep in sync with the logic for PDF files in CompileController
function getSafeProjectName(project) {
  return (project.name || '').replace(/[^\p{L}\p{M}\p{Nd}]/gu, '_') || 'project'
}

async function _streamConvertedDocumentToResponse(
  res,
  { projectId, type, conversionId, buildId, clsiServerId, file },
  { handleUnavailableExport = false } = {}
) {
  const extension = SUPPORTED_CONVERSION_TYPES.get(type)
  const project = await ProjectGetter.promises.getProject(projectId, {
    name: true,
  })
  if (!project) {
    return res.sendStatus(404)
  }
  const safeFileName = getSafeProjectName(project)

  let result
  try {
    result =
      await DocumentConversionManager.promises.streamConvertedProjectDocument({
        conversionId,
        buildId,
        clsiServerId,
        file,
      })
  } catch (error) {
    if (
      handleUnavailableExport &&
      error instanceof RequestFailedError &&
      error.response.status === 404
    ) {
      res.status(404)
      return plainTextResponse(
        res,
        'Export is no longer available. Please export the project again.'
      )
    }
    throw error
  }
  const { stream, contentLength } = result
  res.setHeader('Content-Length', contentLength)
  res.attachment(`${safeFileName}.${extension}`)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Accel-Buffering', 'no')
  await pipeline(stream, res)
}

async function exportProjectConversion(req, res) {
  const { params, query } = parseReq(req, exportProjectConversionSchema)
  const { Project_id: projectId, type } = params
  const { responseFormat, rootResourcePath } = query
  const userId = SessionManager.getLoggedInUserId(req.session)
  Metrics.inc('document-exports', 1, { type })

  const compileFromHistory = await SplitTestHandler.promises.featureFlagEnabled(
    req,
    res,
    'compile-from-history',
    { includeReferer: true }
  )

  let conversionResult
  try {
    conversionResult =
      await DocumentConversionManager.promises.convertProjectToDocument(
        projectId,
        userId,
        type,
        { compileFromHistory, rootResourcePath }
      )
    AnalyticsManager.recordEventForSession(req.session, 'convert-format', {
      sourceFormat: 'latex',
      targetFormat: type,
      status: 'success',
      operation: 'export',
    })
  } catch (error) {
    AnalyticsManager.recordEventForSession(req.session, 'convert-format', {
      sourceFormat: 'latex',
      targetFormat: type,
      status: 'failure',
      operation: 'export',
    })
    if (error instanceof DocumentConversionError) {
      return res.status(422).json({
        error: error.message,
      })
    }
    throw error
  }
  const { conversionId, buildId, clsiServerId, file } = conversionResult
  ProjectAuditLogHandler.addEntryInBackground(
    projectId,
    `project-exported-${type}`,
    userId,
    req.ip
  )

  if (responseFormat === 'json') {
    const downloadUrl = new URL(
      `/project/${projectId}/download/conversion/${conversionId}/${type}/build/${buildId}/output/${file}`,
      Settings.siteUrl
    )
    if (clsiServerId) {
      downloadUrl.searchParams.set('clsiserverid', clsiServerId)
    }
    return res.json({
      downloadUrl: downloadUrl.pathname + downloadUrl.search,
    })
  }

  await _streamConvertedDocumentToResponse(res, {
    projectId,
    type,
    conversionId,
    buildId,
    clsiServerId,
    file,
  })
}

// One folder of a project as a ZIP named "<project>-<folder>.zip". The names
// in it start with the folder's own name. Guarded by the same read access
// check as the whole project's ZIP.
async function downloadFolder(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const { params } = parseReq(req, downloadFolderParamsSchema)
  const { Project_id: projectId, Folder_id: folderId } = params
  Metrics.inc('zip-downloads-folder')

  const project = await ProjectGetter.promises.getProject(projectId, {
    name: true,
    rootFolder: true,
  })
  if (!project) {
    return res.sendStatus(404)
  }
  let found
  try {
    found = await ProjectLocator.promises.findElement({
      project,
      project_id: projectId,
      element_id: folderId,
      type: 'folder',
    })
  } catch (error) {
    if (error instanceof NotFoundError) {
      return res.sendStatus(404)
    }
    throw error
  }
  const folderPath = found.path.fileSystem
  if (!folderPath) {
    // the project's top folder: that is the whole project's ZIP
    return res.sendStatus(404)
  }

  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  ProjectAuditLogHandler.addEntryInBackground(
    projectId,
    'project-downloaded',
    userId,
    req.ip,
    { folder: folderPath }
  )
  const stream = await new Promise((resolve, reject) => {
    ProjectZipStreamManager.createZipStreamForFolder(
      projectId,
      folderPath,
      (error, stream) => (error ? reject(error) : resolve(stream))
    )
  })
  const folderName = found.element.name.replace(/[^\p{L}\p{M}\p{Nd}]/gu, '_')
  prepareZipAttachment(res, `${getSafeProjectName(project)}-${folderName}.zip`)
  stream.pipe(res)
}

async function downloadPreparedProjectExport(req, res) {
  const { params, query } = parseReq(req, downloadPreparedProjectExportSchema)
  const { Project_id: projectId, conversionId, buildId, file, type } = params
  const { clsiserverid: clsiServerId } = query

  await _streamConvertedDocumentToResponse(
    res,
    {
      projectId,
      type,
      conversionId,
      buildId,
      clsiServerId,
      file,
    },
    { handleUnavailableExport: true }
  )
}

export default {
  exportProjectConversion: expressify(exportProjectConversion),
  downloadPreparedProjectExport: expressify(downloadPreparedProjectExport),
  downloadFolder: expressify(downloadFolder),

  downloadProject(req, res, next) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const { params } = parseReq(req, downloadProjectParamsSchema, {
      logOnly: true,
    })
    const projectId = params.Project_id
    Metrics.inc('zip-downloads')
    DocumentUpdaterHandler.flushProjectToMongo(projectId, function (error) {
      if (error) {
        return next(error)
      }
      ProjectGetter.getProject(
        projectId,
        { name: true, 'overleaf.history.id': true },
        function (error, project) {
          if (error) {
            return next(error)
          }
          if (!project) {
            return res.sendStatus(404)
          }
          ProjectAuditLogHandler.addEntryInBackground(
            projectId,
            'project-downloaded',
            userId,
            req.ip
          )
          SplitTestHandler.featureFlagEnabled(
            req,
            res,
            'zip-from-history',
            { includeReferer: true },
            function (error, enabled) {
              if (error) {
                return next(error)
              }
              ProjectZipStreamManager.createZipStreamForProject(
                projectId,
                enabled,
                project.overleaf?.history?.id,
                function (error, stream, historyVersion) {
                  if (error) {
                    return next(error)
                  }
                  prepareZipAttachment(
                    res,
                    `${getSafeProjectName(project)}.zip`
                  )
                  if (historyVersion != null) {
                    res.setHeader('X-History-Version', historyVersion)
                  }
                  stream.pipe(res)
                }
              )
            }
          )
        }
      )
    })
  },

  downloadMultipleProjects(req, res, next) {
    const userId = SessionManager.getLoggedInUserId(req.session)
    const { query } = parseReq(req, downloadMultipleProjectsSchema, {
      logOnly: true,
      fallbackSchema: downloadMultipleProjectsFallbackSchema,
    })
    const projectIds = query.project_ids
    Metrics.inc('zip-downloads-multiple')
    DocumentUpdaterHandler.flushMultipleProjectsToMongo(
      projectIds,
      function (error, failedProjectIds) {
        if (error) {
          return next(error)
        }
        const failedIds = new Set(failedProjectIds)
        // Log audit entry for each project in the batch
        for (const projectId of projectIds) {
          if (!failedIds.has(projectId)) {
            ProjectAuditLogHandler.addEntryInBackground(
              projectId,
              'project-downloaded',
              userId,
              req.ip
            )
          }
        }
        SplitTestHandler.featureFlagEnabled(
          req,
          res,
          'zip-from-history',
          { includeReferer: true },
          function (error, enabled) {
            if (error) {
              return next(error)
            }
            ProjectZipStreamManager.createZipStreamForMultipleProjects(
              projectIds,
              enabled,
              function (error, stream) {
                if (error) {
                  return next(error)
                }
                prepareZipAttachment(
                  res,
                  `${Settings.appName} Projects (${projectIds.length} items).zip`
                )
                stream.pipe(res)
              },
              failedIds
            )
          }
        )
      }
    )
  },
}
