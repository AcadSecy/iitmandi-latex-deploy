// Finds the part of the text that a place is in, by the headings before it.
import { readable } from '../../../language-setup/frontend/js/preamble-scan'
import type { DocumentKind, PartId } from './guide'

const LEVELS = ['part', 'chapter', 'section', 'subsection', 'subsubsection']

// The first that fits wins, so "Results and discussion" is the results
const TITLES: [PartId, RegExp][] = [
  ['conclusion', /\b(?:conclu\w*|future work|outlook|closing)\b/i],
  ['abstract', /\b(?:abstract|summary|synopsis)\b/i],
  [
    'literature',
    /\b(?:literature|related work|previous work|earlier work|state of the art|theory|theoretical|background|preliminar\w*)\b/i,
  ],
  [
    'results',
    /\b(?:results?|findings|observations?|calculations?|evaluation)\b/i,
  ],
  [
    'discussion',
    /\b(?:discussion|analysis|sources of error|limitations?|precautions?)\b/i,
  ],
  [
    'method',
    /\b(?:method\w*|materials?|apparatus|equipment|procedure|experiment\w*|design|implementation|approach|set-?up|system|algorithm)\b/i,
  ],
  [
    'introduction',
    /\b(?:introduct\w*|aims?|objectives?|motivation|problem|goals?|overview)\b/i,
  ],
]

const partOfTitle = (title: string): PartId | null =>
  TITLES.find(([, words]) => words.test(title))?.[0] ?? null

const HEADING =
  /\\(part|chapter|section|subsection|subsubsection)\*?\s*(?:\[[^\]]*\]\s*)?\{((?:[^{}]|\{[^{}]*\})*)\}|\\(begin|end)\s*\{((?:abstract|summary|frontchapter))\}/g

/** The part that holds the place, or null when no heading tells */
export function findPart(
  text: string,
  position: number,
  path = ''
): PartId | null {
  const open: { level: number; part: PartId | null }[] = []
  let inAbstract = false
  for (const match of readable(text).matchAll(HEADING)) {
    // a cursor in the heading itself belongs to its part
    if (match.index > position) break
    const [, command, title, edge] = match
    if (edge) {
      inAbstract = edge === 'begin'
      continue
    }
    inAbstract = false
    const level = LEVELS.indexOf(command)
    while (open.length && open.at(-1)!.level >= level) open.pop()
    open.push({ level, part: partOfTitle(title) })
  }
  if (inAbstract) return 'abstract'
  return (
    open.findLast(({ part }) => part)?.part ??
    // chapters/introduction.tex without a heading that tells
    partOfTitle(path.replace(/^.*\//, '').replace(/[-_.\d]+/g, ' '))
  )
}

/** What kind of text it is, as far as one can see */
export function guessKind(text: string): DocumentKind | null {
  const code = readable(text)
  const match =
    /\\documentclass\s*(?:\[((?:[^[\]{}]|\{[^{}]*\})*)\]\s*)?\{([^{}]*)\}/.exec(
      code
    )
  if (!match) return null
  const [, options = '', name] = match
  if (/thesis/i.test(name)) {
    return /\breport\b/.test(options) ? 'project' : 'thesis'
  }
  if (
    /^(?:IEEEtran|elsarticle|acmart|llncs|revtex|svjour|sn-jnl|mdpi)/i.test(
      name
    )
  ) {
    return 'paper'
  }
  if (
    /\\section\*?\{\s*(?:Aim|Apparatus|Procedure|Observations?)\b/i.test(
      code
    ) ||
    /\blab(?:oratory)?\s+report\b/i.test(code)
  ) {
    return 'lab'
  }
  if (/\b(?:master|doctoral|PhD|MS)\b[^\n]{0,30}\bthesis\b/i.test(code)) {
    return 'thesis'
  }
  if (
    /\\chapter\b/.test(code) ||
    /^(?:report|book|scrreprt|memoir)$/.test(name)
  ) {
    return 'project'
  }
  return /\\begin\s*\{abstract\}/.test(code) ? 'paper' : null
}
