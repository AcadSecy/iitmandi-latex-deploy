import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import StorageBar from '../../frontend/js/components/storage-bar'

const COLORS_SCSS = path.resolve(
  __dirname,
  '../../../../frontend/stylesheets/foundations/colors.scss'
)
const STORAGE_BAR_SCSS = path.resolve(
  __dirname,
  '../../frontend/stylesheets/storage-bar.scss'
)

function loadColorTokens() {
  const scss = fs.readFileSync(COLORS_SCSS, 'utf8')
  const map: Record<string, string> = {}
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    map[match[1]] = match[2].trim()
  }
  const resolve = (name: string): string => {
    const val = map[name]
    if (!val) throw new Error(`Unknown color token: ${name}`)
    return val.startsWith('$') ? resolve(val.slice(1)) : val
  }
  return Object.fromEntries(Object.keys(map).map(k => [k, resolve(k)]))
}

function luminance(hex: string) {
  const normalized = hex.replace('#', '')
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map(ch => ch + ch)
          .join('')
      : normalized
  const channels = [0, 2, 4].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(fgHex: string, bgHex: string) {
  const l1 = luminance(fgHex)
  const l2 = luminance(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('<StorageBar /> accessibility', function () {
  it('exposes progressbar semantics and uses theme-aware classes instead of low-contrast inline colors', function () {
    const { rerender } = render(<StorageBar share={0.45} label="Storage" />)
    const bar = screen.getByRole('progressbar', { name: 'Storage' })
    expect(bar.getAttribute('aria-valuemin')).to.equal('0')
    expect(bar.getAttribute('aria-valuemax')).to.equal('100')
    expect(bar.getAttribute('aria-valuenow')).to.equal('45')
    const fill = bar.firstElementChild as HTMLElement
    expect(fill.style.width).to.equal('45%')
    expect(fill.style.background).to.equal('')

    rerender(<StorageBar share={0.95} label="Storage" />)
    expect(bar.getAttribute('aria-valuenow')).to.equal('95')
    expect(fill.className).to.include('storage-bar-fill-danger')
  })

  it('meets WCAG 1.4.11 3:1 non-text contrast in both light and dark themes', function () {
    const tokens = loadColorTokens()
    expect(fs.existsSync(STORAGE_BAR_SCSS)).to.equal(true)
    const scss = fs.readFileSync(STORAGE_BAR_SCSS, 'utf8')

    const readVars = (block: string) =>
      Object.fromEntries(
        [...block.matchAll(/--(storage-bar-[a-z-]+):\s*var\(--([a-z0-9-]+)\)/g)].map(
          m => [m[1], tokens[m[2]]]
        )
      )

    const lightBlock = scss.match(/\[data-theme='light'\]\s*\{([\s\S]*?)\}/)?.[1] || ''
    const darkBlock = scss.match(/:root\s*\{([\s\S]*?)\}/)?.[1] || ''

    const light = readVars(lightBlock)
    const dark = readVars(darkBlock)

    expect(
      contrastRatio(dark['storage-bar-fill'], tokens['bg-dark-tertiary']),
      'dark normal fill'
    ).to.be.at.least(3)
    expect(
      contrastRatio(dark['storage-bar-danger'], tokens['bg-dark-tertiary']),
      'dark danger fill'
    ).to.be.at.least(3)
    expect(
      contrastRatio(light['storage-bar-fill'], tokens['bg-light-tertiary']),
      'light normal fill'
    ).to.be.at.least(3)
    expect(
      contrastRatio(light['storage-bar-danger'], tokens['bg-light-tertiary']),
      'light danger fill'
    ).to.be.at.least(3)
  })

  it('clamps empty, negative, non-finite, and over-limit shares and preserves Hindi and long labels', function () {
    const cases: Array<[number, string, boolean]> = [
      [0, '0', false],
      [-0.5, '0', false],
      [Number.NaN, '0', false],
      [Number.POSITIVE_INFINITY, '0', false],
      [Number.NEGATIVE_INFINITY, '0', false],
      [0.894, '89', false],
      [0.9, '90', true],
      [1.75, '100', true],
    ]
    const label = `भंडारण ${'क'.repeat(180)}`
    for (const [share, expected, danger] of cases) {
      const { unmount } = render(<StorageBar share={share} label={label} />)
      const bar = screen.getByRole('progressbar', { name: label })
      expect(bar.getAttribute('aria-valuenow'), String(share)).to.equal(expected)
      const fill = bar.firstElementChild as HTMLElement
      expect(fill.style.width, String(share)).to.equal(`${expected}%`)
      expect(fill.className.includes('storage-bar-fill-danger'), String(share)).to.equal(danger)
      unmount()
    }
  })
})
