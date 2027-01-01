// Finds every place where the document cites something, with its sentence
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import {
  groupEnd,
  skipSpace,
  type DocumentText,
} from '../../../submit-check/frontend/js/document-text'
import type {
  Place,
  Yield,
} from '../../../project-map/frontend/js/read-document'

export type Cite = {
  keys: string[]
  place: Place
  /** the sentence, in pieces; the odd ones are the citations themselves */
  sentence: string[]
}

export type Cited = {
  cites: Cite[]
  /** \nocite{...}: listed without being cited */
  listed: Set<string>
  /** \nocite{*} */
  listsAll: boolean
  bibitems: { key: string; text: string; place: Place }[]
  /** what \bibliography and \addbibresource name */
  bibNames: string[]
  usesBiblatex: boolean
  /** the style of the list, such as plain or apa */
  style: string
}

const NOT_CITES =
  /^(?:citestyle|citesetup|bibcite|citename|citenamefont|citefield|DeclareCite\w*|citeindex\w*|citereset|citation|defcitealias|newcites|citet?color|citebordercolor|setcite\w*|nociteprefix|citepunct|citedash|citeleft|citeright|citeform|citemid|citeauthoryearpar)$/
const COMMAND = /\\([a-zA-Z]+)\*?/g

const keysOf = (text: string) =>
  text
    .split(',')
    .map(key => key.trim())
    .filter(key => key && !/[\\#{}]/.test(key))

/** \newcommand{\mycite}[1]{see \cite{#1}}: commands of one's own that cite */
function ownCommands(text: string) {
  const own = new Map<string, number>()
  for (const match of text.matchAll(
    /\\(?:re|provide)?newcommand\*?\s*\{?\s*\\([a-zA-Z]+)\s*\}?\s*\[\d\](?:\[[^\]]*\])?\s*\{/g
  )) {
    const open = match.index + match[0].length - 1
    const body = text.slice(open, Math.max(open, groupEnd(text, open)))
    const cite = /\\[a-zA-Z]*cite[a-zA-Z]*\*?(?:\[[^\]]*\])*\{#(\d)\}/.exec(
      body
    )
    if (cite && body.length < 2000) own.set(match[1], Number(cite[1]))
  }
  return own
}

// After these a dot does not end the sentence
const SHORT =
  /(?:^|[\s(~])(?:[A-Z]|al|cf|ca|vs|etc|e\.g|i\.e|eg|ie|eqn?s?|figs?|tabs?|secs?|refs?|chaps?|nos?|vols?|pp?|dr|prof|mr|mrs|ms|st|approx|resp)\.$/i
const BREAK =
  /\n[ \t]*\n|\\(?:(?:sub)*(?:section|paragraph)|chapter|part|begin|end|item|caption|footnote|title)(?![a-zA-Z])\*?|\\\\/g
const MAX_SIDE = 600

/** The start and end of the sentence around the command from `from` to `to` */
export function sentenceAround(text: string, from: number, to: number) {
  const low = Math.max(0, from - MAX_SIDE)
  let start = low
  const before = text.slice(low, from)
  for (const match of before.matchAll(BREAK)) {
    const end = match.index + match[0].length
    const group = /^\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/.exec(before.slice(end))
    // \section{Title} is no part of the sentence, \footnote{...} is its start
    const isTitle = !/footnote|caption|item|\\\\/.test(match[0])
    start = low + end + (isTitle && group ? group[0].length : 0)
  }
  for (const match of text
    .slice(start, from)
    .matchAll(/[.!?।]['")\]}]*(?=\s)/g)) {
    const end = start + match.index + match[0].length
    if (SHORT.test(text.slice(Math.max(start, end - 12), end))) continue
    const next = text.slice(end, from).trimStart()
    // "et al. [4]" goes on; a new sentence starts with a capital or a command
    if (next && /^\p{Ll}/u.test(next)) continue
    // nothing between the dot and the citation: "was seen. \cite{x}"
    if (!/[\p{L}\p{N}]/u.test(next.replace(/\\[a-zA-Z]+/g, ''))) continue
    start = end
  }
  const limit = Math.min(text.length, to + MAX_SIDE)
  const after = text.slice(to, limit)
  let end = limit
  const stop = new RegExp(BREAK.source).exec(after)
  if (stop) end = to + stop.index
  for (const match of text
    .slice(to, end)
    .matchAll(/[.!?।]['")\]}]*(?=\s|$)/g)) {
    const at = to + match.index + match[0].length
    if (SHORT.test(text.slice(Math.max(to, at - 12), at))) continue
    end = at
    break
  }
  return { start, end }
}

export async function findCites(
  document: DocumentText,
  pause: Yield = () => {},
  signal?: AbortSignal
): Promise<Cited> {
  const { plain } = document
  const own = ownCommands(document.text)
  const result: Cited = {
    cites: [],
    listed: new Set(),
    listsAll: false,
    bibitems: [],
    bibNames: [],
    usesBiblatex:
      /\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\])?\s*\{[^{}]*\bbiblatex\b/.test(
        plain
      ),
    style:
      /\\bibliographystyle\s*\{([^{}]*)\}/.exec(plain)?.[1].trim() ??
      /\\usepackage\s*\[[^[\]]*\bstyle\s*=\s*([\w-]+)[^[\]]*\]\s*\{biblatex/.exec(
        plain
      )?.[1] ??
      '',
  }
  const found: { from: number; to: number; keys: string[] }[] = []
  const command = new RegExp(COMMAND)
  let steps = 0
  for (let match; (match = command.exec(plain)); ) {
    if (++steps % 500 === 0) {
      await pause()
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    }
    const name = match[1]
    const from = match.index
    let at = command.lastIndex
    if (name === 'bibliography' || name === 'addbibresource') {
      const names = /^\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/.exec(
        plain.slice(at, at + 2000)
      )
      if (names) {
        result.bibNames.push(
          ...names[1]
            .split(name === 'bibliography' ? ',' : '\n')
            .map(file => file.trim())
            .filter(Boolean)
        )
      }
      continue
    }
    if (name === 'bibitem') {
      const head = /^\s*(?:\[(?:[^[\]]|\[[^\]]*\])*\])?\s*\{([^{}]*)\}/.exec(
        plain.slice(at, at + 1000)
      )
      if (!head) continue
      const body = plain.slice(at + head[0].length, at + head[0].length + 2000)
      const stop = /\\bibitem(?![a-zA-Z])|\\end\s*\{/.exec(body)
      result.bibitems.push({
        key: head[1].trim(),
        text: plainText(
          body.slice(0, stop?.index).replace(/\\newblock/g, ' '),
          200
        ),
        place: document.placeAt(from),
      })
      continue
    }
    const argument = own.get(name)
    const isCite =
      argument !== undefined ||
      (/cite/i.test(name) &&
        !NOT_CITES.test(name) &&
        from >= document.bodyStart)
    if (!isCite) {
      if (name !== 'nocite') continue
    }
    const keys: string[] = []
    const many = /cites$/.test(name)
    let groups = 0
    for (;;) {
      let next = skipSpace(plain, at)
      // options, and the (..) of \cites
      while (
        plain[next] === '[' ||
        (many && plain[next] === '(') ||
        (name.startsWith('cite') && plain[next] === '<')
      ) {
        const open = plain[next]
        const end =
          open === '['
            ? groupEnd(plain, next, '[', ']')
            : plain.indexOf(open === '(' ? ')' : '>', next) + 1
        if (end <= 0) break
        next = skipSpace(plain, end)
      }
      if (plain[next] !== '{') break
      const end = groupEnd(plain, next)
      if (end < 0) break
      groups++
      if (argument === undefined || argument === groups) {
        keys.push(...keysOf(plain.slice(next + 1, end - 1)))
      }
      at = end
      if (argument !== undefined ? groups >= argument : !many) break
    }
    if (groups === 0) continue
    command.lastIndex = at
    if (name === 'nocite') {
      for (const key of keys) {
        if (key === '*') result.listsAll = true
        else result.listed.add(key)
      }
    } else if (keys.length > 0) found.push({ from, to: at, keys })
  }

  for (const [i, { from, to, keys }] of found.entries()) {
    if (i % 50 === 49) {
      await pause()
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    }
    const { start, end } = sentenceAround(plain, from, to)
    // the signs around a key are in no text, and plainText leaves them alone
    let marked = ''
    let done = start
    for (const other of found.slice(Math.max(0, i - 12), i + 13)) {
      if (other.from < done || other.to > end) continue
      marked += `${plain.slice(done, other.from)}\u0002${other.keys.join(', ')}\u0003`
      done = other.to
    }
    marked += plain.slice(done, end)
    result.cites.push({
      keys,
      place: document.placeAt(from),
      sentence: plainText(marked, 420).split(/[\u0002\u0003]/),
    })
  }
  return result
}
