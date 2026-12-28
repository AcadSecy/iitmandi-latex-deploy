// What the landing page shows: the pictures LaTeX made (latex/build.sh) and
// the LaTeX source they were made from. Neither changes while the app runs, so
// both are read once.
import crypto from 'node:crypto'
import fs from 'node:fs'
import Path from 'node:path'

const PICTURES_DIR = Path.resolve(
  import.meta.dirname,
  '../../../../public/img/landing-page'
)
const LATEX_DIR = Path.resolve(import.meta.dirname, '../../latex')

let pictures = null
let sourceLines = null

/**
 * The pictures by name, without the extension. Browsers keep files under /img
 * for a year, so the address carries a hash of the contents. An SVG also has
 * its size, which reserves its place on the page before it has loaded.
 *
 * @returns {Record<string, { file: string, width?: number, height?: number }>}
 */
function getPictures() {
  pictures ??= Object.fromEntries(
    fs
      .readdirSync(PICTURES_DIR)
      .filter(file => /\.(svg|webp)$/.test(file))
      .sort()
      .map(file => {
        const contents = fs.readFileSync(Path.join(PICTURES_DIR, file))
        const hash = crypto.createHash('sha256').update(contents).digest('hex')
        const picture = { file: `landing-page/${file}?v=${hash.slice(0, 8)}` }
        if (file.endsWith('.svg')) {
          const [, width, height] = contents
            .toString('utf8')
            .match(/viewBox=['"][-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)['"]/)
          picture.width = Math.round(Number(width))
          picture.height = Math.round(Number(height))
        }
        return [Path.parse(file).name, picture]
      })
  )
  return pictures
}

/**
 * The three LaTeX files, line by line. `block` names the part of the page that
 * a line typesets, and `parts` separates the commands and comments, which are
 * shown in colours of their own.
 *
 * @returns {Array<{ block: string | null, parts: Array<{ type: string, text: string }> }>}
 */
function getSourceLines() {
  sourceLines ??= ['landing.tex', 'hindi.tex', 'mountain.tex'].flatMap(
    (file, index) => {
      const lines = fs
        .readFileSync(Path.join(LATEX_DIR, file), 'utf8')
        .trimEnd()
        .split('\n')
      let block = file === 'hindi.tex' ? 'hindi' : null
      return [
        ...(index > 0 ? [''] : []),
        `% ===== ${file} =====`,
        ...lines,
      ].map(line => {
        if (file === 'landing.tex') {
          const start = line.match(/^\\block\{([a-z-]+)\}/)
          if (start) {
            block = start[1]
          } else if (/^(% \d+$|\\newcommand|\\end\{document\})/.test(line)) {
            block = null
          }
        }
        return { block, parts: splitLine(line) }
      })
    }
  )
  return sourceLines
}

function splitLine(line) {
  if (line.trimStart().startsWith('%')) {
    return [{ type: 'comment', text: line }]
  }
  return line
    .split(/(\\(?:[a-zA-Z@]+|.))/)
    .filter(text => text !== '')
    .map(text => ({
      type: /^\\./.test(text) ? 'command' : 'text',
      text,
    }))
}

export default { getPictures, getSourceLines }
