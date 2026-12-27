import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as sass from 'sass'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)

const stylesheetsDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../frontend/stylesheets'
)

function readSheet(relativePath) {
  return fs.readFileSync(path.join(stylesheetsDir, relativePath), 'utf8')
}

function parseSassColors(scss) {
  const colors = new Map()
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    const [, name, raw] = match
    const value = raw.trim()
    if (/^#[0-9a-f]{3,6}$/i.test(value)) {
      colors.set(name, value)
    } else if (value.startsWith('$')) {
      const ref = value.slice(1)
      if (colors.has(ref)) colors.set(name, colors.get(ref))
    }
  }
  return colors
}

function extractMixinBlock(scss, name) {
  const match = scss.match(
    new RegExp(`@mixin ${name}\\s*\\{([\\s\\S]*?)\\n\\}`)
  )
  if (!match) throw new Error(`Missing @mixin ${name}`)
  return match[1]
}

function relativeLuminance(hex) {
  const clean = hex.replace('#', '')
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map(ch => ch + ch)
          .join('')
      : clean
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrastRatio(a, b) {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function resolveColorVar(block, varName, colors) {
  const match = block.match(
    new RegExp(`--${varName}:\\s*var\\(--([a-z0-9-]+)\\)`)
  )
  if (!match) throw new Error(`Missing --${varName} in block`)
  const target = match[1]
  const hex = colors.get(target)
  if (!hex) throw new Error(`Unknown color token --${target}`)
  return hex
}

describe('focus ring contrast tokens', () => {
  const colors = parseSassColors(readSheet('foundations/colors.scss'))
  const themes = readSheet('abstracts/themes-common-variables.scss')
  const overrides = readSheet('abstracts/variable-overrides.scss')
  const mixins = readSheet('abstracts/mixins.scss')

  it('points Bootstrap and mixin focus rings at the themed token', () => {
    expect(overrides).toContain('$focus-ring-color: var(--focus-ring-color);')
    expect(overrides).toContain('var(--border-danger-themed)')
    expect(overrides).not.toContain('$focus-ring-color: $blue-30;')
    expect(overrides).not.toContain('rgba($red-30, $focus-ring-opacity)')
    expect(mixins).toContain(
      'box-shadow: inset 0 0 0 2px var(--focus-ring-color);'
    )
  })

  it('meets 3:1 contrast in light mode on white and light grey backgrounds', () => {
    const lightBlock = extractMixinBlock(themes, 'light-themed-variables')
    const focusRing = resolveColorVar(lightBlock, 'focus-ring-color', colors)
    const dangerRing = colors.get('border-danger')

    for (const bg of ['white', 'neutral-10', 'neutral-20']) {
      expect(contrastRatio(focusRing, colors.get(bg))).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(dangerRing, colors.get(bg))).toBeGreaterThanOrEqual(
        3
      )
    }
  })

  it('meets 3:1 contrast in dark mode on dark backgrounds and the primary button', () => {
    const darkBlock = extractMixinBlock(themes, 'dark-themed-variables')
    const focusRing = resolveColorVar(darkBlock, 'focus-ring-color', colors)
    const dangerRing = colors.get('border-danger-dark')

    for (const bg of ['neutral-90', 'neutral-85', 'neutral-80']) {
      expect(contrastRatio(focusRing, colors.get(bg))).toBeGreaterThanOrEqual(3)
      expect(contrastRatio(dangerRing, colors.get(bg))).toBeGreaterThanOrEqual(
        3
      )
    }
    expect(
      contrastRatio(focusRing, colors.get('brand-50'))
    ).toBeGreaterThanOrEqual(3)
  })

  it('gives buttons an immediate high-contrast focus outline instead of a low-contrast transitioned shadow', () => {
    const button = readSheet('components/button.scss')
    const pdf = readSheet('pages/editor/pdf.scss')
    const fileTree = readSheet('pages/editor/file-tree.scss')
    const reviewPanel = readSheet('pages/editor/review-panel.scss')

    expect(button).not.toContain('--border-active-dark')
    expect(button).toContain('--bs-btn-focus-box-shadow: none;')
    expect(button).toMatch(
      /\.btn\s*\{[\s\S]*?&:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring-color\);[^}]*outline-offset:\s*2px;/
    )

    const btnTransition = overrides.match(/\$btn-transition:\s*([^;]+);/)
    const inputTransition = overrides.match(/\$input-transition:\s*([^;]+);/)
    expect(btnTransition?.[1]).toBeTruthy()
    expect(btnTransition?.[1]).not.toContain('box-shadow')
    expect(inputTransition?.[1]).toBeTruthy()
    expect(inputTransition?.[1]).not.toContain('box-shadow')

    expect(pdf).not.toMatch(/&:focus\s*\{\s*outline:\s*none;/)
    expect(fileTree).not.toMatch(
      /\.btn:focus(?:-within)?\s*\{\s*outline:\s*none;/
    )
    expect(reviewPanel).toMatch(
      /\.review-mode-switcher-toggle-button\s*\{[\s\S]*?&:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring-color\);/
    )

    // Verify compiled cascade order and transitions
    const bsRoot = path.dirname(
      path.dirname(require.resolve('bootstrap/package.json'))
    )
    const css = sass.compile(path.join(stylesheetsDir, 'main-style.scss'), {
      loadPaths: [stylesheetsDir, bsRoot],
      silenceDeprecations: ['import'],
      quietDeps: true,
    }).css
    const bsOutlineZero = css.indexOf(
      'border-color: var(--bs-btn-hover-border-color);\n  outline: 0;'
    )
    const appOutline = css.indexOf(
      'background-color: var(--bs-btn-bg);\n  outline: 2px solid var(--focus-ring-color);\n  outline-offset: 2px;'
    )
    expect(bsOutlineZero).toBeGreaterThan(-1)
    expect(appOutline).toBeGreaterThan(bsOutlineZero)
    expect(css).toContain(
      'transition: color 0.15s ease-in-out, background-color 0.15s ease-in-out, border-color 0.15s ease-in-out;'
    )
    expect(css).toContain('transition: border-color 0.15s ease-in-out;')
  }, 60_000)
})
