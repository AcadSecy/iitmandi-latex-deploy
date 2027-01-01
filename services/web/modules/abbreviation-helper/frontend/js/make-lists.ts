// The LaTeX of a list of abbreviations and a list of symbols
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import { unitLatex } from './units'

export type Kind = 'abbreviations' | 'symbols'
export type Row = { short: string; meaning: string; unit?: string }

export type Shape = {
  /** chapter and section are headings; none in slides */
  heading: 'chapter' | 'section' | null
  /** tables that go on over several pages do not work in slides and columns */
  canBreak: boolean
}

export const FILES: Record<Kind, string> = {
  abbreviations: 'abbreviations.tex',
  symbols: 'symbols.tex',
}
const TITLES: Record<Kind, string> = {
  abbreviations: 'List of abbreviations',
  symbols: 'List of symbols',
}
// More rows than this may not fit below each other on a page
const ONE_PAGE = 30
// A longer meaning needs a second line
const ONE_LINE = 52

/** What fits the class of the main file */
export function shapeOf(main: string): Shape {
  const match =
    /^[^%\n]*\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/m.exec(main)
  const name = match?.[2].trim() ?? 'article'
  const isSlides = /beamer|poster|slides/i.test(name)
  const hasChapters =
    /report|book|memoir|thesis|scrreprt|scrbook/i.test(name) ||
    /^[^%\n]*\\chapter\s*\{/m.test(main)
  const hasColumns =
    /twocolumn/.test(match?.[1] ?? '') ||
    /IEEEtran|revtex|acmart|sigconf/i.test(name) ||
    /^[^%\n]*\\(?:twocolumn|begin\{multicols)/m.test(main)
  return {
    heading: isSlides ? null : hasChapters ? 'chapter' : 'section',
    canBreak: !isSlides && !hasColumns,
  }
}

/** Plain words as LaTeX; what stands between two $ is a formula */
export function textLatex(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  const parts = line.split('$')
  const isBalanced = (tex: string) => {
    let depth = 0
    for (const char of tex.replace(/\\[^]/g, '')) {
      if (char === '{') depth++
      else if (char === '}' && --depth < 0) return false
    }
    return depth === 0 && !/%|#|(?:^|[^\\])&|\\$/.test(tex)
  }
  if (
    parts.length > 1 &&
    parts.length % 2 === 1 &&
    parts.every((part, i) => i % 2 === 0 || (part.trim() && isBalanced(part)))
  ) {
    return parts
      .map((part, i) => (i % 2 ? `$${part}$` : escapeLatex(part)))
      .join('')
  }
  return escapeLatex(line)
}

/** The words in the text may stand at the start of a sentence, or not */
const capitalised = (text: string) =>
  text
    .trim()
    .replace(/^\p{Ll}(?=[\p{Ll}\s-]|$)/u, letter => letter.toUpperCase())

export function listCode(
  kind: Kind,
  rows: Row[],
  { heading, canBreak }: Shape,
  withHeading = true
): { code: string; needs: PreambleNeeds } {
  const isLong = canBreak && rows.length > ONE_PAGE
  const wraps = rows.some(({ meaning }) => meaning.length > ONE_LINE)
  const hasUnits =
    kind === 'symbols' && rows.some(({ unit }) => Boolean(unit?.trim()))
  const environment = isLong ? 'longtable' : 'tabular'
  const width = hasUnits ? '0.6' : '0.75'
  const columns = `@{}l${wraps ? `p{${width}\\linewidth}` : 'l'}${hasUnits ? 'l' : ''}@{}`
  const lines: string[] = []
  if (withHeading && heading) {
    lines.push(
      `\\${heading}*{${TITLES[kind]}}`,
      `\\addcontentsline{toc}{${heading}}{${TITLES[kind]}}`,
      ''
    )
  }
  lines.push(
    isLong
      ? `\\begin{${environment}}[l]{${columns}}`
      : `\\noindent\n\\begin{${environment}}{${columns}}`
  )
  if (kind === 'symbols') {
    lines.push(
      '  \\toprule',
      `  Symbol & Meaning${hasUnits ? ' & Unit' : ''} \\\\`,
      '  \\midrule',
      ...(isLong ? ['  \\endhead', '  \\bottomrule', '  \\endfoot'] : [])
    )
  }
  for (const { short, meaning, unit } of rows) {
    const cells = [
      kind === 'symbols' ? `$${short}$` : escapeLatex(short),
      textLatex(capitalised(meaning)),
    ]
    if (hasUnits) cells.push(unit?.trim() ? unitLatex(unit, textLatex) : '')
    lines.push(`  ${cells.join(' & ').trimEnd()} \\\\`)
  }
  if (kind === 'symbols' && !isLong) lines.push('  \\bottomrule')
  lines.push(`\\end{${environment}}`)
  const packages = [
    ...(kind === 'symbols' ? [{ name: 'booktabs' }] : []),
    ...(isLong ? [{ name: 'longtable' }] : []),
    ...(hasUnits &&
    rows.some(({ unit }) => /^\s*\\(?:si|unit)\{/.test(unit ?? ''))
      ? [{ name: 'siunitx' }]
      : []),
  ]
  return { code: lines.join('\n'), needs: { packages } }
}
