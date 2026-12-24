import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import pug from 'pug'

const METADATA = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../app/views/_metadata.pug'
)

function titleOf(locals) {
  const html = pug.renderFile(METADATA, {
    settings: { appName: 'Test LaTeX', social: {} },
    translate: key => `[${key}]`,
    buildImgPath: name => name,
    buildBaseAssetPath: name => name || '',
    ...locals,
  })
  return html.match(/<title[^>]*>([^<]*) - Test LaTeX/)[1]
}

describe('The title of a page', function () {
  it('is translated when it is a text of the portal', function () {
    expect(titleOf({ title: 'share' })).to.equal('[share]')
  })

  it('stays as it is when it is the name of a project', function () {
    expect(titleOf({ title: 'share', titleIsName: true })).to.equal('share')
    expect(titleOf({ title: 'constructor', titleIsName: true })).to.equal(
      'constructor'
    )
  })
})
