// Helper functions used by GitBridgeController.

import crypto from 'node:crypto'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import settings from '@overleaf/settings'
import logger from '@overleaf/logger'
import { fetchJson, fetchStream } from '@overleaf/fetch-utils'

import DocumentUpdaterHandler from '../../../../app/src/Features/DocumentUpdater/DocumentUpdaterHandler.mjs'
import ProjectEntityHandler from '../../../../app/src/Features/Project/ProjectEntityHandler.mjs'
import SafePath from '../../../../app/src/Features/Project/SafePath.mjs'
import UpdateMerger from '../../../../app/src/Features/ThirdPartyDataStore/UpdateMerger.mjs'
import { FileTooLargeError } from '../../../../app/src/Features/Errors/Errors.js'
import { SizeLimitedStream } from '../../../../app/src/infrastructure/FileWriter.mjs'
import StorageQuotaController from '../../../storage-quota/app/src/StorageQuotaController.mjs'

const PROJECT_HISTORY = settings.apis.project_history.url

function normalizeAndValidateFilePath(fileName) {
  if (!fileName || fileName.includes('\0')) return null

  const normalized = path.posix.normalize(fileName)

  if (normalized.startsWith('/') || normalized.startsWith('..')) return null
  if (normalized === '.git' || normalized.startsWith('.git/')) return null

  return normalized
}

function validateFileName(fileName) {
  const normalized = normalizeAndValidateFilePath(fileName)

  // if normalized path is not acceptable: error
  // if normalized path differs from original: suggest rename
  // if the project can't hold a file of this name: suggest rename
  // otherwise the filename is valid
  if (!normalized) {
    return { file: fileName, state: 'error' }
  }
  if (!SafePath.isCleanPath(normalized)) {
    const cleanFile = normalized.split('/').map(SafePath.clean).join('/')
    return SafePath.isCleanPath(cleanFile)
      ? { file: fileName, cleanFile }
      : { file: fileName, state: 'error' }
  }
  if (normalized !== fileName) {
    return { file: fileName, cleanFile: normalized }
  }
  return null
}

function getSnapshot(projectId, version) {
  return fetchJson(`${PROJECT_HISTORY}/project/${projectId}/version/${version}`)
}

// The hash that Git and the history give to a file with this content
function gitHash(content) {
  const data = Buffer.from(content)
  return crypto
    .createHash('sha1')
    .update(`blob ${data.length}\0`)
    .update(data)
    .digest('hex')
}

function hashInSnapshot(file) {
  if (!file?.data) return null
  return file.data.content != null
    ? gitHash(file.data.content)
    : (file.data.hash ?? null)
}

// Keep a leading UTF-8 BOM because Buffer.toString('utf8') and UpdateMerger do.
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function decodeUtf8Text(bytes) {
  if (bytes.includes(0)) return null
  try {
    return UTF8_DECODER.decode(bytes)
  } catch {
    return null
  }
}

async function getTextInSnapshot(projectId, version, snapshot, name) {
  const data = snapshot.files?.[name]?.data
  if (!data) return ''
  if (data.content != null) return data.content
  const stream = await fetchStream(
    `${PROJECT_HISTORY}/project/${projectId}/version/${version}/${encodeURIComponent(name)}`
  )
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  // A file that was binary or not valid UTF-8 in the base snapshot has no text to merge from
  return decodeUtf8Text(Buffer.concat(chunks)) ?? ''
}

// Download all the changed files before anything changes in the project, so a
// download that fails doesn't leave it half updated, and other people have
// less time to type between the check of the version and the update.
async function downloadFiles(update, folder) {
  const downloads = new Map()
  for (const [index, { name, url }] of update.entries()) {
    if (!url) continue
    const fsPath = path.join(folder, String(index))
    const stream = await fetchStream(url)
    const maxBytes =
      Number.isFinite(settings.maxUploadSize) && settings.maxUploadSize > 0
        ? settings.maxUploadSize
        : 0
    if (maxBytes > 0) {
      await pipeline(
        stream,
        new SizeLimitedStream({ maxSizeBytes: maxBytes }),
        fs.createWriteStream(fsPath)
      )
    } else {
      await pipeline(stream, fs.createWriteStream(fsPath))
    }
    const content = await fsPromises.readFile(fsPath)
    const text = decodeUtf8Text(content)
    const hashes = [gitHash(content)]
    if (text != null) {
      // a document is stored with \n at the end of its lines
      hashes.push(gitHash(text.replace(/\r\n?/g, '\n')))
    }
    downloads.set(name, { fsPath, hashes, bytes: content.length })
  }
  return downloads
}

// How much more a push puts into the project: the whole size of a file, as
// for an upload, less the old text of a document that is still in the project.
function addedBytes(downloads, before, liveDocPaths) {
  let bytes = 0
  for (const [name, download] of downloads) {
    const text = liveDocPaths.has('/' + name)
      ? before.files?.[name]?.data?.content
      : undefined
    const had = text == null ? 0 : Buffer.byteLength(text)
    bytes += Math.max(0, download.bytes - had)
  }
  return bytes
}

// Whether the project holds something that the push doesn't: what other
// people typed, added, renamed or deleted while the push went on.
function hasOtherChanges({ update, downloads, before, after }) {
  const files = after.files || {}
  const pushed = new Set(update.map(file => file.name))
  if (Object.keys(files).some(name => files[name]?.data && !pushed.has(name))) {
    return true
  }
  return update.some(({ name }) => {
    const hash = hashInSnapshot(files[name])
    const download = downloads.get(name)
    return download
      ? !download.hashes.includes(hash)
      : hash !== hashInSnapshot(before.files?.[name])
  })
}

// Push update to Overleaf.
// update is an array of objects: { name: string, url: string | null }, provided by git-bridge
//   name: file path in the new project version (without leading '/')
//   url: download link from git-bridge, null means the file has not changed
// Any existing entities whose paths are not present in update must be deleted.
// Note: entity paths returned by ProjectEntityHandler include a leading '/'

// baseVersion is the version of the project that the push was made from.

async function pushUpdate(projectId, update, postbackUrl, userId, baseVersion) {
  const invalidFiles = []

  update.forEach(file => {
    const validationError = validateFileName(file.name)
    if (validationError) invalidFiles.push(validationError)
  })

  if (invalidFiles.length > 0) {
    await postback(postbackUrl, { code: 'invalidFiles', errors: invalidFiles })
    return
  }

  const downloadFolder = path.join(
    settings.path.dumpFolder,
    `${projectId}_${crypto.randomUUID()}_git-push`
  )

  let releaseQuota
  try {
    await fsPromises.mkdir(downloadFolder, { recursive: true })
    const before = await getSnapshot(projectId, baseVersion)
    let downloads
    try {
      downloads = await downloadFiles(update, downloadFolder)
    } catch (err) {
      if (err instanceof FileTooLargeError) {
        await postback(postbackUrl, {
          code: 'invalidProject',
          errors: ['One or more files exceed the maximum allowed file size.'],
        })
        return
      }
      throw err
    }

    const entities =
      await ProjectEntityHandler.promises.getAllEntities(projectId)
    const liveDocPaths = new Set(entities.docs.map(doc => doc.path))
    const added = addedBytes(downloads, before, liveDocPaths)
    if (added > 0) {
      const { exceeded, release } =
        await StorageQuotaController.reserveProjectUsage(projectId, added)
      if (exceeded) {
        await postback(postbackUrl, {
          code: 'invalidProject',
          errors: [
            'There is not enough storage space left for this push.',
            'The project owner can free some by deleting files or projects,',
            'or ask an administrator for more.',
          ],
        })
        return
      }
      releaseQuota = release
    }

    await applyUpdate({
      projectId,
      update,
      userId,
      baseVersion,
      before,
      downloads,
      entities,
    })
    await releaseQuota?.(Infinity)
    releaseQuota = undefined

    const { version } = await fetchJson(
      `${PROJECT_HISTORY}/project/${projectId}/version`
    )
    const after = await getSnapshot(projectId, version)

    // git-bridge asks for the versions after the one it gets here. With other
    // changes in the project, it has to see this version as a new one, so that
    // the next pull brings them.
    const latestVerId =
      version > baseVersion &&
      hasOtherChanges({ update, downloads, before, after })
        ? version - 1
        : version
    await postback(postbackUrl, { code: 'upToDate', latestVerId })
  } catch (err) {
    await releaseQuota?.(null)
    await postback(postbackUrl, { code: 'error' })
    throw err
  } finally {
    await fsPromises
      .rm(downloadFolder, { recursive: true, force: true })
      .catch(err =>
        logger.warn({ err, projectId }, 'error deleting downloads of a push')
      )
  }
}

async function applyUpdate({
  projectId,
  update,
  userId,
  baseVersion,
  before,
  downloads,
  entities: { docs, files, folders },
}) {
  const entityPaths = [...docs.map(d => d.path), ...files.map(f => f.path)]
  // prepend '/', paths in the entities have it
  const pathsInUpdate = new Set(update.map(f => '/' + f.name))

  // Entities that were there when the push was made and are missing in the
  // update must be deleted, unless somebody changed or deleted them since.
  // What others added since then stays.
  const candidateDeletedPaths = entityPaths.filter(
    p => !pathsInUpdate.has(p) && before.files?.[p.slice(1)]?.data
  )
  const deletedPaths = []
  const removedElsewhere = new Set()
  if (candidateDeletedPaths.length > 0) {
    await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
    const { version: currentVersion } = await fetchJson(
      `${PROJECT_HISTORY}/project/${projectId}/version`
    )
    const current =
      currentVersion === baseVersion
        ? before
        : await getSnapshot(projectId, currentVersion)
    for (const p of candidateDeletedPaths) {
      const name = p.slice(1)
      if (!current.files?.[name]?.data) {
        removedElsewhere.add(p)
        continue
      }
      const beforeHash = hashInSnapshot(before.files[name])
      if (
        beforeHash == null ||
        hashInSnapshot(current.files[name]) !== beforeHash
      ) {
        logger.warn(
          { projectId, path: p },
          'Keeping file edited during git push despite deletion'
        )
        continue
      }
      deletedPaths.push(p)
    }
  }
  const deletedPathSet = new Set(deletedPaths)
  const keptPaths = entityPaths.filter(
    p => !deletedPathSet.has(p) && !removedElsewhere.has(p)
  )

  for (const path of deletedPaths) {
    await UpdateMerger.promises.deleteUpdate(
      userId,
      projectId,
      path,
      'git-bridge'
    )
  }

  // Remove an empty folder in the place of a file of the update, but keep it
  // if another person added a file inside it meanwhile
  const keptFolders = new Set()
  for (const { path } of folders) {
    if (!pathsInUpdate.has(path)) continue
    if (keptPaths.some(p => p.startsWith(path + '/'))) {
      keptFolders.add(path)
      continue
    }
    await UpdateMerger.promises.deleteUpdate(
      userId,
      projectId,
      path,
      'git-bridge'
    )
  }

  // Apply file updates received from git-bridge
  for (const [name, { fsPath }] of downloads) {
    if (keptFolders.has('/' + name)) continue
    const isDoc = docs.some(d => d.path === '/' + name)
    const baseText = isDoc
      ? await getTextInSnapshot(projectId, baseVersion, before, name)
      : undefined
    await UpdateMerger.promises.mergeUpdate(
      userId,
      projectId,
      '/' + name,
      fs.createReadStream(fsPath),
      'git-bridge',
      baseText
    )
  }
}

/*
Postback expected data:

Success: { code: "upToDate", latestVerId: number }
  latestVerId is a new version ID created by the push

Error: 
{ 
  code: "invalidFiles",
  errors: [
    {
      file: "path/to/file",
      cleanFile: "suggested_name"
    },
    {
      file: "path/to/file",
      state: "disallowed"
    }
  ]
}
  cleanFile is interpreted as a sanitized replacement filename
  state "disallowed": git bridge gives a hint "wrong file extension" (not used)

Error: { code: "error" }
  Generic error.

Error (not used): { code: "outOfDate" }
  The pushed snapshot was based on an outdated version.
  It can be used when the snapshot was accepted initially, 
  but later processing discovered the base version was outdated.

Error: no storage space left. The lines are shown to the person who pushed.
{
  code: "invalidProject",
  errors: [
    "error message 1",
    "error message 2"
  ]
}

*/

async function postback(postbackUrl, code) {
  try {
    await fetchJson(postbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(code),
    })
  } catch (err) {
    logger.error(
      { err, postbackUrl, code },
      'Failed to post back to git-bridge'
    )
  }
}

export default {
  normalizeAndValidateFilePath,
  pushUpdate,
}
