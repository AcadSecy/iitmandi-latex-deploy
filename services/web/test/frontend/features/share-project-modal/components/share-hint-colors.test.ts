import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'

const STYLESHEETS = path.resolve(
  __dirname,
  '../../../../../frontend/stylesheets'
)
const read = (file: string) =>
  fs.readFileSync(path.join(STYLESHEETS, file), 'utf8')

const colors = read('foundations/colors.scss')
const themes = read('abstracts/themes-common-variables.scss')

/** The hex colour of a CSS variable in one theme */
function colorOf(name: string, theme: 'dark' | 'light'): string {
  const block =
    themes.match(
      new RegExp(`@mixin ${theme}-themed-variables \\{([^}]*)\\}`)
    )?.[1] ?? ''
  const value = (block + colors).match(
    new RegExp(
      `${name}:\\s*(?:var\\((--[a-z0-9-]+)\\)|(#[0-9a-f]+)|#\\{(\\$[a-z0-9-]+)\\})`,
      'i'
    )
  )
  if (value?.[1]) return colorOf(value[1], theme)
  if (value?.[2]) return value[2]
  const sass = value?.[3].replace('$', '\\$')
  const hex = colors.match(new RegExp(`${sass}:\\s*(#[0-9a-f]+)`, 'i'))?.[1]
  if (!hex) throw new Error(`no colour for ${name}`)
  return hex
}

function luminance(hex: string) {
  const full = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, '$&$&') : hex
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string) {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

describe('hints in the Share window', function () {
  const hint = read('pages/editor/share.scss').match(
    /^\.modal-body-share \{[^]*?\n {2}\.form-text \{\s*color: var\((--[a-z-]+)\);/
  )?.[1]

  it('have a colour that follows the theme, wherever they stand', function () {
    expect(hint).to.equal('--content-secondary-themed')
  })

  for (const theme of ['dark', 'light'] as const) {
    it(`can be read in the ${theme} theme`, function () {
      const text = colorOf(hint!, theme)
      for (const background of [
        '--bg-primary-themed',
        '--bg-secondary-themed',
      ]) {
        expect(
          contrast(text, colorOf(background, theme)),
          background
        ).to.be.at.least(4.5)
      }
    })
  }
})
