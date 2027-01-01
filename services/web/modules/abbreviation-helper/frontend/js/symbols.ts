import { groupEnd } from '../../../submit-check/frontend/js/document-text'
import {
  collectMacros,
  expandMacro,
  type Macro,
} from '../../../revision-cards/frontend/js/macros'
import {
  readHeadings,
  type Spot,
  type WholeDocument,
} from '../../../todo-list/frontend/js/whole-document'
import { ownLists, rowsOf } from './abbreviations'
import type { Formula } from './prose'
import { isUnitText, plainUnit } from './units'

export type DocumentSymbol = {
  /** the LaTeX of the symbol, which also tells it from others */
  tex: string
  count: number
  first: Spot
  /** what the text says about it, or empty */
  meaning: string
  unit: string
  isListed: boolean
}

const ACCENTS =
  /^(?:vec|hat|bar|dot|ddot|dddot|tilde|acute|grave|breve|check|overline|underline|widehat|widetilde|overrightarrow|mathbf|boldsymbol|bm|mathcal|mathscr|mathfrak|mathsf|mathit|bold|pmb|symbf|symbfit|vb|va|vu|uvec|uu|underbar)$/
const GREEK =
  /^(?:var)?(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Gamma|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|ell|hbar)$/
/** Commands whose arguments are words, keys or lengths */
const SKIP =
  /^(?:label|tag|ref|eqref|cref|cite|intertext|shortintertext|text|textrm|textbf|textit|textnormal|textsf|texttt|mbox|hbox|hspace|vspace|color|textcolor|ce|SI|si|qty|unit|num|ang|mathbb|begin|end|mathop|DeclareMathOperator|phantom|hphantom|vphantom|underset|overset|stackrel|nonumber|notag|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|max|min|arg|det|dim|ker|gcd|Pr|deg|inf|sup)$/
const KEEPS_ARGUMENT =
  /^(?:nonumber|notag|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|max|min|arg|det|dim|ker|gcd|Pr|deg|inf|sup)$/
const BIG = /^(?:i{0,3}nt|oint|sum|prod|coprod|bigcup|bigcap|bigoplus)$/
const NO_SYMBOL =
  /^(?:d|e|i|j|T|const|diff|max|min|if|for|and|or|otherwise|where|arg|tr|rank|diag|sgn|sign|erf|Re|Im)$/
/** Powers that say nothing about what is raised */
const PLAIN_POWER =
  /^(?:[\d\s.,/+*'()-]*|T|\\top|\\mathsf\s*\{?T\}?|\\mathrm\s*\{[^{}]*\}|\\text\s*\{[^{}]*\}|\\intercal|\\star|\\ast|\\dagger|\\prime|\\circ|\\pm|\\mp|H|\([a-zA-Z\d]\)|\\infty|-\\infty|-\s*\\infty)$/

/** Takes out spaces and braces that change nothing: T_{a} is T_a */
const tidy = (tex: string) =>
  tex
    .replace(/\s+/g, ' ')
    .replace(/(\\[a-zA-Z]+) (?![a-zA-Z])/g, '$1')
    .replace(/([^\\a-zA-Z]) /g, '$1')
    .trim()

type Argument = { tex: string; end: number }

/** What a command or _ or ^ applies to: a group, a command or one letter */
function argumentAfter(tex: string, from: number): Argument | null {
  let at = from
  while (/\s/.test(tex[at] ?? '')) at++
  if (at >= tex.length) return null
  if (tex[at] === '{') {
    const end = groupEnd(tex, at)
    return end < 0 ? null : { tex: tex.slice(at + 1, end - 1).trim(), end }
  }
  if (tex[at] === '\\') {
    const command = /^\\(?:[a-zA-Z]+|.)/.exec(tex.slice(at, at + 40))
    if (!command) return null
    let end = at + command[0].length
    // \mathrm{max} without braces around it
    if (
      /^\\(?:math[a-z]+|text[a-z]*|operatorname|vec|hat|bar)$/.test(command[0])
    ) {
      const inner = argumentAfter(tex, end)
      if (inner) end = inner.end
    }
    return { tex: tex.slice(at, end), end }
  }
  return { tex: tex[at], end: at + 1 }
}

const isIndex = (tex: string, indices: ReadonlySet<string>) => {
  const letters = tex.match(/[a-zA-Z]/g)
  return (
    letters !== null &&
    /^[a-zA-Z\d\s,+-]+$/.test(tex) &&
    letters.every(letter => indices.has(letter))
  )
}

/** The letters that count the terms of a sum anywhere in these formulas */
export function runningIndices(formulas: string[]) {
  const indices = new Set(['i', 'j'])
  for (const tex of formulas) {
    for (const match of tex.matchAll(
      /\\(?:sum|prod|bigcup|bigcap)(?:\\(?:no)?limits)?\s*_\s*\{?\s*([a-zA-Z])\s*(?:=|\\in|[,}])/g
    )) {
      indices.add(match[1])
    }
  }
  return indices
}

/** The symbols of a formula in their order, each as often as it is there */
export function symbolsIn(
  tex: string,
  indices: ReadonlySet<string> = new Set(['i', 'j'])
): string[] {
  const found: string[] = []
  const own = new Set<string>()
  for (const match of tex.matchAll(
    /\\(?:sum|prod|bigcup|bigcap)(?:\\(?:no)?limits)?\s*_\s*\{?\s*([a-zA-Z])\s*(?:=|\\in|[,}])/g
  )) {
    own.add(match[1])
  }
  const hasDifferential =
    /\\int|\\iint|\\oint|\\d?frac\s*\{\s*d|\bd[a-zA-Z]?\s*\/\s*d/.test(tex)

  const scan = (tex: string) => {
    let at = 0
    /** Adds the base that ends at `end`, with its subscript */
    const add = (base: string, end: number) => {
      let symbol = base
      at = end
      for (;;) {
        const rest = /^\s*(['_^])/.exec(tex.slice(at, at + 20))
        if (!rest) break
        at += rest[0].length
        if (rest[1] === "'") continue
        const argument = argumentAfter(tex, at)
        if (!argument) break
        at = argument.end
        const inner = tidy(argument.tex)
        if (rest[1] === '^') {
          if (!PLAIN_POWER.test(inner)) scan(argument.tex)
        } else if (isIndex(inner, indices)) {
          symbol += '_i'
        } else if (inner) {
          symbol += /^(?:[^\\]|\\[a-zA-Z]+)$/.test(inner)
            ? `_${inner}`
            : `_{${inner}}`
        }
      }
      if (!own.has(symbol)) found.push(symbol)
    }

    while (at < tex.length) {
      const char = tex[at]
      if (char === '\\') {
        const name = /^\\([a-zA-Z]+)\*?/.exec(tex.slice(at, at + 40))?.[1]
        if (!name) {
          at += 2
          continue
        }
        const after = at + tex.slice(at).match(/^\\[a-zA-Z]+\*?/)![0].length
        if (name === 'Delta' || name === 'delta') {
          // \Delta T is one symbol
          const next = /^\s*(?=[a-zA-Z]|\\[a-zA-Z])/.exec(tex.slice(after))
          const inner = next && argumentAfter(tex, after)
          const isBase =
            inner &&
            (/^[a-zA-Z]$/.test(inner.tex) ||
              GREEK.test(inner.tex.replace(/^\\/, '')))
          if (name === 'Delta' && isBase) add(`\\Delta ${inner.tex}`, inner.end)
          else add(`\\${name}`, after)
        } else if (GREEK.test(name)) {
          add(`\\${name}`, after)
        } else if (ACCENTS.test(name)) {
          const argument = argumentAfter(tex, after)
          if (!argument) {
            at = after
          } else if (
            /^(?:[a-zA-Z]|\\[a-zA-Z]+|\\[a-zA-Z]+\s*\{\s*(?:[a-zA-Z]|\\[a-zA-Z]+)\s*\})$/.test(
              argument.tex
            )
          ) {
            if (/^\\?(?:cdot|nabla)$/.test(argument.tex)) at = argument.end
            else add(`\\${name}{${tidy(argument.tex)}}`, argument.end)
          } else {
            // \vec{F_1}, \overline{AB}
            scan(argument.tex)
            at = argument.end
          }
        } else if (name === 'mathrm' || name === 'operatorname') {
          const argument = argumentAfter(tex, after)
          const word = argument?.tex ?? ''
          const isNumber =
            /^(?:Re|Nu|Pr|Ma|Fr|We|Gr|Ra|Sc|Sh|St|Bi|Pe|Ca|Bo|Kn|Le)$/
          if (
            argument &&
            (isNumber.test(word) ||
              (/^[a-zA-Z]{1,6}$/.test(word) && !NO_SYMBOL.test(word))) &&
            name === 'mathrm'
          ) {
            add(`\\mathrm{${word}}`, argument.end)
          } else at = argument?.end ?? after
        } else if (BIG.test(name)) {
          at = after
          // what it runs over: the letter itself is no symbol, its end is one
          for (let parts = 0; parts < 3; parts++) {
            const sign = /^\s*(?:\\(?:no)?limits\s*)?([_^])/.exec(tex.slice(at))
            const argument = sign && argumentAfter(tex, at + sign[0].length)
            if (!argument) break
            scan(argument.tex.replace(/^\s*[a-zA-Z]\s*(?==|\\in)/, ''))
            at = argument.end
          }
        } else if (SKIP.test(name)) {
          at = after
          if (KEEPS_ARGUMENT.test(name)) {
            // \log_{10}, \max_x
            const sign = /^\s*[_^]/.exec(tex.slice(at))
            const argument = sign && argumentAfter(tex, at + sign[0].length)
            if (argument) at = argument.end
            continue
          }
          const groups = /^(?:SI|qty|textcolor)$/.test(name) ? 2 : 1
          for (let i = 0; i < groups; i++) {
            const argument = argumentAfter(tex, at)
            if (argument) at = argument.end
          }
          if (name === 'begin' && /^\s*\{[lcr|@{}!\s]*\}/.test(tex.slice(at))) {
            at = groupEnd(tex, tex.indexOf('{', at))
          }
        } else {
          at = after
          if (name === 'sqrt' && tex[at] === '[')
            at = groupEnd(tex, at, '[', ']')
        }
        if (at <= 0) return
      } else if (char === '_' || char === '^') {
        // on a bracket or a group
        const argument = argumentAfter(tex, at + 1)
        if (!argument) return
        if (char === '^' && !PLAIN_POWER.test(argument.tex)) scan(argument.tex)
        at = argument.end
      } else if (/[a-zA-Z]/.test(char)) {
        const run = /^[a-zA-Z]+/.exec(tex.slice(at))![0]
        const rest = tex.slice(at + 1)
        if (run.length >= 4) {
          // a word that somebody typed, such as Accuracy
          at += run.length
          const sub = /^\s*_/.exec(tex.slice(at))
          const argument = sub && argumentAfter(tex, at + sub[0].length)
          if (argument) at = argument.end
        } else if (
          char === 'd' &&
          hasDifferential &&
          /^(?:\s*\^\s*(?:\{?\s*[\dn]\s*\}?))?\s*(?:[a-zA-Z]|\\(?!frac|cdot|times|left)[a-zA-Z]|\}\s*\{\s*d|\})/.test(
            rest
          )
        ) {
          at += 1 + (/^\s*\^\s*(?:\{[^{}]*\}|.)/.exec(rest)?.[0].length ?? 0)
        } else if (char === 'e' && /^\s*\^/.test(rest)) {
          at++
        } else {
          add(char, at + 1)
        }
      } else at++
    }
  }
  scan(tex)
  return found
}

/** Commands of the project written out: \vv becomes \mathbf{v} */
export function writeOut(tex: string, macros: Map<string, Macro>) {
  let text = tex
  for (let round = 0; round < 4; round++) {
    let changed = false
    const pieces: string[] = []
    let done = 0
    const command = /\\([a-zA-Z]+)/g
    for (let match; (match = command.exec(text)); ) {
      const macro = macros.get(match[1])
      if (!macro) continue
      let at = match.index + match[0].length
      const args: string[] = []
      for (let i = 0; i < macro.args; i++) {
        const argument = argumentAfter(text, at)
        if (!argument) break
        args.push(argument.tex)
        at = argument.end
      }
      if (args.length < macro.args) continue
      const body = expandMacro(macro, args).trim()
      const next = /^[a-zA-Z]/.test(text.slice(at)) ? ' ' : ''
      pieces.push(text.slice(done, match.index), body + next)
      done = at
      command.lastIndex = at
      changed = true
    }
    if (!changed) break
    text = pieces.join('') + text.slice(done)
    if (text.length > 20000) return tex
  }
  return text
}

const macrosOf = (document: WholeDocument) => {
  const sources = [
    document.text,
    ...[...document.files]
      .filter(([path]) => /\.(?:sty|cls)$/i.test(path))
      .map(([, text]) => text),
  ]
  const macros = new Map<string, Macro>()
  for (const source of sources) {
    for (const macro of collectMacros(source)) {
      if (
        macro.type === 'command' &&
        macro.optional === null &&
        macro.body.length < 200 &&
        !GREEK.test(macro.name) &&
        !/#\d.*\\(?:begin|if)/.test(macro.body)
      ) {
        macros.set(macro.name, macro)
      }
    }
  }
  return macros
}

// ------------------------------------------------- what the sentences say

const SAYS =
  /^\s*(?:\([^()]*\)\s*)?,?\s*(?:which\s+)?(is|are|was|were|being|[:=]|denotes?|represents?|means|stands for|refers to|indicates|describes)\s+((?:the|a|an|its|our|this)\s+)?([^]*)/i
const NO_MEANING =
  /^(?:given|defined|shown|equal|not|then|thus|small|smaller|large|larger|also|known|used|zero|one|two|positive|negative|obtained|calculated|found|much|less|more|greater|at|in|same|only|always|constant\b(?! )|as|by|to|from|set|chosen|taken|called|very|too|now|here|plotted|measured|fixed|independent|proportional|result|following|case|sum of)\b/i
const GENERAL =
  /\b(?:value|values|parameter|parameters|variable|variables|term|terms|quantity|quantities|symbol|symbols|equation|equations|function|case|number|order|index|point|figure|table|section|interval|range|axis|and|or|is|are|for|with|at|to|when|that|by|in|of|from|if|then|let)$/i

function cutPhrase(text: string) {
  return text
    .split(
      /[,.;:()[\]]|\n\s*\n|\s(?:where|which|that|when|while|whereas|respectively|so)\s|\s(?:and|in)\s+(?:the\s+)?$/
    )[0]
    .replace(/\s+/g, ' ')
    .trim()
    .replace(
      /(?:\s+(?:and|or|with|at|of|in|for|the|a|an|to|by|from|is|are|between|on|per|where|as))+$/i,
      ''
    )
    .trim()
}

/** "the speed in m/s" -> speed, m/s */
function splitUnit(phrase: string, raw: string) {
  const inWords =
    /^(.*?)\s*,?\s*(?:(?:measured|given|expressed|taken)\s+)?in\s+([^\s]+(?:\s[^\s]{1,5}){0,2})$/i.exec(
      phrase
    )
  if (inWords && isUnitText(inWords[2])) {
    return { meaning: inWords[1], unit: inWords[2] }
  }
  const unit =
    /^[^.;]{0,90}?(?:[([]\s*(?:in\s+)?|\bin\s+)(\\(?:si|unit)\s*\{[^{}]*\}|[^()[\],;]{1,24}?)\s*(?:[)\],;.]|\s(?:and|where)\b|$)/.exec(
      raw
    )?.[1]
  if (unit) {
    if (unit.startsWith('\\')) return { meaning: phrase, unit }
    if (isUnitText(unit)) return { meaning: phrase, unit }
  }
  return { meaning: phrase, unit: '' }
}

type Said = { meaning: string; unit: string; isSure: boolean }

/** The meanings that the sentences around short formulas give */
export function readMeanings(
  plain: string,
  prose: string,
  formulas: Formula[],
  indices: ReadonlySet<string>,
  macros: Map<string, Macro>
) {
  const said = new Map<string, Said>()
  const inline = formulas.filter(({ isDisplayed }) => !isDisplayed)
  const leads = inline.map(({ tex }) => {
    const text = writeOut(tex, macros).trim()
    const [first] = symbolsIn(text, indices)
    if (!first) return null
    const head = text.split(/=|\\approx|\\sim|\\in\b|\\equiv|\\left\(|\(|:/)[0]
    const own = symbolsIn(head, indices)
    return own.length === 1 ? first : null
  })
  const endOf = (i: number) =>
    inline[i].pos +
    inline[i].tex.length +
    (plain[inline[i].pos - 1] === '$' ? 1 : 2)
  const startOf = (i: number) =>
    i < inline.length ? inline[i].pos - 1 : plain.length
  const put = (symbol: string, next: Said) => {
    const old = said.get(symbol)
    if (!old || (next.isSure && !old.isSure)) said.set(symbol, next)
    else if (!old.unit && next.unit && old.meaning === next.meaning) {
      said.set(symbol, { ...old, unit: next.unit })
    }
  }

  let following: { from: number; said: Said } | null = null
  for (let i = inline.length - 1; i >= 0; i--) {
    const symbol = leads[i]
    const to = Math.min(startOf(i + 1), endOf(i) + 220)
    const after = prose.slice(endOf(i), to)
    const raw = plain.slice(endOf(i), to)
    const before = prose.slice(Math.max(0, inline[i].pos - 90), inline[i].pos)
    // $x$ and $y$ are the coordinates
    const isJoined = /^\s*(?:,|and|or|, and|तथा|और)\s*$/.test(after)
    if (isJoined && following?.from === i + 1 && symbol) {
      put(symbol, following.said)
      following = { from: i, said: following.said }
      continue
    }
    if (!symbol) continue

    const match = SAYS.exec(after)
    if (match) {
      const [, verb, article, rest] = match
      const phrase = cutPhrase(rest)
      const isNaming =
        /^(?:den|rep|mean|stand|refer|indic|desc|being|=|:)/i.test(verb) ||
        /\b(?:where|with|here|wherein)\b[^.]*$/i.test(before) ||
        /^(?:[^.]{0,80}\b(?:and)\s*)$/.test(before)
      if (
        phrase &&
        (article || isNaming) &&
        !NO_MEANING.test(phrase) &&
        /\p{L}{2}/u.test(phrase) &&
        phrase.split(' ').length <= 12
      ) {
        // (in $\mathrm{m/s}$): the next formula is the unit
        const nextUnit =
          /(?:\(|\[|\bin)\s*$/.test(after) && inline[i + 1]
            ? plainUnit(inline[i + 1].tex)
            : null
        const { meaning, unit } = splitUnit(phrase, raw)
        const next = { meaning, unit: unit || nextUnit || '', isSure: true }
        put(symbol, next)
        following = { from: i, said: next }
        continue
      }
    }
    // जहाँ $v$ चाल है
    const hindi = /^\s*([\p{sc=Deva}\p{M} ]{2,60}?)\s+(?:है|हैं)/u.exec(after)
    if (hindi) {
      const next = { meaning: hindi[1].trim(), unit: '', isSure: true }
      put(symbol, next)
      following = { from: i, said: next }
      continue
    }
    // with $v$ the speed
    const plainThe = /^\s+the\s+([^]*)/.exec(after)
    if (plainThe && /\b(?:with|and)\s*$/.test(before)) {
      const phrase = cutPhrase(plainThe[1])
      if (/\p{L}{3}/u.test(phrase) && phrase.split(' ').length <= 8) {
        put(symbol, { ...splitUnit(phrase, raw), isSure: true })
        continue
      }
    }
    // the wall thickness $t$
    const named =
      /\b(?:the|a|an|its|some|constant)\s+((?:[\p{L}-]+\s+){0,2}[\p{L}-]{3,})\s*$/iu.exec(
        before
      )
    if (
      named &&
      !GENERAL.test(named[1]) &&
      !/\b(?:is|are|of|and|that|with)\b/i.test(named[1].split(' ')[0])
    ) {
      const meaning = named[1].replace(/\s+/g, ' ').trim()
      put(symbol, { ...splitUnit(meaning, raw), meaning, isSure: false })
    }
  }
  return said
}

/** Every symbol of the displayed equations, with what the text says of it */
export function findSymbols(
  document: WholeDocument,
  prose: string,
  formulas: Formula[]
): DocumentSymbol[] {
  const { plain, spotAt } = document
  const macros = macrosOf(document)
  const headings = readHeadings(document)
  const lists = ownLists(document, headings)
  const isInList = (pos: number) =>
    lists.some(({ from, to }) => pos >= from && pos < to)
  const written = formulas
    .filter(({ pos, isDisplayed }) => isDisplayed && !isInList(pos))
    .map(({ tex, pos }) => ({ tex: writeOut(tex, macros), pos }))
  const indices = runningIndices(written.map(({ tex }) => tex))

  const found = new Map<string, DocumentSymbol>()
  for (const { tex, pos } of written) {
    for (const symbol of symbolsIn(tex, indices)) {
      const known = found.get(symbol)
      if (known) known.count++
      else {
        const start =
          pos + (/^\s*/.exec(plain.slice(pos, pos + 200))?.[0].length ?? 0)
        found.set(symbol, {
          tex: symbol,
          count: 1,
          first: spotAt(start),
          meaning: '',
          unit: '',
          isListed: false,
        })
      }
    }
  }
  const said = readMeanings(
    plain,
    prose,
    formulas.filter(({ pos }) => !isInList(pos)),
    indices,
    macros
  )
  for (const symbol of found.values()) {
    const own = said.get(symbol.tex)
    if (own) Object.assign(symbol, { meaning: own.meaning, unit: own.unit })
  }
  // The list that the document has already knows best
  for (const { body, to } of lists) {
    for (const { short, long, unit } of rowsOf(plain.slice(body, to))) {
      const math = /\$([^$]+)\$|\\\((.+?)\\\)/.exec(short)
      const tex = math && writeOut(math[1] ?? math[2], macros)
      const symbol = tex && found.get(symbolsIn(tex, indices)[0])
      if (!symbol) continue
      symbol.isListed = true
      symbol.meaning = long
      symbol.unit = plainUnit(unit) ?? unit ?? symbol.unit
    }
  }
  return [...found.values()].sort(compareSymbols)
}

const GREEK_ORDER =
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(
    ' '
  )

/** Latin letters first, then Greek ones, each in the order of its alphabet */
function sortKey(tex: string): [number, string] {
  const greek = Array.from(
    tex.split('_')[0].matchAll(/\\(?:var)?([a-zA-Z]+)/g),
    match => GREEK_ORDER.indexOf(match[1].toLowerCase())
  ).find(index => index >= 0)
  const rest = tex.split('_').slice(1).join('_')
  if (greek !== undefined && !/^\\Delta /.test(tex)) {
    return [1, `${String(greek).padStart(2, '0')}${rest}`]
  }
  const base = tex
    .split('_')[0]
    .replace(/\\[a-zA-Z]+\s*/g, '')
    .replace(/[{}]/g, '')
  return [0, `${base.toLowerCase()}_${rest}`]
}

export function compareSymbols(a: { tex: string }, b: { tex: string }) {
  const [groupA, keyA] = sortKey(a.tex)
  const [groupB, keyB] = sortKey(b.tex)
  return (
    groupA - groupB ||
    keyA.localeCompare(keyB, 'en', { numeric: true }) ||
    a.tex.localeCompare(b.tex, 'en')
  )
}
