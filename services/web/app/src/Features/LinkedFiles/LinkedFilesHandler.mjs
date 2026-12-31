import fs from 'node:fs'
import mongodb from 'mongodb-legacy'
import FileWriter from '../../infrastructure/FileWriter.mjs'
import EditorController from '../Editor/EditorController.mjs'
import ProjectLocator from '../Project/ProjectLocator.mjs'
import { Project } from '../../models/Project.mjs'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import DocstoreManager from '../Docstore/DocstoreManager.mjs'
import Errors from '../Errors/Errors.js'
import StorageQuota from '../../../../modules/storage-quota/app/src/StorageQuota.mjs'
import StorageQuotaController from '../../../../modules/storage-quota/app/src/StorageQuotaController.mjs'
import LinkedFilesErrors from './LinkedFilesErrors.mjs'
import { callbackifyAll } from '@overleaf/promise-utils'

function isHashSharedInProject(rootFolder, hash) {
  let count = 0
  for (const existingHash of StorageQuota.collectFileHashes(rootFolder)) {
    if (existingHash === hash) {
      count++
      if (count > 1) return true
    }
  }
  return false
}

async function getExistingEntityBytes(projectId, parentFolderId, name) {
  const { element: folder } = await ProjectLocator.promises.findElement({
    project_id: projectId,
    element_id: parentFolderId,
    type: 'folder',
  })
  const existingFile = folder?.fileRefs?.find(f => f.name === name)
  if (existingFile?.hash) {
    const project = await ProjectGetter.promises.getProject(projectId, {
      'overleaf.history.id': 1,
      rootFolder: 1,
    })
    const historyId = project?.overleaf?.history?.id
    if (historyId == null) return 0
    if (isHashSharedInProject(project.rootFolder?.[0], existingFile.hash)) {
      return 0
    }
    const stats = await HistoryManager.promises.getBlobStats(historyId, [
      existingFile.hash,
    ])
    return stats.totalBytes
  }
  const existingDoc = folder?.docs?.find(d => d.name === name)
  if (existingDoc?._id) {
    const doc = await DocstoreManager.promises.getDoc(
      projectId,
      existingDoc._id
    )
    return (doc?.lines || []).reduce(
      (sum, line) => sum + Buffer.byteLength(line) + 1,
      0
    )
  }
  return 0
}

async function reserveQuotaForImport(projectId, parentFolderId, name, fsPath) {
  if (!StorageQuotaController.isEnabled()) return
  const stat = await fs.promises.lstat(fsPath)
  const existingBytes = await getExistingEntityBytes(
    projectId,
    parentFolderId,
    name
  )
  const delta = stat.size - existingBytes
  if (delta <= 0) return
  const { exceeded, release } =
    await StorageQuotaController.reserveProjectUsage(projectId, delta)
  if (exceeded) {
    throw new Errors.StorageQuotaExceededError()
  }
  return release
}

const { ObjectId } = mongodb

const { ProjectNotFoundError, V1ProjectNotFoundError, BadDataError } =
  LinkedFilesErrors

const LinkedFilesHandler = {
  async getFileById(projectId, fileId) {
    const { element, path, folder } = await ProjectLocator.promises.findElement(
      {
        project_id: projectId,
        element_id: fileId,
        type: 'file',
      }
    )
    return { file: element, path, parentFolder: folder }
  },

  async getSourceProject(data) {
    const projection = { _id: 1, name: 1, overleaf: 1 } // include the historyId for future use
    if (data.v1_source_doc_id != null) {
      // v1_source_doc_id must be a string or a number.
      if (
        typeof data.v1_source_doc_id !== 'string' &&
        typeof data.v1_source_doc_id !== 'number'
      ) {
        throw new BadDataError('invalid v1_source_doc_id')
      }
      const project = await Project.findOne(
        { 'overleaf.id': data.v1_source_doc_id },
        projection
      ).exec()

      if (project == null) {
        throw new V1ProjectNotFoundError()
      }

      return project
    } else if (data.source_project_id != null) {
      // source_project_id must be a plain ObjectId string.
      if (
        typeof data.source_project_id !== 'string' ||
        !ObjectId.isValid(data.source_project_id)
      ) {
        throw new BadDataError('invalid source_project_id')
      }
      const project = await ProjectGetter.promises.getProject(
        data.source_project_id,
        projection
      )

      if (project == null) {
        throw new ProjectNotFoundError()
      }

      return project
    } else {
      throw new BadDataError('neither v1 nor v2 id present')
    }
  },

  async importFromStream(
    projectId,
    readStream,
    linkedFileData,
    name,
    parentFolderId,
    userId,
    writeOptions = {}
  ) {
    const fsPath = await FileWriter.promises.writeStreamToDisk(
      projectId + '_linked-files-handler-stream',
      readStream,
      writeOptions
    )

    let releaseQuota
    try {
      releaseQuota = await reserveQuotaForImport(
        projectId,
        parentFolderId,
        name,
        fsPath
      )
      const file = await EditorController.promises.upsertFile(
        projectId,
        parentFolderId,
        name,
        fsPath,
        linkedFileData,
        'upload',
        userId
      )
      await releaseQuota?.(Infinity)
      return file
    } catch (err) {
      await releaseQuota?.(null)
      throw err
    } finally {
      await fs.promises.unlink(fsPath).catch(() => {})
    }
  },

  async importContent(
    projectId,
    content,
    linkedFileData,
    name,
    parentFolderId,
    userId
  ) {
    const fsPath = await FileWriter.promises.writeContentToDisk(
      projectId + '_linked-files-handler-content',
      content
    )

    let releaseQuota
    try {
      releaseQuota = await reserveQuotaForImport(
        projectId,
        parentFolderId,
        name,
        fsPath
      )
      const file = await EditorController.promises.upsertFile(
        projectId,
        parentFolderId,
        name,
        fsPath,
        linkedFileData,
        'upload',
        userId
      )
      await releaseQuota?.(Infinity)
      return file
    } catch (err) {
      await releaseQuota?.(null)
      throw err
    } finally {
      await fs.promises.unlink(fsPath).catch(() => {})
    }
  },
}

export default {
  promises: LinkedFilesHandler,
  ...callbackifyAll(LinkedFilesHandler, {
    multiResult: { getFileById: ['file', 'path', 'parentFolder'] },
  }),
}
