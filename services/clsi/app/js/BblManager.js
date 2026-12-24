import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'

// arXiv and many publishers ask for the .bbl file that BibTeX made in place of
// the .bib files. Their LaTeX runs as "paper" and reads paper.bbl. Here it runs
// with -jobname=output and only looks for output.bbl, so every citation would
// be a "?". This gives it paper.bbl under that name.

const OUTPUT_BBL = 'output.bbl'
const OUTPUT_BLG = 'output.blg'

function getSiblingBblPath(rootResourcePath) {
  if (!rootResourcePath) {
    return null
  }
  const { dir, name } = Path.posix.parse(rootResourcePath)
  return Path.posix.join(dir, `${name}.bbl`)
}

/**
 * The .bbl file of the main document, or null when it is not needed: with a
 * .bib file in the project, BibTeX or Biber makes output.bbl.
 *
 * @param {string} rootResourcePath
 * @param {{ path: string }[]} resources
 * @return {string | null}
 */
export function findReadyMadeBbl(rootResourcePath, resources) {
  if (!rootResourcePath || !Array.isArray(resources)) {
    return null
  }
  const paths = resources.map(resource => resource.path)
  if (
    paths.includes(OUTPUT_BBL) ||
    paths.some(path => path.toLowerCase().endsWith('.bib'))
  ) {
    return null
  }
  const bblPath = getSiblingBblPath(rootResourcePath)
  return bblPath != null && paths.includes(bblPath) ? bblPath : null
}

async function removeStaleCopiedBbl(compileDir, siblingBblPath) {
  try {
    await fs.access(Path.join(compileDir, OUTPUT_BLG))
    return
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const outputBblPath = Path.join(compileDir, OUTPUT_BBL)
  const sourceBblPath = Path.join(compileDir, siblingBblPath)
  let outputStat, sourceStat
  try {
    ;[outputStat, sourceStat] = await Promise.all([
      fs.stat(outputBblPath),
      fs.stat(sourceBblPath),
    ])
  } catch (error) {
    if (error.code === 'ENOENT') return
    throw error
  }
  if (
    !outputStat.isFile() ||
    !sourceStat.isFile() ||
    outputStat.size !== sourceStat.size
  ) {
    return
  }
  const [outputBytes, sourceBytes] = await Promise.all([
    fs.readFile(outputBblPath),
    fs.readFile(sourceBblPath),
  ])
  if (outputBytes.equals(sourceBytes)) {
    logger.debug(
      { compileDir, siblingBblPath },
      'removing previously copied output.bbl now that a .bib file is present'
    )
    await fs.unlink(outputBblPath)
  }
}

/**
 * @param {string} compileDir
 * @param {string} rootResourcePath
 * @param {{ path: string }[]} resources
 */
async function copyReadyMadeBbl(compileDir, rootResourcePath, resources) {
  if (!rootResourcePath || !Array.isArray(resources)) {
    return
  }
  const bblPath = findReadyMadeBbl(rootResourcePath, resources)
  if (bblPath == null) {
    const paths = resources.map(resource => resource.path)
    if (
      !paths.includes(OUTPUT_BBL) &&
      paths.some(path => path.toLowerCase().endsWith('.bib'))
    ) {
      const siblingBblPath = getSiblingBblPath(rootResourcePath)
      if (siblingBblPath != null && paths.includes(siblingBblPath)) {
        await removeStaleCopiedBbl(compileDir, siblingBblPath)
      }
    }
    return
  }
  logger.debug({ compileDir, bblPath }, 'using the .bbl file of the project')
  try {
    await fs.copyFile(
      Path.join(compileDir, bblPath),
      Path.join(compileDir, OUTPUT_BBL)
    )
  } catch (error) {
    if (error.code === 'ENOENT') {
      logger.warn(
        { compileDir, bblPath },
        'ready-made .bbl file is missing on disk'
      )
      return
    }
    throw error
  }
}

export default {
  findReadyMadeBbl,
  promises: { copyReadyMadeBbl },
}
