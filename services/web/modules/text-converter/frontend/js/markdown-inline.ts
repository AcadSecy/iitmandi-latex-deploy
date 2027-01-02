import type { Inline } from './model'

export type References = {
  links: Map<string, string>
  footnotes: Map<string, string>
  /** The names of both that the text uses */
  used: Set<string>
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  copy: '©',
  reg: '®',
  deg: '°',
  times: '×',
  divide: '÷',
  plusmn: '±',
  le: '≤',
  ge: '≥',
  ne: '≠',
  rarr: '→',
  larr: '←',
  micro: 'µ',
  middot: '·',
  bull: '•',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  sigma: 'σ',
  omega: 'ω',
  Delta: 'Δ',
  Omega: 'Ω',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201c',
  rdquo: '\u201d',
  sup2: '²',
  sup3: '³',
  frac12: '½',
  infin: '∞',
  sum: '∑',
}

export const decodeEntities = (text: string) =>
  text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,8}));/gi,
    (whole, dec, hex, name) => {
      if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole
      const code = dec ? Number(dec) : parseInt(hex, 16)
      return code > 8 && code < 0x110000 && !(code >= 0xd800 && code < 0xe000)
        ? String.fromCodePoint(code)
        : ''
    }
  )

/** Whether what stands between \( \), [ ] or $ $ reads as a formula */
export function looksLikeMath(tex: string) {
  if (/\\[a-zA-Z]|[\^_=]|[≤≥≈≠∑∫√∂]/.test(tex)) return true
  return !/[a-zA-Z]{3,}\s+[a-zA-Z]{2,}/.test(tex)
}

/** The end of a formula that opens with $, or -1. "$5 and $10" has none. */
function dollarEnd(text: string, from: number) {
  if (/\s/.test(text[from] ?? ' ')) {
    // "$ x $" is written by some programs
    if (
      !/^ [^$\n]*(?:\\|[\^_=])[^$\n]* \$(?!\d)/.test(
        text.slice(from, from + 400)
      )
    )
      return -1
  }
  let depth = 0
  for (let i = from; i < text.length; i++) {
    const char = text[i]
    if (char === '\\') {
      i++
    } else if (char === '{') {
      depth++
    } else if (char === '}') {
      depth--
    } else if (char === '\n' && text[i + 1] === '\n') {
      return -1
    } else if (char === '$' && depth <= 0) {
      const tex = text.slice(from, i)
      if (!tex.trim() || /\d/.test(text[i + 1] ?? '')) return -1
      if (/\s$/.test(tex) && !/^\s/.test(tex)) return -1
      // money: "$5 to the shop and $"
      if (
        /^\d[\d,.]*(?:\s+[a-zA-Z]{2,}|[kKmMbB]\b)/.test(tex) &&
        !/[\\^_=+]/.test(tex)
      )
        return -1
      return i
    }
  }
  return -1
}

const mathNode = (tex: string, isBlock: boolean, source: string): Inline => ({
  type: 'math',
  tex: decodeEntities(tex).trim(),
  isBlock,
  source,
})

type Delimiter = {
  node: { type: 'text'; text: string }
  char: string
  count: number
  original: number
  opens: boolean
  closes: boolean
}

const PUNCTUATION = /[\p{P}\p{S}]/u

const TAGS: Record<
  string,
  'strong' | 'em' | 'strike' | 'underline' | 'sup' | 'sub' | 'code'
> = {
  b: 'strong',
  strong: 'strong',
  i: 'em',
  em: 'em',
  mark: 'em',
  s: 'strike',
  del: 'strike',
  strike: 'strike',
  u: 'underline',
  ins: 'underline',
  sup: 'sup',
  sub: 'sub',
  code: 'code',
  kbd: 'code',
  tt: 'code',
  samp: 'code',
}
/** Tags that hold text and have no meaning for a document */
const PLAIN_TAGS =
  /^(?:span|div|p|a|font|small|big|center|details|summary|section|article|img|hr|abbr|cite|q|var|figure|figcaption|label|button|svg|path|table|tr|td|th|tbody|thead|ul|ol|li|h[1-6]|blockquote|pre|input|wbr)$/

const LINK_START = /\b(?:https?:\/\/|www\.)[^\s<>"'`]*[^\s<>"'`.,;:!?*_)\]}]/iy
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/y

/** The place of the bracket that closes the one at `at`, or -1 */
function closingBracket(text: string, at: number, open: string, close: string) {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '`') {
      const end = text.indexOf('`', i + 1)
      if (end !== -1) i = end
    } else if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i
  }
  return -1
}

/** The first unmatched ] when scanning from each offset */
function bracketEnds(text: string) {
  const ends = new Int32Array(text.length + 2).fill(-1)
  let backtick = -1
  for (let i = text.length - 1; i >= 0; i--) {
    const char = text[i]
    const next = ends[i + 1]
    if (char === '\\') ends[i] = ends[i + 2]
    else if (char === '`') {
      ends[i] = backtick === -1 ? next : ends[backtick + 1]
      backtick = i
    } else if (char === '[') ends[i] = next === -1 ? -1 : ends[next + 1]
    else ends[i] = char === ']' ? i : next
  }
  return ends
}

/** Reads the marks inside a paragraph, a heading or a cell */
export function parseInline(
  text: string,
  references: References,
  depth = 0
): Inline[] {
  const nodes: Inline[] = []
  const delimiters: Delimiter[] = []
  let plain = ''
  const flush = () => {
    if (plain) nodes.push({ type: 'text', text: plain })
    plain = ''
  }
  const push = (node: Inline) => {
    flush()
    nodes.push(node)
  }
  const inner = (part: string) =>
    depth > 12
      ? [{ type: 'text' as const, text: part }]
      : parseInline(part, references, depth + 1)

  let ends: Int32Array | undefined
  const closingAt = (at: number) => {
    if (text.length <= 500) return closingBracket(text, at, '[', ']')
    ends ??= bracketEnds(text)
    return ends[at + 1]
  }
  const nextClose = new Map<string, { from: number; pos: number }>()
  const nextTag = new Map<string, { from: number; pos: number; len: number }>()
  const noEnvEnd = new Set<string>()

  let i = 0
  const closed = (open: string, close: string, isBlock: boolean) => {
    if (!text.startsWith(open, i)) return false
    const start = i + open.length
    let entry = nextClose.get(close)
    if (
      !entry ||
      start < entry.from ||
      (entry.pos !== -1 && entry.pos < start)
    ) {
      entry = { from: start, pos: text.indexOf(close, start) }
      nextClose.set(close, entry)
    }
    const end = entry.pos
    if (end === -1) return false
    const tex = text.slice(start, end)
    if (!tex.trim() || !looksLikeMath(tex)) return false
    push(mathNode(tex, isBlock, text.slice(i, end + close.length)))
    i = end + close.length
    return true
  }

  while (i < text.length) {
    const char = text[i]

    if (char === '\\') {
      if (
        closed('\\\\(', '\\\\)', false) ||
        closed('\\\\[', '\\\\]', true) ||
        closed('\\(', '\\)', false) ||
        closed('\\[', '\\]', true)
      ) {
        continue
      }
      const openEnv =
        /^\\begin\{((?:equation|align|gather|multline|alignat|flalign|eqnarray|displaymath)\*?)\}/.exec(
          text.slice(i, i + 40)
        )
      if (openEnv && !noEnvEnd.has(openEnv[1])) {
        const closing = `\\end{${openEnv[1]}}`
        const end = text.indexOf(closing, i + openEnv[0].length)
        if (end !== -1) {
          const all = text.slice(i, end + closing.length)
          push(mathNode(all, true, all))
          i = end + closing.length
          continue
        }
        noEnvEnd.add(openEnv[1])
      }
      const next = text[i + 1]
      if (next === '\n') {
        push({ type: 'break' })
        i += 2
      } else if (next && /[!-/:-@[-`{-~]/.test(next)) {
        plain += next
        i += 2
      } else {
        plain += char
        i++
      }
      continue
    }

    if (char === '`') {
      const run = /^`+/.exec(text.slice(i))![0]
      let end = text.indexOf(run, i + run.length)
      while (
        end !== -1 &&
        (text[end + run.length] === '`' || text[end - 1] === '`')
      ) {
        end = text.indexOf(run, end + run.length + 1)
      }
      if (end !== -1) {
        let code = text.slice(i + run.length, end).replace(/\n/g, ' ')
        if (/^ .*[^ ].* $/.test(code)) code = code.slice(1, -1)
        push({ type: 'code', text: code })
        i = end + run.length
      } else {
        plain += run
        i += run.length
      }
      continue
    }

    if (char === '$') {
      if (text[i + 1] === '$') {
        const end = text.indexOf('$$', i + 2)
        if (end > i + 2 && text.slice(i + 2, end).trim()) {
          push(mathNode(text.slice(i + 2, end), true, text.slice(i, end + 2)))
          i = end + 2
          continue
        }
      } else {
        const end = dollarEnd(text, i + 1)
        if (end !== -1) {
          push(
            mathNode(
              text.slice(i + 1, end).replace(/^`([^]*)`$/, '$1'),
              false,
              text.slice(i, end + 1)
            )
          )
          i = end + 1
          continue
        }
      }
      plain += char
      i++
      continue
    }

    // formulas that lost their backslashes on the way: ( \alpha )
    if (char === '(') {
      const end = closingBracket(text.slice(0, i + 400), i, '(', ')')
      const tex = end === -1 ? '' : text.slice(i + 1, end)
      if (
        /\\[a-zA-Z]+/.test(tex) &&
        !/[$`\n]|\\[()[\]]|[a-zA-Z]{4,} [a-zA-Z]{3,}/.test(
          tex.replace(/\\[a-zA-Z]+/g, '')
        )
      ) {
        const isPadded = /^\s[^]*\s$/.test(tex)
        push(
          mathNode(isPadded ? tex : `(${tex})`, false, text.slice(i, end + 1))
        )
        i = end + 1
        continue
      }
    }

    if (char === '!' && text[i + 1] === '[') {
      const wiki = /^!\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/.exec(text.slice(i))
      if (wiki) {
        push({ type: 'image', alt: '', src: wiki[1].trim() })
        i += wiki[0].length
        continue
      }
      const end = closingAt(i + 1)
      const target = end === -1 ? null : linkTarget(text, end + 1, references)
      if (target) {
        push({ type: 'image', alt: text.slice(i + 2, end), src: target.href })
        i = target.end
        continue
      }
    }

    if (char === '[') {
      const note = /^\[\^([^\]\s]+)\](?!:)/.exec(text.slice(i))
      if (note) {
        const body = references.footnotes.get(note[1])
        references.used.add(`^${note[1]}`)
        push({
          type: 'footnote',
          children: body === undefined || depth > 3 ? [] : inner(body),
        })
        i += note[0].length
        continue
      }
      const wiki = /^\[\[([^\][|]+)(?:\|([^\][]*))?\]\]/.exec(text.slice(i))
      if (wiki) {
        plain += wiki[2] ?? wiki[1]
        i += wiki[0].length
        continue
      }
      const end = closingAt(i)
      if (end !== -1) {
        const label = text.slice(i + 1, end)
        const target = linkTarget(text, end + 1, references)
        const short = references.links.get(label.toLowerCase().trim())
        if (target || short !== undefined) {
          if (!target) references.used.add(label.toLowerCase().trim())
          push({
            type: 'link',
            href: target ? target.href : short!,
            children: inner(label),
          })
          i = target ? target.end : end + 1
          continue
        }
        // [ E = mc^2 ] in a line of text lost its backslashes too
        if (/^\s[^]*\s$/.test(label) && /\\[a-zA-Z]+/.test(label)) {
          push(mathNode(label, true, text.slice(i, end + 1)))
          i = end + 1
          continue
        }
      }
    }

    if (char === '<') {
      const rest = text.slice(i)
      const auto =
        /^<((?:https?:\/\/|mailto:)[^\s<>]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/i.exec(
          rest
        )
      if (auto) {
        const href = /^(?:https?:|mailto:)/i.test(auto[1])
          ? auto[1]
          : `mailto:${auto[1]}`
        push({
          type: 'link',
          href,
          children: [{ type: 'text', text: auto[1].replace(/^mailto:/i, '') }],
        })
        i += auto[0].length
        continue
      }
      const comment = /^<!--[^]*?-->/.exec(rest)
      if (comment) {
        i += comment[0].length
        continue
      }
      const tag = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s[^<>]*)?\/?>/.exec(rest)
      if (tag) {
        const name = tag[2].toLowerCase()
        if (name === 'br') {
          push({ type: 'break' })
          i += tag[0].length
          continue
        }
        const style = Object.hasOwn(TAGS, name) ? TAGS[name] : undefined
        if (style && !tag[1]) {
          const searchFrom = i + tag[0].length
          let entry = nextTag.get(name)
          if (
            !entry ||
            searchFrom < entry.from ||
            (entry.pos !== -1 && entry.pos < searchFrom)
          ) {
            const close = new RegExp(`</${name}\\s*>`, 'i').exec(
              text.slice(searchFrom)
            )
            entry = {
              from: searchFrom,
              pos: close ? searchFrom + close.index : -1,
              len: close ? close[0].length : 0,
            }
            nextTag.set(name, entry)
          }
          if (entry.pos !== -1) {
            const part = text.slice(searchFrom, entry.pos)
            push(
              style === 'code'
                ? { type: 'code', text: decodeEntities(part) }
                : { type: style, children: inner(part) }
            )
            i = entry.pos + entry.len
            continue
          }
        }
        if (style || PLAIN_TAGS.test(name)) {
          i += tag[0].length
          continue
        }
      }
    }

    if (
      (char === 'h' || char === 'w' || char === 'H' || char === 'W') &&
      !/\w/.test(text[i - 1] ?? '')
    ) {
      LINK_START.lastIndex = i
      const match = LINK_START.exec(text)
      if (match) {
        let url = match[0]
        // the brackets of a link belong to it when they match: /wiki/Mass_(physics)
        const after = text[i + url.length]
        if (after === ')' && url.split('(').length > url.split(')').length)
          url += ')'
        push({
          type: 'link',
          href: /^www/i.test(url) ? `https://${url}` : url,
          children: [{ type: 'text', text: url }],
        })
        i += url.length
        continue
      }
    }
    if (/[\w]/.test(char) && !/[\w.+-]/.test(text[i - 1] ?? '')) {
      MAIL.lastIndex = i
      const match = MAIL.exec(text)
      if (match) {
        push({
          type: 'link',
          href: `mailto:${match[0]}`,
          children: [{ type: 'text', text: match[0] }],
        })
        i += match[0].length
        continue
      }
    }

    if (
      char === '*' ||
      char === '_' ||
      ((char === '~' || char === '=') && text[i + 1] === char)
    ) {
      let end = i
      while (text[end] === char) end++
      const count = end - i
      const before = text[i - 1] ?? ' '
      const after = text[end] ?? ' '
      const isLeft =
        !/\s/.test(after) &&
        (!PUNCTUATION.test(after) ||
          /\s/.test(before) ||
          PUNCTUATION.test(before))
      const isRight =
        !/\s/.test(before) &&
        (!PUNCTUATION.test(before) ||
          /\s/.test(after) ||
          PUNCTUATION.test(after))
      if (
        char === '*' &&
        count === 1 &&
        /[\d)]/.test(before) &&
        /[\d(]/.test(after)
      ) {
        // 2*3*4 is a product
        plain += char
        i = end
        continue
      }
      // **Bold:**text and **(a)**b are not Markdown, but chats write them
      const lenient = char === '*' && count >= 2
      flush()
      const node = { type: 'text' as const, text: text.slice(i, end) }
      nodes.push(node)
      if (char === '*' || char === '_' || count === 2) {
        delimiters.push({
          node,
          char,
          count,
          original: count,
          opens:
            char === '_'
              ? isLeft && (!isRight || PUNCTUATION.test(before))
              : isLeft || (lenient && !/\s/.test(after)),
          closes:
            char === '_'
              ? isRight && (!isLeft || PUNCTUATION.test(after))
              : isRight || (lenient && !/\s/.test(before)),
        })
      }
      i = end
      continue
    }

    if (char === '&') {
      const entity =
        /^&(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,8});/i.exec(
          text.slice(i)
        )
      if (entity) {
        plain += decodeEntities(entity[0])
        i += entity[0].length
        continue
      }
    }

    if (char === '\n') {
      // two spaces at the end of a line break it
      if (/ {2,}$/.test(plain)) {
        plain = plain.replace(/ +$/, '')
        push({ type: 'break' })
      } else {
        plain += ' '
      }
      i++
      while (text[i] === ' ') i++
      continue
    }

    plain += char
    i++
  }
  flush()
  return emphasis(nodes, delimiters)
}

function linkTarget(text: string, at: number, { links, used }: References) {
  if (text[at] === '(') {
    const end = closingBracket(text, at, '(', ')')
    if (end === -1) return null
    const inside = text.slice(at + 1, end).trim()
    const match =
      /^(?:<([^<>]*)>|(\S*?))(?:\s+(?:"[^]*"|'[^]*'|\([^]*\)))?$/.exec(inside)
    if (!match) return null
    return { href: decodeEntities(match[1] ?? match[2]), end: end + 1 }
  }
  const named = /^\[([^\]]+)\]/.exec(text.slice(at))
  const name = named?.[1].toLowerCase().trim() ?? ''
  const href = links.get(name)
  if (href) used.add(name)
  return named && href ? { href, end: at + named[0].length } : null
}

/** Turns matching runs of * _ ~ = into bold, italic and the like */
function emphasis(nodes: Inline[], delimiters: Delimiter[]): Inline[] {
  for (let c = 0; c < delimiters.length; c++) {
    const closer = delimiters[c]
    while (closer.closes && closer.count > 0) {
      let o = c - 1
      for (; o >= 0; o--) {
        const opener = delimiters[o]
        if (opener.char !== closer.char || !opener.opens || opener.count === 0)
          continue
        const odd =
          (closer.opens || opener.closes) &&
          (opener.original + closer.original) % 3 === 0 &&
          !(opener.original % 3 === 0 && closer.original % 3 === 0)
        if (!odd) break
      }
      if (o < 0) break
      const opener = delimiters[o]
      const isDouble = opener.count >= 2 && closer.count >= 2
      const size = isDouble ? 2 : 1
      const from = nodes.indexOf(opener.node)
      const to = nodes.indexOf(closer.node)
      const children = nodes.slice(from + 1, to)
      const type =
        closer.char === '~'
          ? 'strike'
          : closer.char === '='
            ? 'em'
            : isDouble
              ? 'strong'
              : 'em'
      nodes.splice(from + 1, to - from - 1, { type, children })
      opener.count -= size
      closer.count -= size
      opener.node.text = opener.node.text.slice(size)
      closer.node.text = closer.node.text.slice(size)
      // marks in between have lost their partner
      for (let d = o + 1; d < c; d++) delimiters[d].count = 0
    }
  }
  return nodes.filter(node => node.type !== 'text' || node.text)
}
