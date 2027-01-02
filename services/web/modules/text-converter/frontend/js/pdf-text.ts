import type { Block, Inline } from './model'

/** What was changed in text that came from a PDF, to be looked at */
export type PdfChanges = {
  /** Words that were broken at the end of a line */
  joined: string[]
  /** Page numbers and lines that stand on every page */
  pageLines: string[]
  /** Whether formulas are in it, which a PDF gives away without their form */
  hasMath: boolean
  /** Whether headings had numbers, which LaTeX counts by itself */
  hasNumbers: boolean
}

const LIGATURES: Record<string, string> = {
  ﬀ: 'ff',
  ﬁ: 'fi',
  ﬂ: 'fl',
  ﬃ: 'ffi',
  ﬄ: 'ffl',
  ﬅ: 'st',
  ﬆ: 'st',
}
const ACCENT_SIGNS: Record<string, string> = {
  '´': '\u0301',
  '`': '\u0300',
  '¨': '\u0308',
  ˆ: '\u0302',
  '˜': '\u0303',
  ˇ: '\u030c',
  '¸': '\u0327',
  '˚': '\u030a',
}

// Words that often keep their hyphen
const KEEPS_HYPHEN =
  /^(?:self|well|non|high|low|long|short|half|full|real|open|cross|large|small|multi|two|three|four|one|first|second|third|single|double|state|time|semi|ill|so|all|ever|user|data|cost|energy|water|heat|closed|hand|ready|world|left|right|ex|peer|mid|e|x|t|p|n)$/i
// Endings and beginnings that show that a word was cut
const GOES_ON =
  /^(?:tion|tions|sion|ment|ments|ing|ings|ed|er|ers|ly|ness|ity|able|ible|al|ally|ous|ive|ence|ance|ent|ant|ical|ically|ture|tive|cation|lation)\b/

const isShouted = (line: string) =>
  /[A-Z]/.test(line) && line === line.toUpperCase()

/** Puts letters and signs right, line by line */
function cleanLine(line: string) {
  let text = line
    .replace(/[ﬀ-ﬆ]/g, char => LIGATURES[char] ?? char)
    .replace(/[\u00a0\u2000-\u200a\u202f\u3000\t]/g, ' ')
    .replace(/[\u00ad\u200b-\u200d\ufeff\u0000-\u0008\u000e-\u001f]/g, '')
  // ¨ o and ´ e, as old fonts give them
  text = text.replace(
    /([´¨ˆ˜ˇ¸˚])\s?([a-zA-Zı])/g,
    (_, sign: string, letter: string) =>
      ((letter === 'ı' ? 'i' : letter) + ACCENT_SIGNS[sign]).normalize('NFC')
  )
  // I N T R O D U C T I O N
  text = text.replace(/(?<!\S)(?:[A-Z] ){3,}[A-Z](?!\S)/g, run =>
    run.replace(/ /g, '')
  )
  return text
    .replace(/ {2,}/g, ' ')
    .replace(/ ([,;:.!?)\]])(?=\s|$)/g, '$1')
    .replace(/([([]) (?=\S)/g, '$1')
    .trim()
}

const PAGE_NUMBER =
  /^(?:[-–—|[(]?\s*\d{1,4}\s*[-–—|\])]?|(?:page|p\.|seite)\s*\d{1,4}(?:\s*(?:of|\/|von)\s*\d{1,4})?|\d{1,4}\s*(?:of|\/)\s*\d{1,4}|[ivxl]{1,7})$/i

/** The lines that are page numbers, or stand again on page after page */
function findPageLines(lines: string[]) {
  const found = new Set<number>()
  const byShape = new Map<string, number[]>()
  lines.forEach((line, i) => {
    if (!line || line.length > 100) return
    const shape = line.replace(/\d+/g, '#').toLowerCase()
    if (!/[a-z]{3}/.test(shape)) return
    byShape.set(shape, [...(byShape.get(shape) ?? []), i])
  })
  const isNumber = (i: number) => PAGE_NUMBER.test(lines[i] ?? '')
  const numbers = lines.flatMap((line, i) => (line && isNumber(i) ? [i] : []))
  for (const places of byShape.values()) {
    if (places.length < 2) continue
    const text = lines[places[0]]
    // twice is enough when a page number stands beside it or in it
    const beside = places.filter(
      i => isNumber(i - 1) || isNumber(i + 1) || /^\d+\s|\s\d+$/.test(lines[i])
    ).length
    const far = places.every((place, n) => n === 0 || place - places[n - 1] > 5)
    if (!far || /[.;:,]$/.test(text)) continue
    if (places.length >= 3 || beside >= 2) places.forEach(i => found.add(i))
  }
  // numbers that count up, or that stand beside a repeated line
  const values = numbers.map(i => Number(/\d+/.exec(lines[i])?.[0] ?? NaN))
  numbers.forEach((i, n) => {
    const isNamed = /page|p\.|of|\//i.test(lines[i])
    const isNext =
      values[n] === values[n - 1] + 1 || values[n] + 1 === values[n + 1]
    const far =
      (numbers[n + 1] ?? Infinity) - i > 5 &&
      i - (numbers[n - 1] ?? -Infinity) > 5
    const isBeside = found.has(i - 1) || found.has(i + 1)
    const isEdge = i >= lines.length - 2 || i === 0
    if (
      isNamed ||
      isBeside ||
      (isNext && (far || (i >= lines.length - 3 && found.size > 0))) ||
      (isEdge &&
        numbers.length === 1 &&
        /^\W*\d+\W*$/.test(lines[i]) &&
        lines.length > 5)
    ) {
      found.add(i)
    }
  })
  return found
}

const BULLET = /^(?:[•▪◦‣●○■□–—*·➢➤✓✔]|-(?=\s)|\uf0b7|\uf0a7)\s*/
const NUMBERED = /^(?:\(?(\d{1,2})[.)]|\((?:[a-z]|[ivx]+)\)|[a-z]\))\s+/
const NUMBERED_HEADING =
  /^(\d{1,2}(?:\.\d{1,2}){0,3})\.?\s+([A-Z\u00c0-\u00de][^.!?]{1,80})$/
const NAMED_HEADING =
  /^(?:abstract|introduction|background|related work|methods?|methodology|materials and methods|experiments?|experimental setup|results?|results and discussion|discussion|conclusions?|acknowledge?ments?|references|bibliography|appendix(?: [A-Z])?|summary|future work|objectives?|theory|procedure|observations?|precautions)$/i

const text = (content: string): Inline[] => [{ type: 'text', text: content }]

/** Reads text copied from a PDF: whole paragraphs again, and whole words */
export function parsePdfText(
  source: string,
  keepPageLines = false
): { blocks: Block[]; changes: PdfChanges } {
  const changes: PdfChanges = {
    joined: [],
    pageLines: [],
    hasMath: false,
    hasNumbers: false,
  }
  const lines = source
    .replace(/\r\n?/g, '\n')
    .replace(/\f/g, '\n\n')
    .split('\n')
    .map(cleanLine)
  const pageLines = findPageLines(lines)
  changes.pageLines = [...pageLines].sort((a, b) => a - b).map(i => lines[i])
  // the gap that a page leaves is no new paragraph when the sentence goes on
  const kept: { line: string; gap: boolean; page: boolean }[] = []
  let gap = false
  let page = false
  lines.forEach((line, i) => {
    if (pageLines.has(i) && !keepPageLines) {
      page = true
    } else if (!line) {
      gap = true
    } else {
      kept.push({ line, gap, page })
      gap = page = false
    }
  })

  const all = source.toLowerCase()
  const wholeWords = new Set(
    all.match(/(?<![\p{L}-])\p{L}+(?![\p{L}-])/gu) ?? []
  )
  const hyphenWords = new Set(
    all.match(/(?<![\p{L}-])\p{L}+-\p{L}+(?![\p{L}])/gu) ?? []
  )
  const lengths = kept.map(({ line }) => line.length).sort((a, b) => a - b)
  const usual = lengths[Math.floor(lengths.length * 0.75)] ?? 80
  const signs = source.match(/[=≤≥≈∑∫∂√∞±αβγδθλμπσφω∈⎛⎝⎞⎠⎡⎣]/g)?.length ?? 0
  changes.hasMath = signs >= 3

  const blocks: Block[] = []
  let current: {
    kind: 'paragraph' | 'bullet' | 'number'
    text: string
    number: number
    last: string
  } | null = null
  const finish = () => {
    if (!current) return
    const { kind, text: content, number } = current
    current = null
    if (kind === 'paragraph') {
      blocks.push({ type: 'paragraph', children: text(content) })
      return
    }
    const item = {
      blocks: [{ type: 'paragraph' as const, children: text(content) }],
    }
    const last = blocks.at(-1)
    const isNumbered = kind === 'number'
    if (last?.type === 'list' && last.isNumbered === isNumbered)
      last.items.push(item)
    else blocks.push({ type: 'list', isNumbered, start: number, items: [item] })
  }
  const brokenWord = /[-\u2010\u2011]$(?<=(\p{L}+)[-\u2010\u2011])/uy
  const join = (before: string, line: string) => {
    brokenWord.lastIndex = before.length - 1
    const broken = brokenWord.exec(before)
    const next = /^(\p{Ll}[\p{L}]*)/u.exec(line)
    if (!broken || !next) {
      // a range or a compound in capitals: keep the hyphen, drop the gap
      return /[\p{L}\p{N}][-\u2010\u2011]$/u.test(before.slice(-3))
        ? before + line
        : `${before} ${line}`
    }
    const first = broken[1]
    const whole = first + next[1]
    const withHyphen = `${first}-${next[1]}`
    const isKnownWhole = wholeWords.has(whole.toLowerCase())
    const isKnownApart = hyphenWords.has(withHyphen.toLowerCase())
    const keeps =
      !isKnownWhole &&
      (isKnownApart || (KEEPS_HYPHEN.test(first) && !GOES_ON.test(next[1])))
    changes.joined.push(keeps ? withHyphen : whole)
    return keeps ? before + line : before.slice(0, -1) + line
  }

  for (let i = 0; i < kept.length; i++) {
    const { line, gap, page } = kept[i]
    const heading = NUMBERED_HEADING.exec(line)
    const previous = current?.last ?? ''
    const sentenceOpen = previous !== '' && !/[.!?:;।]["”’)\]]?$/.test(previous)
    const isShort = previous.length < usual * 0.8
    const isFree = !current || gap || !sentenceOpen || isShort
    const nextLine = kept[i + 1]?.line ?? ''

    if (
      heading &&
      isFree &&
      line.length < 90 &&
      !/^\d+\s+[A-Z][a-z]*\s+\d/.test(line) &&
      !/[,;]$/.test(line) &&
      nextLine
    ) {
      finish()
      changes.hasNumbers = true
      blocks.push({
        type: 'heading',
        level: heading[1].split('.').length,
        children: text(heading[2]),
      })
      continue
    }
    if (
      isFree &&
      (NAMED_HEADING.test(line) ||
        (isShouted(line) &&
          /[A-Z]{4}/.test(line) &&
          line.length < 60 &&
          !/[.,;:]$/.test(line) &&
          !isShouted(nextLine)))
    ) {
      finish()
      const title = isShouted(line)
        ? line[0] + line.slice(1).toLowerCase()
        : line
      blocks.push({ type: 'heading', level: 1, children: text(title) })
      continue
    }
    const bullet = BULLET.exec(line)
    if (
      bullet &&
      line.length > bullet[0].length &&
      (bullet[0].trim() !== '–' || isFree)
    ) {
      finish()
      const content = line.slice(bullet[0].length)
      current = { kind: 'bullet', text: content, number: 1, last: line }
      continue
    }
    const numbered = NUMBERED.exec(line)
    if (numbered && isFree) {
      finish()
      current = {
        kind: 'number',
        text: line.slice(numbered[0].length),
        number: Number(numbered[1] ?? 1),
        last: line,
      }
      continue
    }
    const goesOn = sentenceOpen && /^[\p{Ll}(0-9\u0900-\u097f]/u.test(line)
    // a short item, as in a list of single words, has ended
    const isItemOver =
      current !== null &&
      current.kind !== 'paragraph' &&
      previous.length < usual * 0.6 &&
      !/[-\u2010]$/.test(previous)
    const isNew =
      !current ||
      isItemOver ||
      (gap && !(page && sentenceOpen) && !(goesOn && !isShort)) ||
      (!sentenceOpen && isShort && !/^\p{Ll}/u.test(line))
    if (isNew || !current) {
      finish()
      current = { kind: 'paragraph', text: line, number: 1, last: line }
    } else {
      current.text = join(current.text, line)
      current.last = line
    }
  }
  finish()
  return { blocks, changes }
}
