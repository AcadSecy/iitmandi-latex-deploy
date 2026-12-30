import { expect } from 'chai'
import textmate from '@/features/source-editor/themes/cm6/textmate.json'
import overleafDark from '@/features/source-editor/themes/cm6/overleaf_dark.json'

type Rgb = [number, number, number]

const NAMED_COLORS: Record<string, Rgb> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  blue: [0, 0, 255],
  red: [255, 0, 0],
}

function parseColor(color: string, baseBg?: Rgb): Rgb {
  const value = color.trim().toLowerCase()
  if (value in NAMED_COLORS) {
    return NAMED_COLORS[value]
  }
  if (value.startsWith('#')) {
    const hex =
      value.length === 4
        ? value
            .slice(1)
            .split('')
            .map(ch => ch + ch)
            .join('')
        : value.slice(1)
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ]
  }
  const match = value.match(/^rgba?\(([^)]+)\)$/)
  if (!match) {
    throw new Error(`Unsupported color format: ${color}`)
  }
  const [r, g, b, a = 1] = match[1].split(',').map(part => Number(part.trim()))
  if (a < 1 && baseBg) {
    return [
      Math.round(r * a + baseBg[0] * (1 - a)),
      Math.round(g * a + baseBg[1] * (1 - a)),
      Math.round(b * a + baseBg[2] * (1 - a)),
    ]
  }
  return [r, g, b]
}

function luminance([r, g, b]: Rgb): number {
  const linear = (channel: number) => {
    const s = channel / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

function contrastRatio(fg: Rgb, bg: Rgb): number {
  const l1 = luminance(fg)
  const l2 = luminance(bg)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('default editor theme contrast', function () {
  for (const [name, definition] of [
    ['textmate', textmate],
    ['overleaf_dark', overleafDark],
  ] as const) {
    it(`keeps ${name} token colors at or above 4.5:1 against the editor background`, function () {
      const editorBg = parseColor(definition.theme['&'].backgroundColor)
      for (const [token, style] of Object.entries(definition.highlightStyle)) {
        if (!('color' in style) || typeof style.color !== 'string') {
          continue
        }
        const tokenBg =
          'backgroundColor' in style &&
          typeof style.backgroundColor === 'string'
            ? parseColor(style.backgroundColor, editorBg)
            : editorBg
        const ratio = contrastRatio(parseColor(style.color, tokenBg), tokenBg)
        expect(ratio, `${name} ${token}`).to.be.at.least(4.5)
      }
      const gutterStyle = definition.theme['.cm-gutters']
      const gutterRatio = contrastRatio(
        parseColor(gutterStyle.color),
        parseColor(gutterStyle.background)
      )
      expect(gutterRatio, `${name} .cm-gutters`).to.be.at.least(4.5)
    })
  }

  it('keeps overleaf_dark commands readable on the active line', function () {
    const activeLine = parseColor(
      overleafDark.theme['.cm-activeLine'].background
    )
    for (const token of ['.tok-keyword', '.tok-typeName'] as const) {
      const ratio = contrastRatio(
        parseColor(overleafDark.highlightStyle[token].color),
        activeLine
      )
      expect(ratio, token).to.be.at.least(4.5)
    }
  })

  it('keeps textmate .tok-invalid at or above 4.5:1 on the active line', function () {
    const editorBg = parseColor(textmate.theme['&'].backgroundColor)
    const activeLineBg = parseColor(
      textmate.theme['.cm-activeLine'].background,
      editorBg
    )
    const invalidStyle = textmate.highlightStyle['.tok-invalid']
    const invalidBg = parseColor(invalidStyle.backgroundColor, activeLineBg)
    const ratio = contrastRatio(parseColor(invalidStyle.color), invalidBg)
    expect(ratio).to.be.at.least(4.5)
  })
})
