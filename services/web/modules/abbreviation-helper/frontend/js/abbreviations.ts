import { argumentAt } from '../../../submit-check/frontend/js/document-text'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  readHeadings,
  type Heading,
  type Spot,
  type WholeDocument,
} from '../../../todo-list/frontend/js/whole-document'
import { longFormBefore, longFormIn } from './long-form'
import {
  isFormulaOfChemistry,
  isKnown,
  isLoudWord,
  isRomanNumber,
  isUnit,
  looksShort,
} from './word-kinds'

/**
 * missing: nothing says what it means. late: used before that. twice: said
 * again. unused: explained, and then never used. abstract: explained in the
 * abstract only. package: a LaTeX package explains it. known: no need to.
 */
export type Problem =
  | 'missing'
  | 'late'
  | 'twice'
  | 'unused'
  | 'abstract'
  | 'package'
  | 'known'
  | 'fine'

export const PROBLEMS: Problem[] = [
  'missing',
  'late',
  'twice',
  'unused',
  'abstract',
  'fine',
  'package',
  'known',
]

export type Abbreviation = {
  short: string
  long: string
  problem: Problem
  /** what else is the matter with it */
  also: Problem[]
  count: number
  /** the first use outside headings */
  first: Spot
  explained: (Spot & { long: string })[]
  /** stands in the document's own list of abbreviations */
  isListed: boolean
  /** the first use, when "long words (ABC)" can be written there */
  canExplain: boolean
}

const WORD =
  /(?<![\p{L}\p{N}\p{M}\\@_])[A-Za-z][A-Za-z\d]*(?:\\&[A-Z][A-Za-z\d]*)*(?![\p{L}\p{N}\p{M}_@]|\.(?:com|org|in|net|py|m|c|txt|csv|pdf|md)\b)/gu

const OPENS =
  /[([]\s*(?:(?:hereafter|henceforth|abbreviated(?: as| to)?|also called|called|known as|or|short|in short|i\.\s?e\.)\s*,?\s*)?["“‘`']*\s*$/i
const CLOSES = /^["”’']*\s*(?:[)\],;:]|(?:hereafter|from now on|for short)\b)/
const NAMED_BEFORE =
  /(?:,?\s+(?:abbreviated(?: as| to| by)?|shortened to|or simply|or|in short),?|,\s*(?:the\s+)?so-called)\s+["“‘`']*$/i
const MEANS =
  /^\s*(?:stands for|is short for|is the (?:abbreviation|acronym) (?:of|for)|का अर्थ है)\s+(?:the\s+)?([^.,;()\n]{3,110})/

export const LIST_TITLE =
  /^(?:(?:list|table) of )?(?:important |main )?(?:abbreviations?|acronyms?|symbols?|notations?|nomenclature|glossary|short forms|संक्षिप्त.*|प्रतीक.*)(?:(?:,| and| &) ?(?:list of )?(?:abbreviations?|acronyms?|symbols?|notations?|nomenclature|units))*$/i

/** From a heading such as "List of symbols" to the next heading */
export function ownLists(document: WholeDocument, headings: Heading[]) {
  return headings.flatMap((heading, index) =>
    LIST_TITLE.test(heading.title.trim())
      ? [
          {
            from: heading.pos,
            body: heading.end,
            to: headings[index + 1]?.pos ?? document.plain.length,
          },
        ]
      : []
  )
}

/** "ABC & its meaning \\" and "\item[ABC] its meaning" */
export function rowsOf(text: string) {
  const rows: { short: string; long: string; unit: string }[] = []
  const table = text
    .replace(
      /\\begin\s*\{[a-zA-Z]+\*?\}\s*(?:\[[^\]]*\]\s*)?(?:\{(?:[^{}]|\{[^{}]*\})*\}\s*){0,2}|\\end\s*\{[a-zA-Z]+\*?\}|\\(?:end(?:first)?head|end(?:last)?foot|[hc]line|toprule|midrule|bottomrule)(?![a-zA-Z])/g,
      '\\\\'
    )
    .replace(/\\&/g, '\\and ')
  for (const row of table.split(/\\\\(?:\[[^\]]*\])?/)) {
    const cells = row.split('&')
    if (cells.length < 2 || cells[0].length > 80) continue
    const [short, long, unit = ''] = cells.map(cell =>
      cell.replace(/\\and /g, '\\&')
    )
    if (short.trim() && long.trim()) rows.push({ short, long, unit })
  }
  for (const match of text.matchAll(
    /\\item\s*\[([^\]]{1,60})\]\s*([^\\]{2,200}?)(?=\\item|\\end|\n\s*\n|$)/g
  )) {
    rows.push({ short: match[1], long: match[2], unit: '' })
  }
  return rows.map(row => ({
    short: row.short.trim(),
    long: plainText(row.long),
    unit: row.unit.trim(),
  }))
}

/** What the packages acronym, glossaries and acro have been told */
function readPackages(text: string) {
  const byKey = new Map<string, { short: string; long: string }>()
  const argument = (from: number) => argumentAt(text, from)
  for (const match of text.matchAll(
    /\\(newacronym|acrodef|newacro|acro|DeclareAcronym)(?![a-zA-Z@])/g
  )) {
    const key = argument(match.index + match[0].length)
    if (!key) continue
    const second = argument(key.end)
    if (!second) continue
    if (match[1] === 'DeclareAcronym') {
      const value = (name: string) =>
        plainText(
          new RegExp(`(?:^|[,\\s])${name}\\s*=\\s*(\\{[^{}]*\\}|[^,{}]+)`).exec(
            second.text
          )?.[1] ?? ''
        )
      byKey.set(key.text, {
        short: value('short') || key.text,
        long: value('long'),
      })
    } else if (match[1] === 'newacronym') {
      const third = argument(second.end)
      if (third) {
        byKey.set(key.text, {
          short: plainText(second.text),
          long: plainText(third.text),
        })
      }
    } else {
      // \acro{key}[short]{long}
      const short = /\[([^\]]*)\]/.exec(text.slice(key.end, second.start))?.[1]
      byKey.set(key.text, {
        short: plainText(short ?? key.text),
        long: plainText(second.text),
      })
    }
  }
  return byKey
}

const PACKAGE_USE =
  /\\(?:[gG]ls(?:pl)?|GLS|acr(?:short|long|full)(?:pl)?|[aA]c[slf]?p?|iac|Iac)\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g

type Use = {
  pos: number
  word: string
  isHeading: boolean
  inAbstract: boolean
  /** "some words (ABC)", also when the words do not fit its letters */
  inBrackets: boolean
}

export function findAbbreviations(
  document: WholeDocument,
  prose: string
): Abbreviation[] {
  const { plain, bodyStart, spotAt } = document
  const headings = readHeadings(document)
  const lists = ownLists(document, headings)
  const listed = new Map<string, string>()
  for (const { body, to } of lists) {
    for (const { short, long } of rowsOf(plain.slice(body, to))) {
      listed.set(plainText(short), long)
    }
  }
  const inRange = (ranges: { from: number; to: number }[], pos: number) =>
    ranges.some(({ from, to }) => pos >= from && pos < to)
  const titles = headings.map(({ pos, end }) => ({ from: pos, to: end }))
  const abstracts = abstractRanges(plain, headings)

  const names = new Set<string>()
  for (const match of prose.matchAll(
    /(?<=[\p{Ll},]\s+)\p{Lu}\p{Ll}{2,}(?![\p{L}])/gu
  )) {
    names.add(match[0].toUpperCase())
  }

  const uses = new Map<string, Use[]>()
  const explained = new Map<string, { pos: number; long: string }[]>()
  for (const match of prose.matchAll(WORD)) {
    const pos = match.index
    if (!/[A-Z].*[A-Z]/.test(match[0]) || inRange(lists, pos)) continue
    const before = prose.slice(Math.max(0, pos - 260), pos)
    const after = prose.slice(
      pos + match[0].length,
      pos + match[0].length + 260
    )
    const isPlural =
      /^[A-Z\d]+s$/.test(match[0]) ||
      (/[A-Z]s$/.test(match[0]) && !isFormulaOfChemistry(match[0]))
    const word = isPlural ? match[0].slice(0, -1) : match[0]
    if (!/[A-Z].*[A-Z]/.test(word)) continue

    let long: string | null = null
    if (word.replace(/[^A-Za-z]/g, '').length <= 12) {
      if (OPENS.test(before) && CLOSES.test(after)) {
        long = longFormBefore(before.replace(OPENS, ''), word)
      } else if (NAMED_BEFORE.test(before)) {
        long = longFormBefore(before.replace(NAMED_BEFORE, ''), word)
      }
      const follows = /^\s*\(([^()]{3,110})\)/.exec(after) ?? MEANS.exec(after)
      if (!long && follows) long = longFormIn(follows[1], word)
    }
    if (long) {
      explained.set(word, [...(explained.get(word) ?? []), { pos, long }])
    } else if (
      isRomanNumber(word) ||
      (!isKnown(word) &&
        (isFormulaOfChemistry(word) ||
          isUnit(word, before) ||
          isLoudWord(word, before, after, name => names.has(name))))
    ) {
      // it may still be one that is explained elsewhere
      if (!explained.has(word)) continue
    }
    const use = {
      pos,
      word: match[0],
      isHeading: inRange(titles, pos),
      inAbstract: inRange(abstracts, pos),
      inBrackets: /\(\s*$/.test(before) && /^\s*\)/.test(after),
    }
    const all = uses.get(word)
    if (all) all.push(use)
    else uses.set(word, [use])
  }

  const packages = readPackages(document.text)
  const byPackage = new Map<string, { long: string; places: number[] }>()
  for (const match of plain.matchAll(PACKAGE_USE)) {
    const known = packages.get(match[1].trim())
    if (!known || match.index < bodyStart) continue
    const entry = byPackage.get(known.short)
    if (entry) entry.places.push(match.index)
    else byPackage.set(known.short, { long: known.long, places: [match.index] })
  }

  const found: Abbreviation[] = []
  for (const [short, all] of uses) {
    const places = explained.get(short) ?? []
    if (!places.length && !isKnown(short) && !looksShort(short)) continue
    if (
      byPackage.has(short) ||
      [...packages.values()].some(p => p.short === short)
    ) {
      if (!byPackage.has(short)) {
        const { long } = [...packages.values()].find(p => p.short === short)!
        byPackage.set(short, { long, places: [] })
      }
      byPackage.get(short)!.places.push(...all.map(({ pos }) => pos))
      continue
    }
    const inText = places.filter(({ pos }) => !inRange(abstracts, pos))
    const isPlace = new Set(places.map(({ pos }) => pos))
    const real = all.filter(({ isHeading }) => !isHeading)
    const body = real.filter(({ inAbstract }) => !inAbstract)
    const problems: Problem[] = []
    if (places.length === 0) problems.push(isKnown(short) ? 'known' : 'missing')
    else {
      const first = inText[0]
      if (!first) {
        if (real.some(use => use.pos < places[0].pos)) problems.push('late')
        if (body.length > 0) problems.push('abstract')
      } else if (body.some(use => use.pos < first.pos)) problems.push('late')
      if (inText.length > 1 || places.length - inText.length > 1) {
        problems.push('twice')
      }
      if (all.every(({ pos }) => isPlace.has(pos))) problems.push('unused')
    }
    const firstUse = real[0] ?? all[0]
    found.push({
      short: short.replace(/\\&/g, '&'),
      long: places[0]?.long ?? listed.get(short.replace(/\\&/g, '&')) ?? '',
      problem: problems[0] ?? 'fine',
      also: problems.slice(1),
      count: all.length,
      first: spotAt(firstUse.pos),
      explained: places.map(({ pos, long }) => ({ ...spotAt(pos), long })),
      isListed: listed.has(short.replace(/\\&/g, '&')),
      canExplain:
        places.length === 0 &&
        real.length > 0 &&
        firstUse.word === short &&
        !firstUse.inBrackets,
    })
  }
  for (const [short, { long, places }] of byPackage) {
    found.push({
      short,
      long,
      problem: 'package',
      also: [],
      count: places.length,
      first: spotAt(Math.min(...places)),
      explained: [],
      isListed: listed.has(short),
      canExplain: false,
    })
  }
  return found.sort((a, b) => compareShort(a.short, b.short))
}

export const compareShort = (a: string, b: string) =>
  a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true }) ||
  a.localeCompare(b, 'en')

function abstractRanges(plain: string, headings: Heading[]) {
  const ranges: { from: number; to: number }[] = []
  const noEnd = new Set<string>()
  const begin = /\\begin\s*\{([aA]bstract\*?|synopsis)\}/g
  for (let match; (match = begin.exec(plain)); ) {
    const name = match[1]
    if (noEnd.has(name)) continue
    const endRe = new RegExp(
      `\\\\end\\s*\\{${name.replace(/\*/g, '\\*')}\\}`,
      'g'
    )
    endRe.lastIndex = begin.lastIndex
    const end = endRe.exec(plain)
    if (!end) {
      noEnd.add(name)
      continue
    }
    const to = end.index + end[0].length
    ranges.push({ from: match.index, to })
    begin.lastIndex = to
  }
  headings.forEach(({ title, end }, index) => {
    if (/^(?:abstract|synopsis|summary|सार|सारांश)$/i.test(title.trim())) {
      ranges.push({ from: end, to: headings[index + 1]?.pos ?? plain.length })
    }
  })
  return ranges
}
