// The ZIP that arXiv takes: the project's sources and the .bbl file that
// BibTeX or Biber made in a compile, since arXiv runs neither of them.
import Path from 'node:path'
import { finished } from 'node:stream/promises'
import { promisify } from 'node:util'
import archiver from 'archiver'
import logger from '@overleaf/logger'
import OError from '@overleaf/o-error'
import ClsiManager from '../../../../app/src/Features/Compile/ClsiManager.mjs'
import ProjectZipStreamManager from '../../../../app/src/Features/Downloads/ProjectZipStreamManager.mjs'
import Errors from '../../../../app/src/Features/Errors/Errors.js'

// Files that LaTeX, BibTeX and Biber write on every run. An uploaded copy is
// stale at best and arXiv makes its own, so they stay out of the ZIP.
const BUILD_OUTPUT =
  /\.(aux|bcf|blg|fdb_latexmk|fls|lof|log|lot|run\.xml|synctex|synctex\.gz|synctex\(busy\)|toc)$/i

// latexmk runs with -jobname=output, so this is the .bbl of the main file
const COMPILED_BBL = 'output.bbl'

// A .bbl is text of a few hundred kB at most; anything far bigger is not one.
const MAX_BBL_BYTES = 16 * 1024 * 1024

const getFileStream = promisify(ProjectZipStreamManager.getFileStream)

/**
 * @typedef {{ name: string, doc: { lines: string[] } } | { name: string, file: object }} Entry
 * @typedef {{ name: string, content: Buffer }} Bbl
 */

/**
 * The name arXiv looks for the bibliography under: the main file's, next to
 * it, with .bbl for its extension.
 *
 * @param {string} rootDocPath a project path, e.g. '/paper/main.tex'
 * @returns {string} a ZIP entry name, e.g. 'paper/main.bbl'
 */
function bblPathFor(rootDocPath) {
  const path = rootDocPath.replace(/^\/+/, '')
  const extension = Path.posix.extname(path)
  return `${path.slice(0, path.length - extension.length)}.bbl`
}

/**
 * The project path of a document, or null when the project has no such one.
 *
 * @param {Record<string, { _id: any }>} docs by project path
 * @param {any} docId
 * @returns {string | null}
 */
function findDocPath(docs, docId) {
  if (!docId) return null
  const id = docId.toString()
  return (
    Object.keys(docs).find(path => docs[path]._id.toString() === id) ?? null
  )
}

/**
 * @param {string} name
 * @returns {boolean}
 */
function isBuildOutput(name) {
  return BUILD_OUTPUT.test(name)
}

// Project paths come from the project's own file tree; still refuse any that
// could unpack outside the folder the ZIP is unpacked in.
function entryName(projectPath) {
  const name = projectPath.replace(/^\/+/, '')
  const parts = name.split(/[\\/]/)
  if (parts.some(part => part === '' || part === '.' || part === '..')) {
    return null
  }
  return name
}

/**
 * What goes into the ZIP besides the compiled .bbl, sorted by name.
 *
 * @param {Record<string, { lines: string[] }>} docs by project path
 * @param {Record<string, object>} files by project path
 * @param {string | null | undefined} bblName the name the compiled .bbl gets
 * @returns {Entry[]}
 */
function listEntries(docs, files, bblName) {
  /** @type {Entry[]} */
  const entries = []
  for (const [path, doc] of Object.entries(docs)) {
    const name = entryName(path)
    if (name) entries.push({ name, doc })
  }
  for (const [path, file] of Object.entries(files)) {
    const name = entryName(path)
    if (name) entries.push({ name, file })
  }
  return (
    entries
      .filter(({ name }) => !isBuildOutput(name))
      // the compiled .bbl replaces an uploaded one of the same name
      .filter(({ name }) => name !== bblName)
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  )
}

/**
 * The .bbl a build made, or null when it made none or the compile server no
 * longer has it (it keeps builds for a short time only).
 *
 * @param {string} projectId
 * @param {string | null} userId the user of the compile directory
 * @param {string | undefined} clsiServerId
 * @param {string} buildId
 * @returns {Promise<Buffer | null>}
 */
async function getCompiledBbl(projectId, userId, clsiServerId, buildId) {
  let stream
  try {
    stream = await ClsiManager.promises.getOutputFileStream(
      projectId,
      userId,
      clsiServerId,
      buildId,
      COMPILED_BBL
    )
  } catch (error) {
    if (
      error instanceof Errors.OutputFileFetchFailedError &&
      error.info?.status === 404
    ) {
      return null
    }
    throw error
  }
  // read it whole, so that the request can still be refused before any of
  // the ZIP is sent
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > MAX_BBL_BYTES) {
      throw new OError('compiled .bbl is too large', { projectId, buildId })
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * Streams the ZIP. If a file cannot be read, the stream fails: a ZIP without
 * it would fail later on arXiv, in a more confusing way.
 *
 * @param {string} projectId
 * @param {Entry[]} entries
 * @param {Bbl | null} bbl
 * @returns {import('archiver').Archiver}
 */
function createArchive(projectId, entries, bbl) {
  const archive = archiver('zip')
  // errors can come after the response is gone and nothing else listens;
  // unheard, they would bring the process down
  archive.on('error', error => {
    logger.warn({ err: error, projectId }, 'arXiv ZIP stopped')
  })
  addEntries(archive, projectId, entries, bbl).catch(error => {
    if (!archive.destroyed) {
      archive.destroy(error)
    }
  })
  return archive
}

async function addEntries(archive, projectId, entries, bbl) {
  let current = null
  // the download stopped: stop fetching the file being added
  archive.once('close', () => current?.destroy())
  for (const entry of entries) {
    if ('doc' in entry) {
      archive.append(entry.doc.lines.join('\n'), { name: entry.name })
      continue
    }
    current = await getFileStream(projectId, entry.file)
    if (archive.destroyed) {
      current.destroy()
      return
    }
    archive.append(current, { name: entry.name })
    // one file at a time, so that a large project holds one request open
    await finished(current)
  }
  if (bbl) {
    archive.append(bbl.content, { name: bbl.name })
  }
  await archive.finalize()
}

export default {
  COMPILED_BBL,
  bblPathFor,
  findDocPath,
  isBuildOutput,
  listEntries,
  getCompiledBbl,
  createArchive,
}
