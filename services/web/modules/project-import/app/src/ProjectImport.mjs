import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir } from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'
import ProjectRootDocManager from '../../../../app/src/Features/Project/ProjectRootDocManager.mjs'
import ProjectUploadManager from '../../../../app/src/Features/Uploads/ProjectUploadManager.mjs'
import { Project } from '../../../../app/src/models/Project.mjs'

/**
 * Imports one project of a download of several projects, unless the user still
 * has the project that the same files became in an earlier import.
 *
 * @param {string} userId
 * @param {string} name
 * @param {string} zipPath
 * @param {string} importedProjectIds - the projects that this import has already
 *   created or found, separated by commas. Two projects of one download can
 *   hold the same files, and each needs a project of its own.
 * @param {{importAsCopy?: boolean, keepName?: boolean, alreadyChargedBytes?: number, commitQuota?: Function}} [options]
 */
async function importProject(
  userId,
  name,
  zipPath,
  importedProjectIds,
  { importAsCopy, ...options } = {}
) {
  let filesHash
  let unchanged = false
  const project =
    await ProjectUploadManager.promises.createProjectFromZipArchive(
      userId,
      name,
      zipPath,
      {
        ...options,
        findExistingProject: async contentsPath => {
          try {
            filesHash = await hashFiles(name, contentsPath)
            if (importAsCopy) return
            const existing = await Project.findOne(
              {
                owner_ref: userId,
                importedFilesHash: filesHash,
                trashed: { $ne: userId },
                _id: { $nin: importedProjectIds.split(',').filter(Boolean) },
              },
              { _id: 1 }
            ).exec()
            unchanged = existing != null
            return existing
          } catch (err) {
            logger.warn({ err, userId }, 'could not look for an earlier import')
          }
        },
      }
    )
  if (unchanged) return { project, details: { unchanged } }

  if (filesHash) {
    try {
      await Project.updateOne(
        { _id: project._id },
        { $set: { importedFilesHash: filesHash } }
      ).exec()
    } catch (err) {
      logger.warn(
        { err, projectId: project._id },
        'could not record the files of an import'
      )
    }
  }
  return {
    project,
    details: {
      compiler: project.compiler,
      mainFile: await getMainFile(project._id),
    },
  }
}

// Hashes the paths and contents of the files, not the .zip file itself: its
// dates differ between two downloads of the same project.
async function hashFiles(name, directory) {
  const entries = await readdir(directory, {
    recursive: true,
    withFileTypes: true,
  })
  const paths = entries
    .filter(entry => entry.isFile())
    .map(entry =>
      Path.relative(directory, Path.join(entry.parentPath, entry.name))
    )
    .sort()
  const files = []
  for (const path of paths) {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(Path.join(directory, path))) {
      hash.update(chunk)
    }
    files.push([path, hash.digest('hex')])
  }
  // Two projects from different downloads can have identical source files.
  return createHash('sha256')
    .update(JSON.stringify([name.normalize('NFC'), files]))
    .digest('hex')
}

async function getMainFile(projectId) {
  try {
    const rootDoc =
      await ProjectRootDocManager.promises.ensureRootDocumentIsValid(projectId)
    return rootDoc?.rootResourcePath?.replace(/^\//, '')
  } catch (err) {
    logger.warn({ err, projectId }, 'could not read the main file of an import')
  }
}

export default { importProject }
