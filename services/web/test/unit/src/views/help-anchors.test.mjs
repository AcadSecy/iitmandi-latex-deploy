import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const web = path.resolve(import.meta.dirname, '../../../..')
const help = fs.readFileSync(
  path.join(web, 'app/views/general/help.pug'),
  'utf-8'
)

function collectFiles(dir, pattern) {
  return fs
    .readdirSync(dir, { recursive: true })
    .filter(
      name =>
        pattern.test(name) &&
        !/(?:^|[/\\])(test|tests|node_modules)(?:[/\\]|$)/.test(name)
    )
    .map(name => path.join(dir, name))
}

const sourceFiles = [
  ...collectFiles(path.join(web, 'frontend/js'), /\.tsx?$/),
  ...collectFiles(path.join(web, 'modules'), /\.(?:tsx?|pug)$/),
  ...collectFiles(path.join(web, 'app/views'), /\.pug$/),
]

const moduleFiles = collectFiles(path.join(web, 'modules'), /\.(?:tsx?|pug)$/)

describe('links into the help page', () => {
  it('lead to sections that it has, without stale subpaths', () => {
    const anchors = new Set()
    const badSubpathAnchors = []
    for (const file of sourceFiles) {
      const rel = path.relative(web, file)
      const text = fs.readFileSync(file, 'utf-8')
      for (const [match, subpath, anchor] of text.matchAll(
        /["'`]\/learn(\/[^"'`\s#$]*)?#([\w-]+)["'`]/g
      )) {
        if (subpath) {
          badSubpathAnchors.push(`${rel}: ${match}`)
        }
        anchors.add(anchor)
      }
    }
    expect(badSubpathAnchors).toEqual([])
    expect(anchors.size).toBeGreaterThan(5)
    const missing = [...anchors].filter(
      anchor =>
        !new RegExp(
          `(?:h[23]\\.h[34]|details\\.help-question)#${anchor}\\b`
        ).test(help)
    )
    expect(missing).toEqual([])
  })

  it('do not use old upstream wiki subpaths in modules', () => {
    const stale = []
    for (const file of moduleFiles) {
      const rel = path.relative(web, file)
      const text = fs.readFileSync(file, 'utf-8')
      for (const [match] of text.matchAll(
        /["'`]\/learn\/(?:how-to|latex)\/[^"'`\s]+["'`]/g
      )) {
        stale.push(`${rel}: ${match}`)
      }
    }
    expect(stale).toEqual([])
  })
})
