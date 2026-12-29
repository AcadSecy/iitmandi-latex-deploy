import Settings from '@overleaf/settings'
import Path from 'node:path'
import fs from 'node:fs'
import FileWriter from '../../infrastructure/FileWriter.mjs'
import Metrics from '../../infrastructure/Metrics.mjs'
import FileSystemImportManager from '../Uploads/FileSystemImportManager.mjs'
import FileTypeManager from '../Uploads/FileTypeManager.mjs'
import EditorController from '../Editor/EditorController.mjs'
import Errors from '../Errors/Errors.js'
import moment from 'moment'
import { callbackifyAll } from '@overleaf/promise-utils'
import ProjectLocator from '../Project/ProjectLocator.mjs'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import ChatApiHandler from '../Chat/ChatApiHandler.mjs'
import DocstoreManager from '../Docstore/DocstoreManager.mjs'
import logger from '@overleaf/logger'
import ChatManager from '../Chat/ChatManager.mjs'
import OError from '@overleaf/o-error'
import ProjectGetter from '../Project/ProjectGetter.mjs'
import ProjectEntityHandler from '../Project/ProjectEntityHandler.mjs'
import LockManager from '../../infrastructure/LockManager.mjs'
import HistoryManager from './HistoryManager.mjs'
import { Snapshot, getDocUpdaterCompatibleRanges } from 'overleaf-editor-core'
import StorageQuota from '../../../../modules/storage-quota/app/src/StorageQuota.mjs'
import StorageQuotaController from '../../../../modules/storage-quota/app/src/StorageQuotaController.mjs'

const RESTORE_LOCK_NAMESPACE = 'projectHistoryRestore'
const RestoreLock = LockManager.withTimeout(6 * 60)

function docBytesFromLines(lines) {
  let total = 0
  for (const line of lines || []) {
    total += Buffer.byteLength(line) + 1
  }
  return total
}

async function snapshotFileBytes(historyId, snapshotFile, pathname) {
  if (snapshotFile.isEditable()) {
    const metadata = snapshotFile.getMetadata()
    const isLinkedFile = metadata && 'provider' in metadata
    if (
      isLinkedFile ||
      !FileTypeManager.isEditable(snapshotFile.getContent(), {
        filename: pathname,
      })
    ) {
      return Buffer.byteLength(snapshotFile.getContent() || '')
    }
    return docBytesFromLines(
      snapshotFile.getContent({ filterTrackedDeletes: true }).split('\n')
    )
  }
  const hash = snapshotFile.getHash()
  if (hash) {
    const stats = await HistoryManager.promises.getBlobStats(historyId, [hash])
    return stats.totalBytes
  }
  return snapshotFile.getByteLength?.() || 0
}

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

async function getCommentThreadIds(projectId) {
  await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
  const raw = await DocstoreManager.promises.getCommentThreadIds(projectId)
  return new Map(Object.entries(raw).map(([doc, ids]) => [doc, new Set(ids)]))
}

const RestoreManager = {
  async restoreFileFromV2(userId, projectId, version, pathname) {
    const fsPath = await RestoreManager._writeFileVersionToDisk(
      projectId,
      version,
      pathname
    )
    try {
      const basename = Path.basename(pathname)
      let dirname = Path.dirname(pathname)
      if (dirname === '.') {
        // no directory
        dirname = ''
      }
      return await RestoreLock.promises.runWithLock(
        RESTORE_LOCK_NAMESPACE,
        projectId,
        async () => {
          let releaseQuota
          try {
            if (StorageQuotaController.isEnabled()) {
              const stat = await fs.promises.lstat(fsPath)
              const { exceeded, release } =
                await StorageQuotaController.reserveProjectUsage(
                  projectId,
                  stat.size
                )
              if (exceeded) {
                throw new Errors.StorageQuotaExceededError()
              }
              releaseQuota = release
            }
            const parentFolderId = await RestoreManager._findOrCreateFolder(
              projectId,
              dirname,
              userId,
              { exactCaseMatch: true }
            )
            const addEntityWithName = async name =>
              await FileSystemImportManager.promises.addEntity(
                userId,
                projectId,
                parentFolderId,
                name,
                fsPath,
                false
              )
            const result = await RestoreManager._addEntityWithUniqueName(
              addEntityWithName,
              basename
            )
            await releaseQuota?.(Infinity)
            return result
          } catch (err) {
            await releaseQuota?.(null)
            throw err
          }
        }
      )
    } finally {
      await fs.promises.unlink(fsPath).catch(() => {})
    }
  },

  async revertFile(userId, projectId, version, pathname, options = {}) {
    return await RestoreLock.promises.runWithLock(
      RESTORE_LOCK_NAMESPACE,
      projectId,
      async () => {
        const threadIds = await getCommentThreadIds(projectId)

        const snapshotRaw = await HistoryManager.promises.getContentAtVersion(
          projectId,
          version
        )
        const snapshot = Snapshot.fromRaw(snapshotRaw)

        const origin = options.origin ?? {
          kind: 'file-restore',
          path: pathname,
          version,
          timestamp: snapshot.getTimestamp()?.toISOString(),
        }

        return await RestoreManager._revertSingleFile(
          userId,
          projectId,
          version,
          pathname,
          threadIds,
          snapshot,
          { origin }
        )
      }
    )
  },

  /**
   *
   * @param {string} userId
   * @param {string} projectId
   * @param {string} version
   * @param {string} pathname
   * @param {Set<string>} threadIds
   * @param {Snapshot} projectSnapshotAtVersion
   * @param {object} options
   */
  async _revertSingleFile(
    userId,
    projectId,
    version,
    pathname,
    threadIds,
    projectSnapshotAtVersion,
    options = {}
  ) {
    const endTimer = Metrics.revertFileDurationSeconds.startTimer()
    const project = await ProjectGetter.promises.getProject(projectId, {
      overleaf: true,
      rootFolder: true,
    })
    if (!project?.overleaf?.history?.rangesSupportEnabled) {
      throw new OError('project does not have ranges support', { projectId })
    }
    const historyId = project.overleaf.history.id

    const basename = Path.basename(pathname)
    let dirname = Path.dirname(pathname)
    if (dirname === '.') {
      // root directory
      dirname = '/'
    }
    const snapshotFile = projectSnapshotAtVersion.getFile(pathname)
    if (!snapshotFile) {
      throw new Errors.NotFoundError('file not found in snapshot', {
        projectId,
        version,
        pathname,
      })
    }

    const file = await ProjectLocator.promises
      .findElementByPath({
        project_id: projectId,
        path: pathname,
        exactCaseMatch: true,
      })
      .catch(err => {
        if (err instanceof Errors.NotFoundError) return null
        throw err
      })

    if (file && file.type !== 'doc' && file.type !== 'file') {
      throw new OError('unexpected file type', { type: file.type })
    }
    const existingFileId = file?.element?._id?.toString()

    let releaseQuota
    if (!options.skipQuotaCheck && StorageQuotaController.isEnabled()) {
      const snapshotHash = !snapshotFile.isEditable()
        ? snapshotFile.getHash()
        : null
      const hashAlreadyInProject =
        Boolean(snapshotHash) &&
        StorageQuota.collectFileHashes(project.rootFolder?.[0]).includes(
          snapshotHash
        )
      const incomingBytes = hashAlreadyInProject
        ? 0
        : await snapshotFileBytes(historyId, snapshotFile, pathname)
      let existingBytes = 0
      if (
        !hashAlreadyInProject &&
        file?.type === 'file' &&
        file.element?.hash &&
        !isHashSharedInProject(project.rootFolder?.[0], file.element.hash)
      ) {
        const stats = await HistoryManager.promises.getBlobStats(historyId, [
          file.element.hash,
        ])
        existingBytes = stats.totalBytes
      } else if (
        !hashAlreadyInProject &&
        file?.type === 'doc' &&
        file.element?._id
      ) {
        const doc = await DocstoreManager.promises.getDoc(
          projectId,
          file.element._id
        )
        existingBytes = docBytesFromLines(doc?.lines)
      }
      const delta = incomingBytes - existingBytes
      if (delta > 0) {
        const { exceeded, release } =
          await StorageQuotaController.reserveProjectUsage(projectId, delta)
        if (exceeded) {
          throw new Errors.StorageQuotaExceededError()
        }
        releaseQuota = release
      }
    }

    try {
      // Look for metadata indicating a linked file.
      const fileMetadata = snapshotFile.getMetadata()
      const isLinkedFile = fileMetadata && 'provider' in fileMetadata

      logger.debug({ fileMetadata }, 'metadata from history')

      if (
        isLinkedFile ||
        !snapshotFile.isEditable() ||
        !FileTypeManager.isEditable(snapshotFile.getContent(), {
          filename: pathname,
        })
      ) {
        const fsPath = await RestoreManager._writeSnapshotFileToDisk(
          historyId,
          snapshotFile
        )
        try {
          const parentFolderId = await RestoreManager._findOrCreateFolder(
            projectId,
            dirname,
            userId,
            { exactCaseMatch: true }
          )
          const newFile = await EditorController.promises.upsertFile(
            projectId,
            parentFolderId,
            basename,
            fsPath,
            fileMetadata,
            options.origin,
            userId
          )
          await releaseQuota?.(Infinity)
          if (existingFileId) threadIds.delete(existingFileId)

          endTimer({ type: 'file' })
          return {
            _id: newFile._id,
            type: 'file',
          }
        } finally {
          await fs.promises.unlink(fsPath).catch(() => {})
        }
      }

      const ranges = getDocUpdaterCompatibleRanges(snapshotFile)

      const documentCommentIds = new Set(
        ranges.comments?.map(({ op: { t } }) => t)
      )
      const commentIdsToDuplicate = Array.from(documentCommentIds).filter(
        id => {
          for (const [docId, ids] of threadIds.entries()) {
            if (docId !== existingFileId && ids.has(id)) return true
          }
          return false
        }
      )

      const newRanges = { changes: ranges.changes, comments: [] }

      if (commentIdsToDuplicate.length > 0) {
        const { newThreads: newCommentIds } =
          await ChatApiHandler.promises.duplicateCommentThreads(
            projectId,
            commentIdsToDuplicate
          )

        logger.debug({ mapping: newCommentIds }, 'replacing comment threads')

        for (const comment of ranges.comments ?? []) {
          if (
            Object.prototype.hasOwnProperty.call(newCommentIds, comment.op.t)
          ) {
            const result = newCommentIds[comment.op.t]
            if (result.error) {
              // We couldn't duplicate the thread, so we need to delete it from
              // the resulting ranges.
              continue
            }
            // We have a new id for this comment thread
            comment.id = result.duplicateId
            comment.op.t = result.duplicateId
          }
          newRanges.comments.push(comment)
        }
      } else {
        newRanges.comments = ranges.comments
      }

      const newCommentThreadData =
        await ChatApiHandler.promises.generateThreadData(
          projectId,
          newRanges.comments.map(({ op: { t } }) => t)
        )

      // Resolve/reopen threads in chat service to match what is in history
      for (const commentRange of newRanges.comments) {
        const threadData = newCommentThreadData[commentRange.op.t]
        if (!threadData) {
          // comment thread was deleted
          continue
        }

        if (commentRange.op.resolved && threadData.resolved == null) {
          // The history snapshot stores the comment's resolved property as a boolean,
          // but it does not include information about who resolved the comment or the timestamp.
          // Until this is fixed, we will resolve the thread with the current user and the current timestamp.
          await ChatApiHandler.promises.resolveThread(
            projectId,
            commentRange.op.t,
            userId
          )
          threadData.resolved = true
          threadData.resolved_by_user_id = userId
          threadData.resolved_at = new Date().toISOString()
        } else if (!commentRange.op.resolved && threadData.resolved != null) {
          await ChatApiHandler.promises.reopenThread(
            projectId,
            commentRange.op.t
          )
          delete threadData.resolved
          delete threadData.resolved_by_user_id
          delete threadData.resolved_at
        }
      }

      await ChatManager.promises.injectUserInfoIntoThreads(newCommentThreadData)

      // Only keep restored comment ranges that point to a valid thread.
      // The chat service won't have generated thread data for deleted threads.
      newRanges.comments = newRanges.comments.filter(
        comment => newCommentThreadData[comment.op.t] != null
      )

      const lines = snapshotFile
        .getContent({ filterTrackedDeletes: true })
        .split('\n')

      const parentFolderId = await RestoreManager._findOrCreateFolder(
        projectId,
        dirname,
        userId,
        { exactCaseMatch: true }
      )

      const { _id } = await EditorController.promises.addDocWithRanges(
        projectId,
        parentFolderId,
        basename,
        lines,
        newRanges,
        options.origin,
        userId,
        { replacement: file, commentThreads: newCommentThreadData }
      )

      await releaseQuota?.(Infinity)

      if (existingFileId) threadIds.delete(existingFileId)

      // For revertProject: The next doc that gets reverted will need to duplicate all the threads seen here.
      threadIds.set(
        _id.toString(),
        new Set(newRanges.comments.map(({ op: { t } }) => t))
      )

      endTimer({ type: 'doc' })
      return {
        _id,
        type: 'doc',
      }
    } catch (err) {
      await releaseQuota?.(null)
      throw err
    }
  },

  async _findOrCreateFolder(projectId, dirname, userId, options = {}) {
    const { lastFolder } = await EditorController.promises.mkdirp(
      projectId,
      dirname,
      userId,
      options
    )
    return lastFolder?._id
  },

  async _addEntityWithUniqueName(addEntityWithName, basename) {
    try {
      return await addEntityWithName(basename)
    } catch (error) {
      if (error instanceof Errors.DuplicateNameError) {
        // Duplicate name, so try with a prefix
        const date = moment(new Date()).format('Do MMM YY H:mm:ss')
        // Move extension to the end so the file type is preserved
        const extension = Path.extname(basename)
        basename = Path.basename(basename, extension)
        basename = `${basename} (Restored on ${date})`
        if (extension !== '') {
          basename = `${basename}${extension}`
        }
        return await addEntityWithName(basename)
      } else {
        throw error
      }
    }
  },

  async revertProject(userId, projectId, version) {
    return await RestoreLock.promises.runWithLock(
      RESTORE_LOCK_NAMESPACE,
      projectId,
      async () => {
        const endTimer = Metrics.revertProjectDurationSeconds.startTimer()
        const project = await ProjectGetter.promises.getProject(projectId, {
          overleaf: true,
        })
        if (!project?.overleaf?.history?.rangesSupportEnabled) {
          throw new OError('project does not have ranges support', {
            projectId,
          })
        }

        const snapshotRaw = await HistoryManager.promises.getContentAtVersion(
          projectId,
          version
        )
        const snapshot = Snapshot.fromRaw(snapshotRaw)

        const pathsAtPastVersion = snapshot.getFilePathnames()

        const origin = {
          kind: 'project-restore',
          version,
          timestamp: snapshot.getTimestamp()?.toISOString(),
        }
        const threadIds = await getCommentThreadIds(projectId)

        let releaseQuota
        if (StorageQuotaController.isEnabled()) {
          const historyId = project.overleaf.history.id
          let incomingBytes = 0
          const binaryHashes = new Set()
          for (const pathname of pathsAtPastVersion) {
            const snapshotFile = snapshot.getFile(pathname)
            if (!snapshotFile) continue
            if (snapshotFile.isEditable()) {
              incomingBytes += await snapshotFileBytes(
                historyId,
                snapshotFile,
                pathname
              )
            } else if (snapshotFile.getHash()) {
              binaryHashes.add(snapshotFile.getHash())
            } else {
              incomingBytes += snapshotFile.getByteLength?.() || 0
            }
          }
          if (binaryHashes.size > 0) {
            const stats = await HistoryManager.promises.getBlobStats(
              historyId,
              Array.from(binaryHashes)
            )
            incomingBytes += stats.totalBytes
          }
          const currentBytes = await StorageQuota.getProjectBytes(projectId)
          const delta = incomingBytes - currentBytes
          if (delta > 0) {
            const { exceeded, release } =
              await StorageQuotaController.reserveProjectUsage(projectId, delta)
            if (exceeded) {
              throw new Errors.StorageQuotaExceededError()
            }
            releaseQuota = release
          }
        }

        const reverted = []
        try {
          const trimLeadingSlash = path => path.replace(/^\//, '')
          const pastSet = new Set(pathsAtPastVersion)
          const pastFolderPrefixes = new Set()
          const hasAncestorInSet = (path, set) => {
            const parts = path.split('/')
            for (let i = 1; i < parts.length; i++) {
              if (set.has(parts.slice(0, i).join('/'))) return true
            }
            return false
          }
          for (const pathname of pathsAtPastVersion) {
            const parts = pathname.split('/')
            for (let i = 1; i < parts.length; i++) {
              pastFolderPrefixes.add(parts.slice(0, i).join('/'))
            }
          }
          // Delete live entries whose path changed between file and folder
          // before restoring pathsAtPastVersion into the tree.
          const entitiesBefore =
            await ProjectEntityHandler.promises.getAllEntities(projectId)
          const pathsToDeleteFirst = [
            ...(entitiesBefore.folders || [])
              .map(folder => trimLeadingSlash(folder.path))
              .filter(
                folderPath =>
                  folderPath !== '' &&
                  pastSet.has(folderPath) &&
                  !hasAncestorInSet(folderPath, pastSet)
              ),
            ...entitiesBefore.docs
              .concat(entitiesBefore.files)
              .map(entity => trimLeadingSlash(entity.path))
              .filter(
                livePath =>
                  pastFolderPrefixes.has(livePath) && !pastSet.has(livePath)
              ),
          ]
          for (const path of pathsToDeleteFirst) {
            await EditorController.promises.deleteEntityWithPath(
              projectId,
              path,
              origin,
              userId
            )
          }

          for (const pathname of pathsAtPastVersion) {
            const res = await RestoreManager._revertSingleFile(
              userId,
              projectId,
              version,
              pathname,
              threadIds,
              snapshot,
              { origin, skipQuotaCheck: true }
            )
            reverted.push({
              id: res._id,
              type: res.type,
              path: pathname,
            })
          }

          const entitiesAtLiveVersion =
            await ProjectEntityHandler.promises.getAllEntities(projectId)

          const pathsAtLiveVersion = entitiesAtLiveVersion.docs
            .map(doc => doc.path)
            .concat(entitiesAtLiveVersion.files.map(file => file.path))
            .map(trimLeadingSlash)

          // Delete files that were not present at the reverted version
          for (const path of pathsAtLiveVersion) {
            if (!pathsAtPastVersion.includes(path)) {
              await EditorController.promises.deleteEntityWithPath(
                projectId,
                path,
                origin,
                userId
              )
            }
          }
        } catch (err) {
          await releaseQuota?.(null)
          throw err
        }
        await releaseQuota?.(Infinity)

        endTimer()
        return reverted
      }
    )
  },

  async _writeFileVersionToDisk(projectId, version, pathname) {
    const url = `${
      Settings.apis.project_history.url
    }/project/${projectId}/version/${version}/${encodeURIComponent(pathname)}`
    try {
      return await FileWriter.promises.writeUrlToDisk(
        projectId + '_restore-manager-version',
        url
      )
    } catch (err) {
      if (err.info?.statusCode === 404) {
        throw new Errors.NotFoundError('file not found in the history', {
          projectId,
          version,
          pathname,
        }).withCause(err)
      }
      throw err
    }
  },

  async _writeSnapshotFileToDisk(historyId, file) {
    if (file.isEditable()) {
      return await FileWriter.promises.writeContentToDisk(
        historyId + '_restore-manager-editable',
        file.getContent()
      )
    } else {
      const hash = file.getHash()
      const { stream } = await HistoryManager.promises.requestBlob(
        historyId,
        hash
      )
      return await FileWriter.promises.writeStreamToDisk(
        historyId + '_restore-manager-blob',
        stream
      )
    }
  },
}

export default { ...callbackifyAll(RestoreManager), promises: RestoreManager }
