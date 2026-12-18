import archiver from 'archiver'
import async from 'async'
import logger from '@overleaf/logger'
import ProjectEntityHandler from '../Project/ProjectEntityHandler.mjs'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import Metrics from '@overleaf/metrics'
let ProjectZipStreamManager

/**
 * The name in a folder's ZIP of the file at `path` (such as
 * "/chapters/figs/a.png"), or null when the file is not in the folder. Names
 * start with the folder's own name: "figs/a.png" for the folder
 * "/chapters/figs". A folder "/fig" does not hold "/figures/a.png".
 */
function archivePathInFolder(path, folderPath) {
  const folder = folderPath.replace(/^\/+|\/+$/g, '')
  const file = path.replace(/^\/+/, '')
  if (folder === '' || !file.startsWith(`${folder}/`)) {
    return null
  }
  const parent = folder.slice(0, folder.lastIndexOf('/') + 1)
  return file.slice(parent.length)
}

/**
 * The entries to add to the archive, by their name in it. With a folder
 * path, only the files in that folder.
 */
function entriesInArchive(entities, folderPath) {
  return Object.entries(entities).flatMap(([path, entity]) => {
    if (folderPath != null) {
      const name = archivePathInFolder(path, folderPath)
      return name == null ? [] : [[name, entity]]
    }
    return [[path[0] === '/' ? path.slice(1) : path, entity]]
  })
}

export default ProjectZipStreamManager = {
  archivePathInFolder,

  createZipStreamForMultipleProjects(projectIds, zipFromHistory, callback) {
    // We'll build up a zip file that contains multiple zip files
    const archive = archiver('zip')
    archive.on('error', err =>
      logger.err(
        { err, projectIds },
        'something went wrong building archive of project'
      )
    )
    callback(null, archive)

    const jobs = projectIds.map(projectId => cb => {
      ProjectGetter.getProject(
        projectId,
        { name: true, 'overleaf.history.id': true },
        (error, project) => {
          if (error) {
            return cb(error)
          }
          if (!project) {
            logger.debug(
              { projectId },
              'cannot append project to zip stream: project not found'
            )
            return cb()
          }
          logger.debug(
            { projectId, name: project.name },
            'appending project to zip stream'
          )
          ProjectZipStreamManager.createZipStreamForProject(
            projectId,
            zipFromHistory,
            project.overleaf.history.id,
            (error, stream) => {
              if (error) {
                return cb(error)
              }
              archive.append(stream, { name: `${project.name}.zip` })
              stream.on('end', () => {
                logger.debug(
                  { projectId, name: project.name },
                  'zip stream ended'
                )
                cb()
              })
            }
          )
        }
      )
    })

    async.series(jobs, () => {
      logger.debug(
        { projectIds },
        'finished creating zip stream of multiple projects'
      )
      archive.finalize()
    })
  },

  createZipStreamForProject(projectId, zipFromHistory, historyId, callback) {
    Metrics.inc('project_zip_download', 1, {
      method: zipFromHistory ? 'history-v1' : 'web',
    })
    if (zipFromHistory) {
      return HistoryManager.flushProject(projectId, error => {
        if (error) return callback(error)
        HistoryManager.getLatestZipWithHistoryId(historyId, callback)
      })
    }
    const archive = archiver('zip')
    // return stream immediately before we start adding things to it
    archive.on('error', err =>
      logger.err(
        { err, projectId },
        'something went wrong building archive of project'
      )
    )
    callback(null, archive)
    this.addAllDocsToArchive(projectId, archive, error => {
      if (error) {
        logger.error(
          { err: error, projectId },
          'error adding docs to zip stream'
        )
      }
      this.addAllFilesToArchive(projectId, archive, error => {
        if (error) {
          logger.error(
            { err: error, projectId },
            'error adding files to zip stream'
          )
        }
        archive.finalize()
      })
    })
  },

  /**
   * A ZIP of one folder of a project, built from the documents and files as
   * they are now. The names in it start with the folder's own name.
   */
  createZipStreamForFolder(projectId, folderPath, callback) {
    Metrics.inc('project_zip_download', 1, { method: 'folder' })
    const archive = archiver('zip')
    archive.on('error', err =>
      logger.err(
        { err, projectId },
        'something went wrong building archive of project folder'
      )
    )
    callback(null, archive)
    const options = { folderPath }
    this.addAllDocsToArchive(projectId, archive, options, error => {
      if (error) {
        logger.error(
          { err: error, projectId },
          'error adding docs to folder zip stream'
        )
      }
      this.addAllFilesToArchive(projectId, archive, options, error => {
        if (error) {
          logger.error(
            { err: error, projectId },
            'error adding files to folder zip stream'
          )
        }
        archive.finalize()
      })
    })
  },

  addAllDocsToArchive(projectId, archive, options, callback) {
    if (typeof options === 'function') {
      callback = options
      options = {}
    }
    ProjectEntityHandler.getAllDocs(projectId, (error, docs) => {
      if (error) {
        return callback(error)
      }
      const entries = entriesInArchive(docs, options.folderPath)
      const jobs = entries.map(([path, doc]) => cb => {
        logger.debug({ projectId }, 'Adding doc')
        archive.append(doc.lines.join('\n'), { name: path })
        setImmediate(cb)
      })
      async.series(jobs, callback)
    })
  },

  getFileStream: (projectId, file, callback) => {
    HistoryManager.requestBlobWithProjectId(
      projectId,
      file.hash,
      (error, result) => {
        if (error) {
          return callback(error)
        }
        const { stream } = result
        callback(null, stream)
      }
    )
  },

  addAllFilesToArchive(projectId, archive, options, callback) {
    if (typeof options === 'function') {
      callback = options
      options = {}
    }
    ProjectEntityHandler.getAllFiles(projectId, (error, files) => {
      if (error) {
        return callback(error)
      }
      const entries = entriesInArchive(files, options.folderPath)
      const jobs = entries.map(([path, file]) => cb => {
        ProjectZipStreamManager.getFileStream(
          projectId,
          file,
          (error, stream) => {
            if (error) {
              logger.warn(
                { err: error, projectId, fileId: file._id },
                'something went wrong adding file to zip archive'
              )
              return cb(error)
            }
            archive.append(stream, { name: path })
            stream.on('end', () => cb())
          }
        )
      })
      async.parallelLimit(jobs, 5, callback)
    })
  },
}
