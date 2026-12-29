import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import pug from 'pug'
import * as sass from 'sass'

const require = createRequire(import.meta.url)

function parseColors(scss) {
  const map = new Map()
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    const [, name, raw] = match
    const value = raw.trim()
    if (/^#[0-9a-f]{3,6}$/i.test(value)) {
      map.set(name, value)
    } else if (value.startsWith('$') && map.has(value.slice(1))) {
      map.set(name, map.get(value.slice(1)))
    }
  }
  return map
}

function luminance(hex) {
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
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function resolveVar(value, colors) {
  const trimmed = value.trim()
  if (/^#[0-9a-f]{3,6}$/i.test(trimmed)) return trimmed
  const match = trimmed.match(/^var\(--([a-z0-9-]+)\)$/)
  if (!match) throw new Error(`Cannot resolve color: ${value}`)
  const name = match[1]
  if (colors.has(name)) return colors.get(name)
  throw new Error(`Unknown color token: --${name}`)
}

function readDecl(css, selectorPattern, prop) {
  for (const match of css.matchAll(
    new RegExp(`(?:^|\\n)${selectorPattern}\\s*\\{([^}]*)\\}`, 'g')
  )) {
    const propMatch = match[1].match(
      new RegExp(`(?:^|\\n)\\s*${prop}:\\s*([^;]+);`)
    )
    if (propMatch) return propMatch[1].trim()
  }
  return null
}

describe('admin shell view', () => {
  it('renders shared navigation and marks the current section', () => {
    const locals = {
      hasAdminAccess: () => true,
      hasAdminCapability: () => true,
      hasFeature: () => false,
      canRedirectToAdminDomain: () => false,
      getSessionUser: () => ({}),
      settings: {
        adminPrivilegeAvailable: true,
        appName: 'Test',
        nav: {},
        i18n: { subdomainLang: {} },
      },
      nav: {
        header_extras: [],
        left_footer: [],
        right_footer: [],
      },
      isWebsiteRedesign: true,
      translate: key => key,
    }
    const html = pug.render(
      `include modules/admin-tools/app/views/_admin-shell.pug\n+admin-shell('capacity')`,
      {
        ...locals,
        basedir: path.resolve('.'),
        filename: path.resolve('admin-shell-test.pug'),
      }
    )
    expect(html).toContain('href="/admin/capacity" aria-current="page"')
    expect(html).toContain('href="/admin/user"')
    expect(html).toContain('href="/admin/project"')
    expect(html).toContain('class="admin-shell-sidebar-footer"')
    expect(html).toContain('class="admin-shell-link" href="/user/settings"')
    expect(html).toContain('class="admin-shell-main"')
  })

  it('meets 4.5:1 link contrast in dark mode across admin surfaces and table rows', () => {
    const stylesheetsDir = path.resolve('frontend/stylesheets')
    const colors = parseColors(
      fs.readFileSync(
        path.join(stylesheetsDir, 'foundations/colors.scss'),
        'utf8'
      )
    )
    const bsRoot = path.dirname(
      path.dirname(require.resolve('bootstrap/package.json'))
    )
    const css = sass.compile(path.join(stylesheetsDir, 'main-style.scss'), {
      loadPaths: [stylesheetsDir, bsRoot],
      silenceDeprecations: ['import'],
      quietDeps: true,
    }).css

    const adminLinkRaw = readDecl(
      css,
      'body\\[data-theme=default\\] \\.admin-shell',
      '--bs-link-color'
    )
    const rootLinkRaw = readDecl(
      css,
      ':root,\\s*\\[data-bs-theme=light\\]',
      '--bs-link-color'
    )
    const plainLinkHex = resolveVar(adminLinkRaw ?? rootLinkRaw, colors)
    const adminLinkRgbRaw = readDecl(
      css,
      'body\\[data-theme=default\\] \\.admin-shell',
      '--bs-link-color-rgb'
    )
    const stripedRaw = readDecl(
      css,
      'body\\[data-theme=default\\] \\.admin-shell :is\\(\\.admin-shell-main, \\.admin-panel-section, \\.admin-danger-zone\\) :is\\(\\.table, table\\)',
      '--bs-table-striped-bg'
    )
    const hoverRaw = readDecl(
      css,
      'body\\[data-theme=default\\] \\.admin-shell :is\\(\\.admin-shell-main, \\.admin-panel-section, \\.admin-danger-zone\\) :is\\(\\.table, table\\)',
      '--bs-table-hover-bg'
    )
    const stripedBg = resolveVar(stripedRaw, colors)
    const hoverBg = resolveVar(hoverRaw, colors)
    const themedLinkHex = colors.get('link-ui-dark')

    for (const bgName of ['neutral-85', 'bg-dark-secondary']) {
      expect(
        contrastRatio(plainLinkHex, colors.get(bgName)),
        `plain link on ${bgName}`
      ).toBeGreaterThanOrEqual(4.5)
    }
    expect(
      contrastRatio(plainLinkHex, stripedBg),
      'plain link on striped row'
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(plainLinkHex, hoverBg),
      'plain link on hover row'
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(themedLinkHex, stripedBg),
      'themed link on striped row'
    ).toBeGreaterThanOrEqual(4.5)
    expect(
      contrastRatio(themedLinkHex, hoverBg),
      'themed link on hover row'
    ).toBeGreaterThanOrEqual(4.5)
    expect(adminLinkRgbRaw).not.toBeNull()
  }, 60_000)
})
