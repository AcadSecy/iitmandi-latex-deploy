// The ZIP that arXiv takes: the project's sources and the files that BibTeX,
// Biber and MakeIndex made in a compile, since arXiv runs none of them.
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

// The files that LaTeX read and wrote in a compile, a line for each time.
// latexmk runs with -jobname=output, so "output" is the main file's name.
const FILE_LIST = 'output.fls'

// What the other programs make for LaTeX to read: bibliographies, indexes,
// glossaries, lists of symbols
const PRINTED_LIST = /\.(acr|bbl|gls|ind|nls|sls)$/i

// What LaTeX makes itself. Any other output.* file that it read is a list with
// an extension the document chose, as \newglossary can.
const LATEX_OUTPUT =
  /\.(acn|alg|aux|bcf|blg|brf|cb2?|chapter|dvi|fdb_latexmk|fls|glg|glo|idx|ilg|ist|loa|lof|log|lol|lot|maf|mtc\d*|nav|nlg|nlo|out|pdf|pre|ps|run\.xml|slg|snm|stderr|stdout|synctex.*|tdo|thm|toc|vrb|w18|xdv|xdy|zip)$/i

// These are text of a few hundred kB at most
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024
// A bibliography per chapter makes one for each
const MAX_LISTS = 200

const getFileStream = promisify(ProjectZipStreamManager.getFileStream)

/**
 * @typedef {{ name: string, doc: { lines: string[] } } | { name: string, file: object }} Entry
 * @typedef {{ name: string, content: Buffer }} CompiledFile
 */

/**
 * The files of BibTeX, Biber and MakeIndex that a compile read, from its list
 * of files: their paths in the compile's output, and the ZIP entry names where
 * arXiv looks for them, with the main file's name in place of "output".
 *
 * @param {string} fileList the text of output.fls
 * @param {string} rootDocPath a project path, e.g. '/paper/main.tex'
 * @returns {{ path: string, name: string }[]}
 */
function listCompiledFiles(fileList, rootDocPath) {
  const lines = fileList.split(/\r?\n/)
  if (!lines[0]?.startsWith('PWD ')) return []
  // LaTeX runs in the main file's folder; the output goes to the top one
  const rootFolder = Path.posix.dirname(rootDocPath)
  const workDir = lines[0].slice('PWD '.length)
  const outputDir =
    rootFolder !== '/' && workDir.endsWith(rootFolder)
      ? workDir.slice(0, workDir.length - rootFolder.length)
      : workDir
  const workPrefix = workDir.endsWith('/') ? workDir : `${workDir}/`
  const rootName = Path.posix.basename(
    rootDocPath,
    Path.posix.extname(rootDocPath)
  )

  const found = new Map()
  for (const line of lines) {
    if (!line.startsWith('INPUT ')) continue
    const absPath = Path.posix.resolve(workDir, line.slice('INPUT '.length))
    const path = Path.posix.relative(outputDir || '/', absPath)
    const isList =
      PRINTED_LIST.test(path) ||
      (path.startsWith('output.') && !LATEX_OUTPUT.test(path))
    // entryName refuses files that are not in the output folder
    if (!isList || found.has(path) || !entryName(path)) continue
    const target = path.startsWith('output.')
      ? Path.posix.join(
          rootFolder,
          path.replace(/^output\./, () => `${rootName}.`)
        )
      : absPath.startsWith(workPrefix)
        ? path
        : Path.posix.join(rootFolder, path)
    const name = entryName(target)
    if (name && found.size < MAX_LISTS) found.set(path, name)
  }
  return Array.from(found, ([path, name]) => ({ path, name }))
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
 * What goes into the ZIP besides the compiled files, sorted by name.
 *
 * @param {Record<string, { lines: string[] }>} docs by project path
 * @param {Record<string, object>} files by project path
 * @param {string[]} [compiledNames] the names the compiled files get
 * @returns {Entry[]}
 */
function listEntries(docs, files, compiledNames = []) {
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
      // a compiled file replaces an uploaded one of the same name
      .filter(({ name }) => !compiledNames.includes(name))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  )
}

/**
 * A file that a build made, or null when it made none or the compile server no
 * longer has it (it keeps builds for a short time only).
 *
 * @param {string} projectId
 * @param {string | null} userId the user of the compile directory
 * @param {string | undefined} clsiServerId
 * @param {string} buildId
 * @param {string} path
 * @returns {Promise<Buffer | null>}
 */
async function getOutputFile(projectId, userId, clsiServerId, buildId, path) {
  let stream
  try {
    stream = await ClsiManager.promises.getOutputFileStream(
      projectId,
      userId,
      clsiServerId,
      buildId,
      path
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
    if (size > MAX_OUTPUT_BYTES) {
      throw new OError('compiled file is too large', {
        projectId,
        buildId,
        path,
      })
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/**
 * The files a build made for arXiv, or null when the compile server no longer
 * has the build.
 *
 * @param {string} projectId
 * @param {string | null} userId the user of the compile directory
 * @param {string | undefined} clsiServerId
 * @param {string} buildId
 * @param {string} rootDocPath the main document of the compile
 * @param {string[]} projectPaths the project's own files, which are not these
 * @returns {Promise<CompiledFile[] | null>}
 */
async function getCompiledFiles(
  projectId,
  userId,
  clsiServerId,
  buildId,
  rootDocPath,
  projectPaths
) {
  const getFile = path =>
    getOutputFile(projectId, userId, clsiServerId, buildId, path)
  const fileList = await getFile(FILE_LIST)
  if (!fileList) return null
  const compiled = []
  for (const { path, name } of listCompiledFiles(
    fileList.toString(),
    rootDocPath
  )) {
    if (projectPaths.includes(`/${path}`)) continue
    const content = await getFile(path)
    if (!content) return null
    compiled.push({ name, content })
  }
  return compiled
}

/**
 * Streams the ZIP. If a file cannot be read, the stream fails: a ZIP without
 * it would fail later on arXiv, in a more confusing way.
 *
 * @param {string} projectId
 * @param {Entry[]} entries
 * @param {CompiledFile[]} compiled
 * @returns {import('archiver').Archiver}
 */
function createArchive(projectId, entries, compiled) {
  const archive = archiver('zip')
  // errors can come after the response is gone and nothing else listens;
  // unheard, they would bring the process down
  archive.on('error', error => {
    logger.warn({ err: error, projectId }, 'arXiv ZIP stopped')
  })
  addEntries(archive, projectId, entries, compiled).catch(error => {
    if (!archive.destroyed) {
      archive.destroy(error)
    }
  })
  return archive
}

async function addEntries(archive, projectId, entries, compiled) {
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
  for (const { name, content } of compiled) {
    archive.append(content, { name })
  }
  await archive.finalize()
}

export default {
  listCompiledFiles,
  findDocPath,
  isBuildOutput,
  listEntries,
  getCompiledFiles,
  createArchive,
}
