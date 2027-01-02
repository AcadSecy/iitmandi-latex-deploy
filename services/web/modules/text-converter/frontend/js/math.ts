import {
  AMSMATH,
  AMSSYMB,
  BIG_OPERATORS,
  DISPLAYS,
  DROPPED,
  INNER,
  INSTEAD,
  MATRICES,
  OF_PACKAGES,
  PLAIN,
  SWITCHES,
  WITH_ARGUMENTS,
  WITH_TEXT,
} from './math-commands'
import { escapeText, TextContext } from './latex-text'
import {
  MATH_SIGNS,
  SUBSCRIPT_LETTERS,
  SUBSCRIPTS,
  SUPERSCRIPT_LETTERS,
  SUPERSCRIPTS,
} from './signs'

/** A formula that LaTeX would stop at */
class Unreadable extends Error {}

export type MathContext = TextContext & {
  /** Commands that the document defines */
  macros: Set<string>
}

/** A formula as it is printed: in the line, or on lines of its own */
export type CleanMath = { tex: string; isBlock: boolean }

const TOKEN = /\\(?:operatorname\*|[a-zA-Z]+|[^])|\\$|\s+|[^]/gu

const DELIMITERS = new Set(
  String.raw`( ) [ ] | / . < > \{ \} \| \langle \rangle \lfloor \rfloor \lceil \rceil \lvert \rvert \lVert \rVert \vert \Vert \lbrace
  \rbrace \lbrack \rbrack \uparrow \downarrow \updownarrow \Uparrow \Downarrow \Updownarrow \backslash \ulcorner \urcorner \llcorner \lrcorner
  \lgroup \rgroup \lmoustache \rmoustache`
    .trim()
    .split(/\s+/)
)
const BIG = /^\\(?:big|Big|bigg|Bigg)[lrm]?$/
/** What may follow ^ and _ without braces; \lim and \displaystyle may not */
const BARE =
  /^\\(?:alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Lambda|Sigma|Phi|Psi|Omega|infty|prime|circ|ast|star|dagger|pm|mp|perp|parallel|ell|hbar)$/
const SPACES = new Set(['\\,', '\\;', '\\:', '\\!', '\\ ', '\\>'])
const LITERALS = new Set([
  '\\{',
  '\\}',
  '\\|',
  '\\%',
  '\\&',
  '\\#',
  '\\_',
  '\\$',
])
const LENGTH = /^-?\d*\.?\d+\s*(?:pt|em|ex|cm|mm|in|mu|pc|bp|sp)$/

type List = {
  /** Whether & and \\ may stand here */
  cells: boolean
  /** Whether this is the formula itself and not a part of it */
  top?: boolean
  left?: boolean
}

class Reader {
  private tokens: string[]
  private at = 0
  /** Whether the formula itself has & or \\ */
  breaks = false
  tag = ''
  label = ''

  constructor(
    tex: string,
    private context: MathContext
  ) {
    this.tokens = tex.match(TOKEN) ?? []
  }

  private need(pkg: string | undefined) {
    if (pkg) this.context.packages.add(pkg)
  }

  private space() {
    while (/^\s/.test(this.tokens[this.at] ?? '')) this.at++
  }

  private peek() {
    this.space()
    return this.tokens[this.at]
  }

  /** The text between braces as it stands, or null when there are none */
  private raw(open = '{', close = '}'): string | null {
    if (this.peek() !== open) return null
    let depth = 0
    let text = ''
    for (this.at++; this.at < this.tokens.length; this.at++) {
      const token = this.tokens[this.at]
      if (token === close && depth === 0) {
        this.at++
        return text
      }
      if (token === '{') depth++
      else if (token === '}' && --depth < 0) break
      text += token
    }
    throw new Unreadable()
  }

  private name() {
    const name = this.raw()
    if (name === null || !/^[\w*@.: -]*$/.test(name)) throw new Unreadable()
    return name.trim()
  }

  whole() {
    const tex = this.list({ cells: false, top: true }, () => false)
    if (this.at < this.tokens.length) throw new Unreadable()
    return tex.trim()
  }

  private list(list: List, ends: (token: string) => boolean): string {
    let result = ''
    let isUp = false
    let isDown = false
    let hasOver = false
    // the token before, as far as it matters; a row starts behind \\
    let last = '\\\\'
    const put = (text: string, token = 'x') => {
      // \alpha x, not \alphax
      if (/\\[a-zA-Z]+$/.test(result) && /^[a-zA-Z]/.test(text)) result += ' '
      result += text
      last = token
      isUp = isDown = false
    }

    while (this.at < this.tokens.length) {
      const token = this.tokens[this.at]
      if (ends(token)) return result
      this.at++

      if (/^\s/.test(token)) {
        if (result && !/\s$/.test(result)) result += ' '
      } else if (token === '{') {
        const inner = this.group()
        put(`{${inner}}`)
      } else if (token === '}' || token === '$' || token === '\\') {
        throw new Unreadable()
      } else if (token === '^' || token === '_') {
        const up = token === '^'
        if (up ? isUp : isDown) {
          result += '{}'
          isUp = isDown = false
        }
        result = result.trimEnd() + token + this.argument(true)
        if (up) isUp = true
        else isDown = true
      } else if (token === "'") {
        if (isUp) {
          result += '{}'
          isUp = isDown = false
        }
        result += "'"
        while (this.tokens[this.at] === "'") {
          result += "'"
          this.at++
        }
        // x'^2 is fine, but x'_i^2 has two exponents for LaTeX
        const next = this.tokens[this.at] ?? ''
        isUp = next !== '^' && !(next && SUPERSCRIPTS.includes(next))
      } else if (token === '&') {
        if (list.top) this.breaks = true
        else if (!list.cells) throw new Unreadable()
        put('&')
      } else if (token === '#' || token === '%') {
        put(`\\${token}`)
      } else if (token === '~') {
        put('~')
      } else if (token === '"') {
        put("\\text{''}")
        this.need('amsmath')
      } else if (/^[!-~]$/.test(token)) {
        put(token, token)
      } else if (SUPERSCRIPTS.includes(token) || SUBSCRIPTS.includes(token)) {
        const up = SUPERSCRIPTS.includes(token)
        if (up ? isUp : isDown) {
          result += '{}'
          isUp = isDown = false
        }
        this.sign(token, text => {
          result = result.trimEnd() + text
        })
        if (up) isUp = true
        else isDown = true
      } else if (token[0] !== '\\') {
        this.sign(token, put)
      } else {
        const over = /^\\(?:over|atop|choose|above)$/.test(token)
        if (over) {
          if (hasOver || token === '\\above') throw new Unreadable()
          hasOver = true
        }
        if (over) put(token)
        else this.command(token, list, put, ends, last)
      }
    }
    return result
  }

  private group() {
    const inner = this.list({ cells: false }, token => token === '}')
    if (this.tokens[this.at] !== '}') throw new Unreadable()
    this.at++
    return inner.trim()
  }

  /** What a command or ^ works on, in braces where it needs them */
  private argument(isScript = false): string {
    const token = this.peek()
    if (
      token === undefined ||
      /^(?:[}&^_$']|\\\\|\\right|\\end|\\color|\\)$/.test(token)
    ) {
      throw new Unreadable()
    }
    this.at++
    if (token === '{') return `{${this.group()}}`
    if (/^[a-zA-Z0-9*+=-]$/.test(token)) return isScript ? token : `{${token}}`
    // one command with all that belongs to it
    let result = ''
    const put = (text: string) => {
      result += text
    }
    if (token[0] === '\\')
      this.command(token, { cells: false }, put, () => false, '')
    else if (/^[!-~]$/.test(token))
      put(token === '%' || token === '#' ? `\\${token}` : token)
    else this.sign(token, put)
    if (!result.trim()) throw new Unreadable()
    return isScript && BARE.test(result) ? result : `{${result}}`
  }

  /** A sign that is not on an English keyboard */
  private sign(token: string, put: (text: string, token?: string) => void) {
    const { context } = this
    const run = (signs: string, letters: string) => {
      let text = letters[signs.indexOf(token)]
      while (
        this.at < this.tokens.length &&
        signs.includes(this.tokens[this.at])
      ) {
        text += letters[signs.indexOf(this.tokens[this.at++])]
      }
      return text
    }
    if (SUPERSCRIPTS.includes(token)) {
      return put(`^{${run(SUPERSCRIPTS, SUPERSCRIPT_LETTERS)}}`, '^')
    }
    if (SUBSCRIPTS.includes(token)) {
      return put(`_{${run(SUBSCRIPTS, SUBSCRIPT_LETTERS)}}`, '_')
    }
    if (/[\u200b-\u200f\u2060-\u2064\ufeff\ufe0e\ufe0f]/.test(token)) return
    if (/[\u00a0\u2000-\u200a\u202f]/.test(token)) return put('\\,')
    const plain = /[\u{1d400}-\u{1d7ff}]/u.test(token)
      ? token.normalize('NFKC')
      : token
    const sign = MATH_SIGNS[plain]
    if (sign) {
      if (AMSSYMB.has(sign.slice(1)) || sign.includes('\\mathbb'))
        this.need('amssymb')
      if (sign === '\\iint' || sign === '\\iiint') this.need('amsmath')
      return put(sign, sign)
    }
    if (/^[!-~]$/.test(plain)) return put(plain)
    if (/[\u201c\u201d\u2018\u2019]/.test(token)) return put("'")
    if (!/[\p{L}\p{M}\p{N}]/u.test(token)) throw new Unreadable()
    // a word of another language
    let text = token
    while (
      this.at < this.tokens.length &&
      /^[^\u0000-\u007f]$/u.test(this.tokens[this.at]) &&
      /[\p{L}\p{M}\u200c\u200d]/u.test(this.tokens[this.at])
    ) {
      text += this.tokens[this.at++]
    }
    this.need('amsmath')
    put(`\\text{${escapeText(text, { ...context, before: 'a' })}}`)
  }

  private delimiter(): string {
    const token = this.peek()
    if (token === undefined) throw new Unreadable()
    this.at++
    if (DELIMITERS.has(token)) {
      if (/vert$/i.test(token) && /^\\[lr]/.test(token)) this.need('amsmath')
      if (/corner$/.test(token)) this.need('amssymb')
      return token
    }
    const sign = MATH_SIGNS[token]
    if (sign && DELIMITERS.has(sign)) return sign
    throw new Unreadable()
  }

  /** Text in a formula, which may hold formulas again */
  private text(raw: string): string {
    const parts = raw.split(/(?<!\\)\$/)
    if (parts.length % 2 === 0) throw new Unreadable()
    return parts
      .map((part, i) => {
        if (i % 2 === 1) {
          const inner = new Reader(part, this.context).whole()
          return `$${inner}$`
        }
        // what was written for LaTeX becomes the plain sign first
        const plain = part
          .replace(/\\(?:text|mathrm|textrm|mbox)\s*\{([^{}]*)\}/g, '$1')
          .replace(/\\([%&#_${}])/g, '$1')
          .replace(/\\[,;: !]/g, ' ')
          .replace(/\\(?:quad|qquad)(?![a-zA-Z])\s*/g, ' ')
        if (/\\/.test(plain)) {
          const math = new Reader(part, this.context).whole()
          return `$${math}$`
        }
        return escapeText(plain.replace(/[{}]/g, ''), {
          ...this.context,
          before: 'a',
        })
      })
      .join('')
  }

  private command(
    token: string,
    list: List,
    put: (text: string, token?: string) => void,
    ends: (token: string) => boolean,
    last: string
  ): void {
    const { context } = this
    const name = token.slice(1)
    if (token === '\\\\' || token === '\\cr') {
      if (list.top) this.breaks = true
      else if (!list.cells) throw new Unreadable()
      if (this.tokens[this.at] === '*') this.at++
      const length = this.peek() === '[' ? this.raw('[', ']') : null
      if (length !== null && !LENGTH.test(length.trim())) {
        // \\ [x] is a row that starts with a bracket
        return put(`\\\\ {[}${new Reader(length, context).whole()}]`)
      }
      return put(length === null ? '\\\\ ' : `\\\\[${length.trim()}] `, '\\\\')
    }
    if (context.macros.has(name)) return put(token)
    if (SPACES.has(token)) return put(token)
    if (/^\\\s$/.test(token)) return put('\\ ')
    if (LITERALS.has(token)) return put(token, token)
    if (token === '\\-' || token === '\\/') return

    if (name === 'left') {
      const open = this.delimiter()
      const inner = this.list(
        { cells: false, left: true },
        t => t === '\\right'
      )
      if (this.tokens[this.at] !== '\\right') throw new Unreadable()
      this.at++
      const close = this.delimiter()
      const gap = (text: string) =>
        /^\\[a-zA-Z]/.test(text) ? `${text} ` : text
      return put(`\\left${gap(open)}${inner.trim()} \\right${close}`)
    }
    if (name === 'middle') {
      if (!list.left) throw new Unreadable()
      return put(`\\middle${this.delimiter()} `)
    }
    if (BIG.test(token)) return put(`${token}${this.delimiter()}`)
    if (name === 'begin') return this.environment(put)
    if (name === 'not') {
      const next = this.argument(true)
      return put(next === '=' ? '\\neq' : `\\not${next}`)
    }
    if (name === 'hline' || name === 'cline') {
      // only between two rows
      if (!list.cells || last !== '\\\\') throw new Unreadable()
      return put(
        name === 'hline' ? '\\hline ' : `\\cline{${this.name()}} `,
        '\\\\'
      )
    }
    if (name === 'limits' || name === 'nolimits') {
      // only after a sum and the like
      if (BIG_OPERATORS.has(last.slice(1))) put(token, last)
      return
    }
    if (name === 'nonumber' || name === 'notag') return
    if (DROPPED.has(name)) return
    if (name === 'tag' || name === 'tag*') {
      const tag = this.raw()
      if (tag === null) throw new Unreadable()
      this.tag = escapeText(tag.replace(/[\\${}]/g, ''), {
        ...context,
        before: 'a',
      })
      return
    }
    if (name === 'label') {
      this.label = this.name()
      return
    }
    if (name === 'ref' || name === 'eqref') {
      if (name === 'eqref') this.need('amsmath')
      return put(`${token}{${this.name()}}`)
    }
    if (WITH_TEXT.has(name)) {
      const raw = this.raw() ?? this.tokens[this.at++]
      if (raw === undefined) throw new Unreadable()
      const text = this.text(raw)
      if (name === 'text') this.need('amsmath')
      return put(`${name === 'hbox' ? '\\mbox' : token}{${text}}`)
    }
    if (name === 'ce' || name === 'pu') {
      const raw = this.raw()
      if (
        raw === null ||
        /[$%#]|\^\^|\\/.test(
          raw.replace(
            /\\(?:(?:bond|cdot|times|pm|circ|mu|alpha|beta|gamma|Delta|text|mathrm)(?![a-zA-Z@])|[,;:! ])/g,
            ''
          )
        )
      ) {
        throw new Unreadable()
      }
      this.need('mhchem')
      return put(`${token}{${raw}}`)
    }
    if (name === 'color' || name === 'textcolor') {
      const color = this.name()
      if (
        !/^(?:red|blue|green|black|white|cyan|magenta|yellow|gray|brown|lime|olive|orange|pink|purple|teal|violet)$/.test(
          color
        )
      ) {
        // the colour is not known, but what it is for stays
        return name === 'color' ? undefined : put(this.argument())
      }
      this.need('xcolor')
      return put(
        name === 'color'
          ? `\\color{${color}}`
          : `\\textcolor{${color}}${this.argument()}`
      )
    }
    if (/^(?:hspace|mspace|hskip|kern|mkern|vspace)$/.test(name)) {
      const length = this.raw()
      if (length === null) throw new Unreadable()
      return name === 'vspace' || !LENGTH.test(length.trim())
        ? undefined
        : put(`\\${name === 'mspace' ? 'mspace' : 'hspace'}{${length.trim()}}`)
    }
    if (Object.hasOwn(SWITCHES, name)) {
      const rest = this.list(list, t => ends(t) || t === '&' || t === '\\\\')
      return put(
        `\\${SWITCHES[name]}{${rest.trim().replace(/^\{([^{}]*)\}$/, '$1')}}`
      )
    }
    if (name === 'abs' || name === 'norm') {
      const inner = this.argument().slice(1, -1)
      const bar = name === 'abs' ? '|' : '\\|'
      return put(`\\left${bar}${inner}\\right${bar}`)
    }
    if (name === 'dv' || name === 'pdv' || name === 'derivative') {
      const first = this.argument().slice(1, -1)
      const d = name === 'pdv' ? '\\partial ' : '\\mathrm{d}'
      const second = this.peek() === '{' ? this.argument().slice(1, -1) : null
      return put(
        second === null
          ? `\\frac{${d.trim()}}{${d}${first}}`
          : `\\frac{${d}${first}}{${d}${second}}`
      )
    }
    if (name === 'vb' || name === 'va' || name === 'vu') {
      const inner = this.argument()
      return put(
        name === 'va'
          ? `\\vec${inner}`
          : name === 'vu'
            ? `\\hat${inner}`
            : `\\mathbf${inner}`
      )
    }

    const known = Object.hasOwn(WITH_ARGUMENTS, name)
      ? WITH_ARGUMENTS[name]
      : undefined
    if (known) {
      const [count, pkg] = known
      this.need(pkg)
      let result = token
      if (
        /^(?:sqrt|xrightarrow|xleftarrow|cfrac|smash)$/.test(name) &&
        this.peek() === '['
      ) {
        const option = this.raw('[', ']') ?? ''
        const inner = new Reader(option, context).whole()
        result += `[${/[\][]/.test(inner) ? `{${inner}}` : inner}]`
      }
      if (name === 'substack') {
        this.space()
        if (this.tokens[this.at] !== '{') return put(result + this.argument())
        this.at++
        const rows = this.list({ cells: true }, t => t === '}')
        if (this.tokens[this.at] !== '}') throw new Unreadable()
        this.at++
        return put(`${result}{${rows.trim()}}`)
      }
      for (let i = 0; i < count; i++) result += this.argument()
      return put(result, token)
    }
    if (PLAIN.has(name)) return put(token, token)
    if (AMSMATH.has(name)) {
      this.need('amsmath')
      return put(token, token)
    }
    if (AMSSYMB.has(name)) {
      this.need('amssymb')
      return put(token)
    }
    if (Object.hasOwn(OF_PACKAGES, name)) {
      this.need(OF_PACKAGES[name])
      return put(token)
    }
    const instead = Object.hasOwn(INSTEAD, name) ? INSTEAD[name] : undefined
    if (instead !== undefined) {
      if (instead.includes('mathbb')) this.need('amssymb')
      if (instead.includes('operatorname')) this.need('amsmath')
      return put(instead)
    }
    // commands that change LaTeX itself, and accents of text
    if (
      !/^[a-zA-Z]+$/.test(name) ||
      /^(?:.*def|let|newcommand|renewcommand|providecommand|DeclareMathOperator|input|include|write.*|openout|catcode|csname|expandafter|usepackage|require|if.*|else|fi|loop|end|right|verb|item|footnote|cite|href|url|includegraphics|special|read|immediate|documentclass|section|special|char|number|the|advance)$/.test(
        name
      )
    ) {
      throw new Unreadable()
    }
    context.notes.add('command', token)
    this.need('amsmath')
    put(`\\operatorname{${name}}`)
  }

  private environment(put: (text: string) => void) {
    const name = this.name()
    const isMatrix = Object.hasOwn(MATRICES, name.replace('*', ''))
    if (!isMatrix && !Object.hasOwn(INNER, name)) throw new Unreadable()
    let columns = ''
    if (name === 'array' || name === 'subarray') {
      if (this.peek() === '[') this.raw('[', ']')
      columns = (this.raw() ?? 'c').replace(/@\{[^{}]*\}|[^lcr|]/g, '') || 'c'
    } else if (/alignat|alignedat/.test(name)) {
      this.name()
    } else if (
      this.peek() === '[' &&
      /^(?:aligned|gathered|[a-zA-Z]?matrix\*)$/.test(name)
    ) {
      const start = this.at
      const option = this.raw('[', ']') ?? ''
      // or the first row starts with a bracket
      if (!/^\s*[tbclr]?\s*$/.test(option)) this.at = start
    }
    const { breaks, tag, label } = this
    const body = this.list({ cells: true }, token => token === '\\end').trim()
    if (this.tokens[this.at++] !== '\\end' || this.name() !== name) {
      throw new Unreadable()
    }
    Object.assign(this, {
      breaks,
      tag: this.tag || tag,
      label: this.label || label,
    })
    // a [ right behind \begin{aligned} would be its option
    const text = body
      .replace(/(?:\\\\(?:\[[^\]]*\])?\s*)+$/, '')
      .trim()
      .replace(/^\[/, '{[}')
    if (!text) throw new Unreadable()
    const most = mostCells(text)
    const array = (spec: string) =>
      `\\begin{array}{${spec}} ${text} \\end{array}`
    if (name === 'array' || name === 'subarray') {
      const count = columns.replace(/\|/g, '').length
      return put(array(columns + 'c'.repeat(Math.max(0, most - count))))
    }
    if (isMatrix) {
      const plain = name.replace('*', '')
      const [open, close] = MATRICES[plain]
      // amsmath's matrices have ten columns
      if (most > 10 || /\\hline|\\cline/.test(text)) {
        return put(
          plain === 'matrix'
            ? array('c'.repeat(most))
            : `\\left${open}${array('c'.repeat(most))}\\right${close}`
        )
      }
      this.need('amsmath')
      return put(`\\begin{${plain}} ${text} \\end{${plain}}`)
    }
    const inner = INNER[name]
    if (!inner) return put(text)
    this.need('amsmath')
    if (inner === 'cases' && (most > 2 || name === 'rcases')) {
      const open = name === 'rcases' ? '\\left.' : '\\left\\{'
      const close = name === 'rcases' ? '\\right\\}' : '\\right.'
      return put(`${open}${array('l'.repeat(most))}${close}`)
    }
    const kind = inner === 'gathered' && most > 1 ? 'aligned' : inner
    put(`\\begin{${kind}} ${text} \\end{${kind}}`)
  }
}

/** The most cells in a row, not counting those of a matrix inside */
function mostCells(body: string) {
  let depth = 0
  let most = 1
  let count = 1
  for (const [token] of body.matchAll(/\\begin|\\end|\\\\|\\[^]|[&{}]/g)) {
    if (token === '\\begin' || token === '{') depth++
    else if (token === '\\end' || token === '}') depth--
    else if (depth > 0) continue
    else if (token === '&') most = Math.max(most, ++count)
    else if (token === '\\\\') count = 1
  }
  return most
}

/**
 * Reads a formula and writes it so that LaTeX can set it: signs as commands,
 * matching braces, & only where it may stand. Null when that is not possible.
 */
export function cleanMath(
  source: string,
  isBlock: boolean,
  context: MathContext
): CleanMath | null {
  const packages = new Set<string>()
  const own = { ...context, packages }
  try {
    const result = read(source.trim(), isBlock, own)
    if (!result) return null
    for (const name of packages) context.packages.add(name)
    return result
  } catch (error) {
    if (error instanceof Unreadable) return null
    throw error
  }
}

function read(
  source: string,
  isBlock: boolean,
  context: MathContext
): CleanMath | null {
  const whole = /^\\begin\s*\{([a-zA-Z]+\*?)\}([^]*)\\end\s*\{\1\}$/.exec(
    source
  )
  const isDisplay =
    whole &&
    DISPLAYS.has(whole[1]) &&
    !whole[2].includes(`\\begin{${whole[1]}}`)
  if (isDisplay && isBlock) {
    let name = whole[1]
    let body = whole[2]
    if (/^(?:alignat)/.test(name)) body = body.replace(/^\s*\{[^{}]*\}/, '')
    const isNumbered = !name.endsWith('*')
    const rows = splitRows(body)
      .map(row => {
        const reader = new Reader(row, context)
        const tex = reader.whole()
        return {
          tex,
          end:
            (reader.tag ? ` \\tag{${reader.tag}}` : '') +
            (reader.label ? ` \\label{${reader.label}}` : '') +
            (isNumbered && /\\(?:nonumber|notag)(?![a-zA-Z])/.test(row)
              ? ' \\notag'
              : ''),
        }
      })
      .filter(row => row.tex)
    if (rows.length === 0) return null
    const hasCells = rows.some(row => mostCells(row.tex) > 1)
    const star = isNumbered ? '' : '*'
    if (/^(?:eqnarray|alignat|flalign|split)/.test(name) || hasCells)
      name = `align${star}`
    else if (/^equation/.test(name) && rows.length > 1) name = `gather${star}`
    else if (/^multline/.test(name) && rows.length === 1)
      name = `equation${star}`
    if (name !== 'equation') context.packages.add('amsmath')
    // a = b & c of eqnarray has a second & that align does not want
    const fix = (tex: string) =>
      /^eqnarray/.test(whole[1]) ? tex.replace(/&\s*([^&]*?)\s*&/, '&$1') : tex
    return {
      isBlock: true,
      tex:
        `\\begin{${name}}\n` +
        rows
          .map(row => `  ${fix(row.tex).replace(/ {2,}/g, ' ')}${row.end}`)
          .join(' \\\\\n') +
        `\n\\end{${name}}`,
    }
  }
  const reader = new Reader(source, context)
  let tex = reader.whole()
  if (!tex) return null
  if (reader.breaks) {
    context.packages.add('amsmath')
    tex = tex.replace(/(?:\\\\(?:\[[^\]]*\])?\s*)+$/, '').trim()
    if (isBlock) {
      const env = mostCells(tex) > 1 ? 'align*' : 'gather*'
      const rows = splitRows(tex)
        .map(row => `  ${row.trim()}`)
        .filter(row => row.trim())
      const tag = reader.tag ? ` \\tag{${reader.tag}}` : ''
      if (rows.length === 0) return null
      return {
        isBlock,
        tex: `\\begin{${env}}\n${rows.join(' \\\\\n')}${tag}\n\\end{${env}}`,
      }
    }
    tex = `\\begin{aligned} ${tex.replace(/^\[/, '{[}')} \\end{aligned}`
  }
  if (!isBlock) return { isBlock, tex: `$${tex}$` }
  if (reader.tag) context.packages.add('amsmath')
  const end = reader.tag ? ` \\tag{${reader.tag}}` : ''
  return { isBlock, tex: `\\[\n  ${tex}${end}\n\\]` }
}

/** The rows of a formula; those of a matrix inside it stay together */
function splitRows(body: string) {
  const rows: string[] = []
  let depth = 0
  let from = 0
  for (const match of body.matchAll(
    /\\begin|\\end|\\\\(?:\s*\[[\d. ]+[a-z]{2}\])?|\\[^]|[{}]/g
  )) {
    const [token] = match
    if (token === '\\begin' || token === '{') depth++
    else if (token === '\\end' || token === '}') depth--
    else if (token.startsWith('\\\\') && depth === 0) {
      rows.push(body.slice(from, match.index))
      from = match.index + token.length
    }
  }
  rows.push(body.slice(from))
  return rows
}
