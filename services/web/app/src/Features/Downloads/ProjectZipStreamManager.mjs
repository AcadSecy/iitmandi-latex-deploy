import { PassThrough } from 'node:stream'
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
 * The name of a project's ZIP inside a ZIP of several projects. Windows can't
 * unpack names with characters like ":" or "?", and two projects may share a
 * name, so the second one gets a number. `usedNames` holds the names given so
 * far.
 */
function nameInArchive(projectName, usedNames) {
  const base =
    (projectName || '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/[. ]+$/, '') || 'project'
  let name = base
  for (let i = 1; usedNames.has(name.toLowerCase()); i++) {
    name = `${base} (${i})`
  }
  usedNames.add(name.toLowerCase())
  return name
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

    const usedNames = new Set()
    // One project that can't be read must not take the others with it
    const skipProject = (projectId, name, err, cb) => {
      logger.error(
        { err, projectId },
        'could not add a project to a zip of several projects'
      )
      archive.append(
        'This project could not be added to the ZIP file. Please download it on its own.\n',
        { name: `${name} - not downloaded.txt` }
      )
      cb()
    }
    const jobs = projectIds.map(projectId => cb => {
      ProjectGetter.getProject(
        projectId,
        { name: true, 'overleaf.history.id': true },
        (error, project) => {
          if (error) {
            return skipProject(
              projectId,
              nameInArchive('project', usedNames),
              error,
              cb
            )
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
            project.overleaf?.history?.id,
            (error, stream) => {
              const name = nameInArchive(project.name, usedNames)
              if (error) {
                return skipProject(projectId, name, error, cb)
              }
              // An error in an entry would end the whole archive, so the
              // archive reads from a stream that only ever ends
              let settled = false
              const entry = new PassThrough()
              stream.on('error', error => {
                if (settled) return
                settled = true
                stream.unpipe(entry)
                entry.end()
                skipProject(projectId, name, error, cb)
              })
              stream.on('end', () => {
                if (settled) return
                settled = true
                logger.debug(
                  { projectId, name: project.name },
                  'zip stream ended'
                )
                cb()
              })
              stream.pipe(entry)
              archive.append(entry, { name: `${name}.zip` })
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
    // Without a history there is nothing to read it from
    if (zipFromHistory && historyId != null) {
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
