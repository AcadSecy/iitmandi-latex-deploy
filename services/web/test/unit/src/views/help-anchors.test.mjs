import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const web = path.resolve(import.meta.dirname, '../../../..')
const help = fs.readFileSync(
  path.join(web, 'app/views/general/help.pug'),
  'utf-8'
)

const files = fs
  .readdirSync(path.join(web, 'frontend/js'), { recursive: true })
  .filter(name => /\.tsx?$/.test(name))

describe('links from the editor into the help page', () => {
  it('lead to sections that it has', () => {
    const anchors = new Set()
    for (const name of files) {
      const text = fs.readFileSync(path.join(web, 'frontend/js', name), 'utf-8')
      for (const [, anchor] of text.matchAll(/["'`]\/learn#([\w-]+)["'`]/g)) {
        anchors.add(anchor)
      }
    }
    expect(anchors.size).toBeGreaterThan(5)
    const missing = [...anchors].filter(
      anchor => !new RegExp(`h[23]\\.h[34]#${anchor}\\b`).test(help)
    )
    expect(missing).toEqual([])
  })
})
