import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const FONTS = path.resolve(import.meta.dirname, '../../../../frontend/fonts')

describe('fonts', function () {
  it('have plain names, since the proxy refuses an address with brackets', function () {
    const odd = fs
      .readdirSync(FONTS, { recursive: true })
      .filter(name => /\.(woff2?|ttf|otf)$/.test(name))
      .filter(name => !/^[\w./-]+$/.test(name))
    expect(odd).to.deep.equal([])
  })
})
