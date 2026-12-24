import { finished, PassThrough } from 'node:stream'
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

/**
 * Adds all documents and files to the archive, and ends it. What can't be read
 * does not stop the rest, and a text file in the ZIP says what is missing:
 * someone may delete the project after downloading it.
 */
function fillArchive(projectId, archive, options) {
  const missing = []
  ProjectZipStreamManager.addAllDocsToArchive(
    projectId,
    archive,
    options,
    error => {
      if (error) {
        logger.error(
          { err: error, projectId },
          'error adding docs to zip stream'
        )
        missing.push('the text files (.tex, .bib and others)')
      }
      ProjectZipStreamManager.addAllFilesToArchive(
        projectId,
        archive,
        options,
        (error, missingFiles) => {
          if (error) {
            logger.error(
              { err: error, projectId },
              'error adding files to zip stream'
            )
            missing.push('the pictures and other uploaded files')
          }
          missing.push(...(missingFiles ?? []))
          if (missing.length > 0) {
            archive.append(
              [
                'These could not be added to the ZIP file. Please download it again later.',
                '',
                ...missing,
                '',
              ].join('\n'),
              { name: 'Some files - not downloaded.txt' }
            )
          }
          archive.finalize()
        }
      )
    }
  )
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
    fillArchive(projectId, archive, {})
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
    fillArchive(projectId, archive, { folderPath })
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

  /** Calls back with the names of the files that can't be read */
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
      const missing = []
      const jobs = entries.map(([path, file]) => cb => {
        const skipFile = error => {
          logger.warn(
            { err: error, projectId, fileId: file._id },
            'something went wrong adding file to zip archive'
          )
          missing.push(path)
          cb()
        }
        ProjectZipStreamManager.getFileStream(
          projectId,
          file,
          (error, stream) => {
            if (error) {
              return skipFile(error)
            }
            // An error in an entry would end the whole archive, so the archive
            // reads from a stream that only ever ends
            const entry = new PassThrough()
            finished(stream, error => {
              if (error) {
                entry.end()
                skipFile(error)
              } else {
                cb()
              }
            })
            stream.pipe(entry)
            archive.append(entry, { name: path })
          }
        )
      })
      async.parallelLimit(jobs, 5, error => callback(error, missing))
    })
  },
}
