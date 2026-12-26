import Path from 'node:path'
import fs from 'node:fs'
import { callbackify } from 'node:util'
import ArchiveManager from './ArchiveManager.mjs'
import { Doc } from '../../models/Doc.mjs'
import DocstoreManager from '../Docstore/DocstoreManager.mjs'
import DocumentHelper from '../Documents/DocumentHelper.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import FileStoreHandler from '../FileStore/FileStoreHandler.mjs'
import FileSystemImportManager from './FileSystemImportManager.mjs'
import ProjectCreationHandler from '../Project/ProjectCreationHandler.mjs'
import ProjectEntityMongoUpdateHandler from '../Project/ProjectEntityMongoUpdateHandler.mjs'
import ProjectRootDocManager from '../Project/ProjectRootDocManager.mjs'
import ProjectDetailsHandler from '../Project/ProjectDetailsHandler.mjs'
import ProjectDeleter from '../Project/ProjectDeleter.mjs'
import { DeletedProjectReasons } from '../Project/DeletedProjectReasons.mjs'
import TpdsProjectFlusher from '../ThirdPartyDataStore/TpdsProjectFlusher.mjs'
import logger from '@overleaf/logger'
import OError from '@overleaf/o-error'
import { StorageQuotaExceededError } from '../Errors/Errors.js'
import StorageQuotaController from '../../../../modules/storage-quota/app/src/StorageQuotaController.mjs'

async function computeImportEntriesBytes(importEntries) {
  let total = 0
  for (const entry of importEntries) {
    if (entry.type === 'doc') {
      for (const line of entry.lines) {
        total += Buffer.byteLength(line) + 1
      }
    } else if (entry.type === 'file') {
      const stat = await fs.promises.lstat(entry.fsPath)
      total += stat.size
    }
  }
  return total
}

async function prepareProjectContents(
  ownerId,
  contentsPath,
  alreadyChargedBytes = 0
) {
  const topLevelDir =
    await ArchiveManager.promises.findTopLevelDirectory(contentsPath)
  const importEntries =
    await FileSystemImportManager.promises.importDir(topLevelDir)
  let addedByManager = 0
  let excessCharged = 0
  if (StorageQuotaController.isEnabled()) {
    const extractedBytes = await computeImportEntriesBytes(importEntries)
    const credited =
      Number.isFinite(alreadyChargedBytes) && alreadyChargedBytes > 0
        ? alreadyChargedBytes
        : 0
    const delta = extractedBytes - credited
    if (delta > 0) {
      if (await StorageQuotaController.wouldExceed(ownerId, delta)) {
        throw new StorageQuotaExceededError()
      }
      addedByManager = delta
    } else if (delta < 0) {
      excessCharged = -delta
    }
  }
  return { topLevelDir, importEntries, addedByManager, excessCharged }
}

function createProjectFromZipArchiveCallback(
  ownerId,
  defaultName,
  zipPath,
  options
) {
  return createProjectFromZipArchive(ownerId, defaultName, zipPath, options)
}

function createProjectFromZipArchiveWithNameCallback(
  ownerId,
  proposedName,
  zipPath,
  attributes
) {
  return createProjectFromZipArchiveWithName(
    ownerId,
    proposedName,
    zipPath,
    attributes
  )
}

export default {
  createProjectFromZipArchive: callbackify(createProjectFromZipArchiveCallback),
  createProjectFromZipArchiveWithName: callbackify(
    createProjectFromZipArchiveWithNameCallback
  ),
  promises: {
    createProjectFromZipArchive,
    createProjectFromZipArchiveWithName,
  },
}

// The project is named after the title in its main file, or defaultName if it
// has none. With keepName it is always defaultName.
async function createProjectFromZipArchive(
  ownerId,
  defaultName,
  zipPath,
  options = {}
) {
  const { keepName = false, alreadyChargedBytes } = options || {}
  const contentsPath = await _extractZip(zipPath)
  let addedByManager = 0
  let project
  try {
    // Only the contents of a single top-level folder are imported, so the path
    // of the main file has to start there too
    const {
      topLevelDir,
      importEntries,
      addedByManager: added,
      excessCharged,
    } = await prepareProjectContents(
      ownerId,
      contentsPath,
      alreadyChargedBytes
    )
    addedByManager = added
    const { path, content } =
      await ProjectRootDocManager.promises.findRootDocFileFromDirectory(
        topLevelDir
      )

    const title = keepName
      ? null
      : DocumentHelper.getTitleFromTexContent(content || '')
    const projectName = title || defaultName
    const uniqueName = await _generateUniqueName(ownerId, projectName)
    project = await ProjectCreationHandler.promises.createBlankProject(
      ownerId,
      uniqueName
    )
    try {
      await _initializeProjectWithEntries(ownerId, project, importEntries)

      if (path) {
        await ProjectRootDocManager.promises.setRootDocFromName(
          project._id,
          path
        )
      }
    } catch (err) {
      // no need to wait for the cleanup here
      ProjectDeleter.promises
        .deleteProject(project._id, {
          deletedReason: DeletedProjectReasons.ZIP_IMPORT_FAILURE,
        })
        .catch(err =>
          logger.error(
            { err, projectId: project._id },
            'there was an error cleaning up project after importing a zip failed'
          )
        )
      throw err
    }
    if (excessCharged > 0) {
      await StorageQuotaController.releaseUsage(ownerId, excessCharged)
    }
    return project
  } catch (err) {
    if (addedByManager > 0) {
      await StorageQuotaController.releaseUsage(ownerId, addedByManager)
    }
    throw err
  } finally {
    await fs.promises.rm(contentsPath, { recursive: true, force: true })
  }
}

async function createProjectFromZipArchiveWithName(
  ownerId,
  proposedName,
  zipPath,
  attributes = {},
  options = {}
) {
  const contentsPath = await _extractZip(zipPath)
  let addedByManager = 0
  try {
    const {
      importEntries,
      addedByManager: added,
      excessCharged,
    } = await prepareProjectContents(
      ownerId,
      contentsPath,
      options?.alreadyChargedBytes
    )
    addedByManager = added
    const uniqueName = await _generateUniqueName(ownerId, proposedName)
    const project = await ProjectCreationHandler.promises.createBlankProject(
      ownerId,
      uniqueName,
      attributes
    )

    try {
      const { fileEntries, docEntries } = await _initializeProjectWithEntries(
        ownerId,
        project,
        importEntries
      )
      const result =
        await ProjectRootDocManager.promises.setRootDocAutomatically(
          project._id
        )
      if (result) project.rootDoc_id = result.rootDocId
      if (excessCharged > 0) {
        await StorageQuotaController.releaseUsage(ownerId, excessCharged)
      }
      return { fileEntries, docEntries, project }
    } catch (err) {
      // no need to wait for the cleanup here
      ProjectDeleter.promises
        .deleteProject(project._id, {
          deletedReason: DeletedProjectReasons.ZIP_IMPORT_FAILURE,
        })
        .catch(err =>
          logger.error(
            { err, projectId: project._id },
            'there was an error cleaning up project after importing a zip failed'
          )
        )
      throw err
    }
  } catch (err) {
    if (addedByManager > 0) {
      await StorageQuotaController.releaseUsage(ownerId, addedByManager)
    }
    throw err
  } finally {
    await fs.promises.rm(contentsPath, { recursive: true, force: true })
  }
}

async function _extractZip(zipPath) {
  const destination = Path.join(
    Path.dirname(zipPath),
    `${Path.basename(zipPath, '.zip')}-${Date.now()}`
  )
  try {
    await ArchiveManager.promises.extractZipArchive(zipPath, destination)
  } catch (error) {
    logger.debug({ zipPath, error }, 'error extracting from zip archive')
    await fs.promises.rm(destination, { recursive: true, force: true })
    throw error
  }
  return destination
}

async function _generateUniqueName(ownerId, originalName) {
  const fixedName = ProjectDetailsHandler.fixProjectName(originalName)
  const uniqueName = await ProjectDetailsHandler.promises.generateUniqueName(
    ownerId,
    fixedName
  )
  return uniqueName
}

async function _initializeProjectWithEntries(ownerId, project, importEntries) {
  const { fileEntries, docEntries } = await _createEntriesFromImports(
    project,
    importEntries
  )
  const projectVersion =
    await ProjectEntityMongoUpdateHandler.promises.createNewFolderStructure(
      project._id,
      docEntries,
      fileEntries
    )
  await _notifyDocumentUpdater(project, ownerId, {
    newFiles: fileEntries,
    newDocs: docEntries,
    newProject: { version: projectVersion },
  })
  await TpdsProjectFlusher.promises.flushProjectToTpds(project._id)
  return { fileEntries, docEntries }
}

/**
 * Create project docs and files using concurrent workers.
 * Returns the created entries grouped by type, in the correct order.
 */
async function _createEntriesFromImports(project, importEntries) {
  const createdEntries = new Array(importEntries.length)
  let nextIndex = 0
  let firstError

  async function worker() {
    while (firstError == null) {
      const currentIndex = nextIndex
      nextIndex++

      if (currentIndex >= importEntries.length) {
        return
      }

      try {
        createdEntries[currentIndex] = await _createEntryFromImport(
          project,
          importEntries[currentIndex]
        )
      } catch (error) {
        firstError = firstError ?? error
        return
      }
    }
  }

  await Promise.allSettled(
    Array.from({ length: Math.min(5, importEntries.length) }, () => worker())
  )

  if (firstError != null) {
    throw firstError
  }

  const fileEntries = []
  const docEntries = []

  for (const createdEntry of createdEntries) {
    switch (createdEntry.type) {
      case 'doc': {
        docEntries.push(createdEntry.entry)
        break
      }
      case 'file': {
        fileEntries.push(createdEntry.entry)
        break
      }
    }
  }

  return { fileEntries, docEntries }
}

async function _createEntryFromImport(project, importEntry) {
  switch (importEntry.type) {
    case 'doc': {
      return {
        type: 'doc',
        entry: await _createDoc(
          project,
          importEntry.projectPath,
          importEntry.lines
        ),
      }
    }
    case 'file': {
      return {
        type: 'file',
        entry: await _createFile(
          project,
          importEntry.projectPath,
          importEntry.fsPath
        ),
      }
    }
    default: {
      throw new Error(`Invalid import type: ${importEntry.type}`)
    }
  }
}

async function _createDoc(project, projectPath, docLines) {
  const projectId = project._id
  const docName = Path.basename(projectPath)
  const doc = new Doc({ name: docName })
  await DocstoreManager.promises.updateDoc(
    projectId.toString(),
    doc._id.toString(),
    docLines,
    0,
    {}
  )
  return { doc, path: projectPath, docLines: docLines.join('\n') }
}

async function _createFile(project, projectPath, fsPath) {
  const projectId = project._id
  const historyId = project.overleaf?.history?.id
  if (!historyId) {
    throw new OError('missing history id')
  }
  const fileName = Path.basename(projectPath)
  const { createdBlob, fileRef } =
    await FileStoreHandler.promises.uploadFileFromDiskWithHistoryId(
      projectId,
      historyId,
      { name: fileName },
      fsPath
    )
  return { createdBlob, file: fileRef, path: projectPath }
}

async function _notifyDocumentUpdater(project, userId, changes) {
  const projectHistoryId =
    project.overleaf && project.overleaf.history && project.overleaf.history.id
  await DocumentUpdaterHandler.promises.updateProjectStructure(
    project._id,
    projectHistoryId,
    userId,
    changes,
    null
  )
}
