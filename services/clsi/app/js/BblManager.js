import fs from 'node:fs/promises'
import Path from 'node:path'
import logger from '@overleaf/logger'

// arXiv and many publishers ask for the .bbl file that BibTeX made in place of
// the .bib files. Their LaTeX runs as "paper" and reads paper.bbl. Here it runs
// with -jobname=output and only looks for output.bbl, so every citation would
// be a "?". This gives it paper.bbl under that name.

const OUTPUT_BBL = 'output.bbl'

/**
 * The .bbl file of the main document, or null when it is not needed: with a
 * .bib file in the project, BibTeX or Biber makes output.bbl.
 *
 * @param {string} rootResourcePath
 * @param {{ path: string }[]} resources
 * @return {string | null}
 */
export function findReadyMadeBbl(rootResourcePath, resources) {
  const paths = resources.map(resource => resource.path)
  if (
    paths.includes(OUTPUT_BBL) ||
    paths.some(path => path.toLowerCase().endsWith('.bib'))
  ) {
    return null
  }
  const { dir, name } = Path.posix.parse(rootResourcePath)
  const bblPath = Path.posix.join(dir, `${name}.bbl`)
  return paths.includes(bblPath) ? bblPath : null
}

/**
 * @param {string} compileDir
 * @param {string} rootResourcePath
 * @param {{ path: string }[]} resources
 */
async function copyReadyMadeBbl(compileDir, rootResourcePath, resources) {
  const bblPath = findReadyMadeBbl(rootResourcePath, resources)
  if (bblPath == null) {
    return
  }
  logger.debug({ compileDir, bblPath }, 'using the .bbl file of the project')
  await fs.copyFile(
    Path.join(compileDir, bblPath),
    Path.join(compileDir, OUTPUT_BBL)
  )
}

export default {
  findReadyMadeBbl,
  promises: { copyReadyMadeBbl },
}
