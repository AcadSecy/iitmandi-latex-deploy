import fs from 'fs'
import path from 'path'
import sass from 'sass'
import { expect } from 'chai'
import { createRequire } from 'module'
import { pathToFileURL } from 'url'

const webRoot = path.resolve(__dirname, '../../../../..')
const requireFromWeb = createRequire(path.join(webRoot, 'package.json'))

function getBlock(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start === -1) throw new Error(`Selector not found: ${selector}`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  throw new Error(`Unclosed block for selector: ${selector}`)
}

describe('figure modal file card on a small phone', function () {
  it('lets long camera filenames wrap instead of overflowing the card', function () {
    this.timeout(30_000)
    const stylesheetsDir = path.join(webRoot, 'frontend/stylesheets')
    const bsDir = path.dirname(requireFromWeb.resolve('bootstrap/package.json'))
    const css = sass.compileString(
      fs.readFileSync(path.join(stylesheetsDir, 'main-style.scss'), 'utf8'),
      {
        loadPaths: [stylesheetsDir, path.dirname(bsDir)],
        url: new URL(
          pathToFileURL(path.join(stylesheetsDir, 'main-style.scss')).href
        ),
        quietDeps: true,
        importers: [
          {
            findFileUrl(url) {
              if (url.startsWith('bootstrap/')) {
                const clean = url.slice('bootstrap/'.length)
                for (const candidate of [
                  path.join(bsDir, clean),
                  path.join(bsDir, `${clean}.scss`),
                  path.join(
                    bsDir,
                    path.dirname(clean),
                    `_${path.basename(clean)}.scss`
                  ),
                ]) {
                  if (fs.existsSync(candidate))
                    return new URL(pathToFileURL(candidate).href)
                }
              }
              if (url.endsWith('.css')) return new URL('data:text/css,')
              return null
            },
          },
        ],
      }
    ).css

    const container = getBlock(css, '.file-container')
    expect(container).to.include('min-height: 120px;')
    expect(container).to.not.match(/(^|[\s;])height:\s*120px;/)

    const info = getBlock(css, '.file-info')
    expect(info).to.include('min-width: 0;')

    const name = getBlock(css, '.file-name')
    expect(name).to.include('overflow-wrap: anywhere;')
  })
})
