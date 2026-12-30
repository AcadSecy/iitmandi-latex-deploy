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

function parseColorTokens(scss) {
  const tokens = new Map()
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    const [, name, raw] = match
    const value = raw.trim()
    if (/^#[0-9a-f]{3,6}$/i.test(value)) {
      tokens.set(name, value)
    } else if (value.startsWith('$')) {
      const ref = value.slice(1)
      if (tokens.has(ref)) tokens.set(name, tokens.get(ref))
    }
  }
  return tokens
}

function parseVarMap(block) {
  const vars = new Map()
  for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
    vars.set(match[1], match[2].trim())
  }
  return vars
}

function resolveVar(name, scopes, tokens) {
  let raw
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (scopes[i].has(name)) {
      raw = scopes[i].get(name)
      break
    }
  }
  if (!raw) throw new Error(`Unknown CSS variable --${name}`)
  const varMatch = raw.match(/^var\(--([a-z0-9-]+)\)$/)
  if (varMatch) return resolveVar(varMatch[1], scopes, tokens)
  if (/^#[0-9a-f]{3,6}$/i.test(raw)) return raw
  throw new Error(`Cannot resolve --${name} = ${raw}`)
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

function extractMixinBlock(scss, name) {
  const match = scss.match(
    new RegExp(`@mixin ${name}\\s*\\{([\\s\\S]*?)\\n\\}`)
  )
  if (!match) throw new Error(`Missing @mixin ${name}`)
  return match[1]
}

function stripMediaQueries(css) {
  let out = ''
  let i = 0
  while (i < css.length) {
    const start = css.indexOf('@media', i)
    if (start === -1) {
      out += css.slice(i)
      break
    }
    out += css.slice(i, start)
    const brace = css.indexOf('{', start)
    let depth = 1
    let pos = brace + 1
    while (pos < css.length && depth > 0) {
      if (css[pos] === '{') depth++
      else if (css[pos] === '}') depth--
      pos++
    }
    i = pos
  }
  return out
}

describe('dark and light theme contrast in layout, footer, project-list, and website-redesign', () => {
  const colorsScss = fs.readFileSync(
    path.join(stylesheetsDir, 'foundations/colors.scss'),
    'utf8'
  )
  const themesScss = fs.readFileSync(
    path.join(stylesheetsDir, 'abstracts/themes-common-variables.scss'),
    'utf8'
  )
  const tokens = parseColorTokens(colorsScss)
  const baseVars = new Map(
    [...tokens.entries()].map(([name, hex]) => [name, hex])
  )
  const darkVars = parseVarMap(
    extractMixinBlock(themesScss, 'dark-themed-variables')
  )
  const lightVars = parseVarMap(
    extractMixinBlock(themesScss, 'light-themed-variables')
  )
  const bsRoot = path.dirname(
    path.dirname(require.resolve('bootstrap/package.json'))
  )
  const css = sass.compile(path.join(stylesheetsDir, 'main-style.scss'), {
    loadPaths: [stylesheetsDir, bsRoot],
    silenceDeprecations: ['import'],
    quietDeps: true,
  }).css
  const topLevelCss = stripMediaQueries(css)

  it('gives cookie banner links the themed link color below the md breakpoint', () => {
    const rule = topLevelCss.match(
      /\.cookie-banner\s+\.cookie-banner-content\s+a,[^{]*\{([^}]*)\}/
    )
    expect(rule, 'cookie banner link rule outside @media').not.toBeNull()
    expect(rule[1]).toContain('color: var(--cookie-banner-link);')
    expect(
      contrastRatio(
        resolveVar('link-ui-dark', [baseVars, darkVars], tokens),
        resolveVar('bg-dark-secondary', [baseVars, darkVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar('link-ui', [baseVars, lightVars], tokens),
        resolveVar('bg-light-primary', [baseVars, lightVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the current plan info icon at or above 4.5:1 in dark and light mode', () => {
    const match = css.match(
      /\.current-plan\s+\.current-plan-label-icon\s*\{([^}]*)\}/
    )
    expect(match).not.toBeNull()
    const colorMatch = match[1].match(/color:\s*var\(--([a-z0-9-]+)\)/)
    expect(colorMatch).not.toBeNull()
    const varName = colorMatch[1]
    expect(
      contrastRatio(
        resolveVar(varName, [baseVars, darkVars], tokens),
        resolveVar('bg-dark-secondary', [baseVars, darkVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar(varName, [baseVars, lightVars], tokens),
        resolveVar('bg-light-secondary', [baseVars, lightVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('switches website-redesign body and heading colors when nested inside a dark-themed ancestor', () => {
    const rule = css.match(
      /\.website-redesign\[data-theme=default\],\s*\[data-theme=default\]\s+\.website-redesign\s*\{([^}]*)\}/
    )
    expect(
      rule,
      'dark theme rule matching both self and ancestor [data-theme=default]'
    ).not.toBeNull()
    const vars = parseVarMap(rule[1])
    expect(
      contrastRatio(
        resolveVar('bs-body-color', [baseVars, darkVars, vars], tokens),
        resolveVar('bg-dark-secondary', [baseVars, darkVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar('bs-heading-color', [baseVars, darkVars, vars], tokens),
        resolveVar('bg-dark-secondary', [baseVars, darkVars], tokens)
      )
    ).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps website-redesign cards readable in both dark and light themes', () => {
    const cardMatch = css.match(/\.website-redesign\s+\.card\s*\{([^}]*)\}/)
    expect(cardMatch).not.toBeNull()
    const cardVars = parseVarMap(cardMatch[1])
    const darkBg = resolveVar(
      'bs-card-bg',
      [baseVars, darkVars, cardVars],
      tokens
    )
    const lightBg = resolveVar(
      'bs-card-bg',
      [baseVars, lightVars, cardVars],
      tokens
    )
    expect(
      contrastRatio(
        resolveVar('content-secondary-themed', [baseVars, darkVars], tokens),
        darkBg
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar('content-primary-themed', [baseVars, darkVars], tokens),
        darkBg
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar('link-ui-themed', [baseVars, darkVars], tokens),
        darkBg
      )
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(
        resolveVar('neutral-70', [baseVars, lightVars], tokens),
        lightBg
      )
    ).toBeGreaterThanOrEqual(4.5)
  })
}, 60_000)
