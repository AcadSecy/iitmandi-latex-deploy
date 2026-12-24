// @ts-check

import fs from 'node:fs/promises'

import Path from 'node:path'
import { callbackify } from 'node:util'
import isUtf8 from 'utf-8-validate'
import Settings from '@overleaf/settings'
import { Minimatch } from 'minimatch'

const FILE_IGNORE_MATCHER = new Minimatch(Settings.fileIgnorePattern, {
  // make the whole path matching case-insensitive (previously we were only
  // matching the extension case-insensitively but it seems safer to match the
  // whole path)
  nocase: true,
  // allows matching on paths containing a dot e.g. /.git/foo/bar.txt
  dot: true,
})

const TEXT_EXTENSIONS = new Set(
  Settings.textExtensions.map((/** @type {string} */ ext) => `.${ext}`)
)
const EDITABLE_FILENAMES = Settings.editableFilenames

// allow 3 bytes for every character
const MAX_TEXT_FILE_SIZE = 3 * Settings.max_doc_length

/**
 * @param {string} path
 */
async function isDirectory(path) {
  const stats = await fs.stat(path)
  return stats.isDirectory()
}

/**
 * Determine whether a string can be stored as an editable doc
 *
 * @param {string} content
 * @param {object} [opts]
 * @param {string} [opts.filename] - if a filename is given, the algorithm also
 * checks whether the filename matches the list of editable filenames
 */
function isEditable(content, opts = {}) {
  if (opts.filename != null && !_isTextFilename(opts.filename)) {
    return false
  }

  if (content.length >= Settings.max_doc_length) {
    return false
  }

  // For compatibility with the history service, only accept valid utf8 with no
  // nulls or non-BMP characters as text, eveything else is binary.
  if (content.includes('\x00')) {
    return false
  }
  // non-BMP characters (high and low surrogate characters)
  if (/[\uD800-\uDFFF]/.test(content)) {
    return false
  }
  return true
}

// Characters outside Unicode's basic plane, such as an emoji or the 𝑥 that comes
// with a formula copied from a web page
const ASTRAL_CHARACTER_RX = /[\u{10000}-\u{10ffff}]/gu
const LATEX_FILENAME_RX = /\.(tex|ltx|rtex|rnw|bib)$/i

/**
 * @param {string} filename
 */
function isLatexFilename(filename) {
  return LATEX_FILENAME_RX.test(filename)
}

/**
 * Write the characters that a doc can't hold in LaTeX: letters of a formula as
 * plain letters, the others as \symbol{128512}. Without this, one emoji makes
 * the main file of an imported project a binary file: it can't be edited, and
 * the project can't be compiled.
 *
 * Returns null for files that are not LaTeX or too long for a doc.
 *
 * @param {string} text
 * @param {string} filename
 */
function replaceAstralCharacters(text, filename) {
  if (!isLatexFilename(filename)) {
    return null
  }
  const replaced = text.replace(ASTRAL_CHARACTER_RX, character => {
    const plain = character.normalize('NFKC')
    return plain.length === 1 ? plain : `\\symbol{${character.codePointAt(0)}}`
  })
  return isEditable(replaced) ? replaced : null
}

/**
 * Determine whether a file can be stored as an editable doc
 *
 * @param {string} name - target filename
 * @param {string} fsPath - path of the file on the filesystem
 * @param {'file' | 'doc' | null} existingFileType - current type of the file at
 * the target location
 */
async function getType(name, fsPath, existingFileType) {
  if (existingFileType !== 'doc' && !_isTextFilename(name)) {
    return { binary: true }
  }

  const stat = await fs.stat(fsPath)
  if (stat.size > MAX_TEXT_FILE_SIZE) {
    return { binary: true }
  }

  const bytes = await fs.readFile(fsPath)
  const encoding = _detectEncoding(bytes)
  const text = decode(bytes, encoding)

  if (isEditable(text)) {
    return { binary: false, encoding }
  } else {
    return { binary: true }
  }
}

/**
 * The text of a file in the encoding that getType found
 *
 * @param {Buffer<ArrayBufferLike>} bytes
 * @param {string} encoding
 */
function decode(bytes, encoding) {
  if (encoding === 'windows-1252' || encoding === 'utf-16be') {
    // Buffer has no windows-1252, only latin1, where the bytes for curly
    // quotes, dashes and the euro sign are invisible control characters. It has
    // no big-endian UTF-16 either.
    return new TextDecoder(encoding).decode(bytes)
  }
  return bytes.toString(/** @type {BufferEncoding} */ (encoding))
}

/**
 * The text of a file in whatever encoding it has
 *
 * @param {Buffer<ArrayBufferLike>} bytes
 */
function toText(bytes) {
  return decode(bytes, _detectEncoding(bytes))
}

/**
 * @param {string} path
 */
function shouldIgnore(path) {
  // use minimatch file matching to check if the path should be ignored
  return FILE_IGNORE_MATCHER.match(path)
}

// LaTeX and its helpers also write these, but people keep files of their own
// with such names, such as a measurement in "run1.log"
const BUILD_OUTPUT_RX = /\.(log|out|nlo|ind|glo|gls|glg)$/i
const LATEX_SOURCE_RX = /\.(tex|ltx|rtex|rnw)$/i

/**
 * Whether a file is left over from compiling a document beside it:
 * "thesis.log" is when there is a "thesis.tex" in the same folder.
 *
 * @param {string} filename
 * @param {string[]} filenamesInFolder
 */
function isBuildOutput(filename, filenamesInFolder) {
  if (!BUILD_OUTPUT_RX.test(filename)) {
    return false
  }
  const jobName = filename.replace(BUILD_OUTPUT_RX, '')
  return filenamesInFolder.some(
    other =>
      LATEX_SOURCE_RX.test(other) &&
      other.replace(LATEX_SOURCE_RX, '') === jobName
  )
}

/**
 * @param {string} filename
 */
function _isTextFilename(filename) {
  const basename = Path.basename(filename)
  const extension = Path.extname(filename).toLowerCase()
  return (
    TEXT_EXTENSIONS.has(extension) ||
    EDITABLE_FILENAMES.includes(basename.toLowerCase())
  )
}

/**
 * @param {Buffer<ArrayBufferLike>} bytes
 */
function _detectEncoding(bytes) {
  if (isUtf8(bytes)) {
    return 'utf-8'
  }
  // check for the byte order mark of UTF-16
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return 'utf-16le'
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return 'utf-16be'
  }
  // a superset of latin1 in all but control characters
  return 'windows-1252'
}

export default {
  shouldIgnore,
  isBuildOutput,
  isEditable,
  isLatexFilename,
  replaceAstralCharacters,
  MAX_TEXT_FILE_SIZE,
  decode,
  toText,
  getType: callbackify(getType),
  isDirectory: callbackify(isDirectory),
  promises: {
    getType,
    isDirectory,
  },
}
