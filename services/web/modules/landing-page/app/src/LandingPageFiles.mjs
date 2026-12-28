// What the landing page shows: the pictures LaTeX made (latex/build.sh).
import crypto from 'node:crypto'
import fs from 'node:fs'
import Path from 'node:path'

const PICTURES_DIR = Path.resolve(
  import.meta.dirname,
  '../../../../public/img/landing-page'
)
let pictures = null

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

export default { getPictures }
