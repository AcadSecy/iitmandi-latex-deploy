import logger from '@overleaf/logger'
import OError from '@overleaf/o-error'
import metrics from '@overleaf/metrics'
import fs from 'node:fs'
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import { pipeline } from 'node:stream'
import { callbackify } from 'node:util'
import isUtf8 from 'utf-8-validate'
import yauzl from 'yauzl'
import Settings from '@overleaf/settings'
import {
  InvalidZipFileError,
  EmptyZipFileError,
  EncryptedZipFileError,
  UnsupportedZipCompressionError,
  ZipContentsTooLargeError,
} from './ArchiveErrors.mjs'
import FileTypeManager from './FileTypeManager.mjs'
import SafePath from '../Project/SafePath.mjs'

const MAX_UNCOMPRESSED_BYTES = 6 * Settings.maxUploadSize // 300MB (by default)

const YAUZL_OPTIONS = { lazyEntries: true, decodeStrings: false }

const UTF8_NAME_FLAG = 0x800
const STORED = 0
const DEFLATED = 8

/**
 * The name of a zip entry, with "/" between folders.
 *
 * A name is in UTF-8 when its flag says so, and otherwise in the DOS code page.
 * But the "Compress" command of macOS and the zip program of Linux write UTF-8
 * without the flag, so an unmarked name that is valid UTF-8 is read as UTF-8.
 * macOS also splits letters such as "é" into two characters. These are joined
 * again, because \includegraphics{résumé} would not find the file otherwise.
 */
function _getEntryName(entry) {
  const bytes = entry.fileNameRaw
  let name
  let nameChanged = false
  if (bytes == null) {
    name = entry.fileName
  } else if (!(entry.generalPurposeBitFlag & UTF8_NAME_FLAG) && isUtf8(bytes)) {
    // an extra field may still hold a better name
    const decoded = yauzl.getFileNameLowLevel(
      UTF8_NAME_FLAG,
      bytes,
      entry.extraFields,
      false
    )
    name = decoded.normalize('NFC')
    nameChanged = name !== decoded
  } else {
    name = yauzl.getFileNameLowLevel(
      entry.generalPurposeBitFlag,
      bytes,
      entry.extraFields,
      false
    )
  }
  // transform backslashes to forwardslashes to accommodate badly-behaved zip archives
  return { entryName: name.replace(/\\/g, '/'), nameChanged }
}

function _shouldIgnoreEntry(entryName) {
  return FileTypeManager.shouldIgnore(
    entryName
      .split('/')
      .filter(name => name !== '' && name !== '.')
      .join('/')
  )
}

/**
 * Check if a zip entry's file path is safe and return its path in the project.
 * Returns null for directory entries.
 * Throws for paths that lead out of the archive.
 *
 * Characters that the editor does not allow in a file name, such as an emoji,
 * are replaced: one such file must not stop the import of all the others.
 */
const MAX_SEGMENT_BYTES = 255

function _truncateUtf8(str, maxBytes) {
  let bytes = 0
  let out = ''
  for (const ch of str) {
    const chBytes = Buffer.byteLength(ch, 'utf8')
    if (bytes + chBytes > maxBytes) break
    out += ch
    bytes += chBytes
  }
  return out
}

function _fitSegmentBytes(segment, maxBytes = MAX_SEGMENT_BYTES) {
  if (Buffer.byteLength(segment, 'utf8') <= maxBytes) return segment
  const ext = Path.posix.extname(segment)
  const extBytes = Buffer.byteLength(ext, 'utf8')
  const truncated =
    ext && extBytes < maxBytes
      ? _truncateUtf8(segment.slice(0, -ext.length), maxBytes - extBytes) + ext
      : _truncateUtf8(segment, maxBytes)
  return SafePath.clean(truncated)
}

function _getProjectPath(entryName) {
  // spaces around a name go, as in an upload of a single file
  const rawElements = entryName.split('/').map(name => name.trim())
  // check if the entry is a directory or has no file name
  const last = rawElements[rawElements.length - 1]
  if (last === '' || last === '.') {
    return null
  }
  // "./main.tex", "/main.tex" and "a//b.tex" are fine, some programs write those
  const elements = rawElements.filter(name => name !== '' && name !== '.')
  if (elements.length === 0) {
    return null
  }
  // check that the file does not use a relative path
  if (elements.includes('..')) {
    throw new Error('relative path')
  }
  return elements.map(name => _fitSegmentBytes(SafePath.clean(name))).join('/')
}

/**
 * Add a number to the name of a file, "a.tex" to "a_1.tex"
 */
function _numberPath(path, number) {
  const { dir, name, ext } = Path.posix.parse(path)
  const suffix = `_${number}`
  const available = MAX_SEGMENT_BYTES - Buffer.byteLength(suffix, 'utf8')
  const extBytes = Buffer.byteLength(ext, 'utf8')
  const numbered =
    ext && extBytes < available
      ? `${_truncateUtf8(name, available - extBytes)}${suffix}${ext}`
      : `${_truncateUtf8(`${name}${ext}`, available)}${suffix}`
  return Path.posix.join(dir, SafePath.clean(numbered))
}

// Kept callback-based: called from event handler in _extractZipFiles
function _writeFileEntry(zipfile, entry, destFile, callback) {
  fs.mkdir(Path.dirname(destFile), { recursive: true }, err => {
    if (err) return callback(err)
    zipfile.openReadStream(entry, (err, readStream) => {
      if (err) return callback(err)
      const writeStream = fs.createWriteStream(destFile)
      pipeline(readStream, writeStream, callback)
    })
  })
}

function _isZipTooLarge(source) {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (err, result) => {
      if (settled) return
      settled = true
      if (err) reject(err)
      else resolve(result)
    }

    yauzl.open(source, YAUZL_OPTIONS, (err, zipfile) => {
      if (err) {
        return done(new InvalidZipFileError().withCause(err))
      }

      // Initial rejection of pathological zips without enumerating the central directory.
      // The per-entry check below applies the real limit after filtering out ignored files.
      if (
        Number.isFinite(Settings.maxEntitiesPerProject) &&
        zipfile.entryCount > Settings.maxEntitiesPerProject * 10
      ) {
        zipfile.close()
        return done(null, true)
      }

      let totalSizeInBytes = null
      let projectEntryCount = 0
      let sawIgnoredEntry = false
      zipfile.on('error', err => done(new InvalidZipFileError().withCause(err)))

      // read all the entries
      zipfile.readEntry()
      zipfile.on('entry', entry => {
        const { entryName } = _getEntryName(entry)
        if (!_shouldIgnoreEntry(entryName)) {
          if (entry.generalPurposeBitFlag & 1) {
            zipfile.close()
            return done(new EncryptedZipFileError())
          }
          if (
            ![undefined, STORED, DEFLATED].includes(entry.compressionMethod)
          ) {
            zipfile.close()
            return done(new UnsupportedZipCompressionError())
          }

          totalSizeInBytes += entry.uncompressedSize

          if (totalSizeInBytes > MAX_UNCOMPRESSED_BYTES) {
            zipfile.close()
            return done(null, true) // total uncompressed size too large
          }

          projectEntryCount++

          if (
            Number.isFinite(Settings.maxEntitiesPerProject) &&
            projectEntryCount > Settings.maxEntitiesPerProject
          ) {
            zipfile.close()
            return done(null, true) // too many files in zip file
          }
        } else {
          sawIgnoredEntry = true
        }

        zipfile.readEntry()
      })

      // no more entries to read
      zipfile.on('end', () => {
        if (totalSizeInBytes === null && sawIgnoredEntry) {
          return done(null, false)
        }
        if (!Number.isFinite(totalSizeInBytes)) {
          logger.warn(
            { source, totalSizeInBytes },
            'error getting bytes of zip'
          )
          return done(new InvalidZipFileError({ info: { totalSizeInBytes } }))
        }
        done(null, false)
      })
    })
  })
}

function _extractZipFiles(source, destination) {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = err => {
      if (settled) return
      settled = true
      if (err) reject(err)
      else resolve()
    }

    yauzl.open(source, YAUZL_OPTIONS, (err, zipfile) => {
      if (err) return done(err)

      zipfile.on('error', err => done(err))
      // read all the entries
      zipfile.readEntry()

      let entryFileCount = 0
      const paths = new Set()
      const dirs = new Set()
      // the number that was last given to a name, so that many entries of the
      // same name do not each start at 1
      const lastNumbers = new Map()
      const nextPath = name => {
        const number = (lastNumbers.get(name) ?? 0) + 1
        lastNumbers.set(name, number)
        return _numberPath(name, number)
      }
      const changedPaths = new Set()
      const renamedDirs = new Map()
      zipfile.on('entry', entry => {
        const { entryName, nameChanged } = _getEntryName(entry)
        if (_shouldIgnoreEntry(entryName)) {
          return zipfile.readEntry()
        }

        let destFile = null
        try {
          const wanted = _getProjectPath(entryName)
          let path = wanted
          if (path != null) {
            // a changed name must not replace another file, and a file and
            // directory must not share the same path
            const parts = path.split('/')
            for (let i = 0; i < parts.length - 1; i++) {
              const wantedDir = parts.slice(0, i + 1).join('/')
              // later entries of the same folder go to the same new name
              let dirPath = renamedDirs.get(wantedDir) ?? wantedDir
              while (paths.has(dirPath)) {
                dirPath = nextPath(wantedDir)
              }
              if (dirPath !== wantedDir) {
                renamedDirs.set(wantedDir, dirPath)
                parts[i] = Path.posix.basename(dirPath)
              }
            }
            const resolved = parts.join('/')
            path = resolved
            const isChanged =
              nameChanged || !`/${entryName}`.endsWith(`/${path}`)
            while (
              changedPaths.has(path) ||
              dirs.has(path) ||
              (isChanged && paths.has(path))
            ) {
              path = nextPath(resolved)
            }
            const finalParts = path.split('/')
            for (let i = 0; i < finalParts.length - 1; i++) {
              dirs.add(finalParts.slice(0, i + 1).join('/'))
            }
            paths.add(path)
            if (isChanged || path !== wanted) {
              changedPaths.add(path)
              logger.debug({ source, entryName, path }, 'zip entry renamed')
            }
            destFile = `${destination}/${path}`
          }
        } catch (err) {
          logger.warn({ err, source, destination }, 'skipping bad file path')
          zipfile.readEntry() // bad path, just skip to the next file
          return
        }
        if (destFile) {
          // only write files
          _writeFileEntry(zipfile, entry, destFile, err => {
            if (err) {
              OError.tag(err, 'error unzipping file entry', {
                source,
                destFile,
              })
              zipfile.close() // bail out, stop reading file entries
              done(new InvalidZipFileError().withCause(err))
            } else {
              entryFileCount++
              zipfile.readEntry() // continue to the next file
            }
          })
        } else {
          // if it's a directory, continue
          zipfile.readEntry()
        }
      })

      // no more entries to read
      zipfile.on('end', () => {
        if (entryFileCount > 0) {
          done()
        } else {
          done(new EmptyZipFileError())
        }
      })
    })
  })
}

async function extractZipArchive(source, destination) {
  let isTooLarge
  try {
    isTooLarge = await ArchiveManager._isZipTooLarge(source)
  } catch (err) {
    OError.tag(err, 'error checking size of zip file')
    throw err
  }

  if (isTooLarge) {
    throw new ZipContentsTooLargeError()
  }

  const timer = new metrics.Timer('unzipDirectory')
  logger.debug({ source, destination }, 'unzipping file')
  try {
    await _extractZipFiles(source, destination)
  } catch (err) {
    OError.tag(err, 'unzip failed', { source, destination })
    throw err
  } finally {
    timer.done()
  }
}

async function findTopLevelDirectory(directory) {
  const files = await fsPromises.readdir(directory)
  if (files.length === 1) {
    const childPath = Path.join(directory, files[0])
    const stat = await fsPromises.stat(childPath)
    if (stat.isDirectory()) {
      return childPath
    }
  }
  return directory
}

const ArchiveManager = {
  _isZipTooLarge,
  extractZipArchive: callbackify(extractZipArchive),
  findTopLevelDirectory: callbackify(findTopLevelDirectory),
  promises: {
    extractZipArchive,
    findTopLevelDirectory,
  },
}

export default ArchiveManager
