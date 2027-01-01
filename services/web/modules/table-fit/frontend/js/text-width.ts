import {
  environmentAt,
  groupAt,
  optionAt,
  skipBlank,
  Token,
  tokens,
} from './latex-tokens'
import { toPoints } from './page-size'

// Widths of Computer Modern in thousandths of the size of the type
const WIDTHS: Record<number, string> = {
  278: "!',.:;[]`il|",
  306: 'fj',
  333: '-',
  361: 'I',
  389: '()t',
  392: 'r',
  394: 's',
  444: 'cez',
  472: '?',
  500: '"*/0123456789ago',
  514: 'J',
  528: 'kqvxy',
  556: 'Sbdhnpu',
  611: 'Z',
  625: 'L',
  653: 'F',
  681: 'EP',
  708: 'B',
  722: 'CTw',
  736: 'R',
  750: 'AHNUVXY',
  764: 'D',
  778: '+=<>@KOQ',
  785: 'G',
  833: '#m',
  917: 'M',
  1028: 'W',
}
const WIDTH_OF = new Map(
  Object.entries(WIDTHS).flatMap(([width, letters]) =>
    [...letters].map(letter => [letter, Number(width) / 1000] as const)
  )
)
const SPACE = 0.333
const BOLD = 1.15

const SYMBOLS: Record<string, number> = {
  ' ': 0.333,
  ',': 0.167,
  ':': 0.222,
  ';': 0.278,
  '!': -0.167,
  '/': 0,
  '-': 0,
  '%': 0.833,
  '&': 0.778,
  $: 0.5,
  '#': 0.833,
  _: 0.5,
  '{': 0.5,
  '}': 0.5,
}

// Commands that print nothing, with how many arguments they take
const SILENT: Record<string, number> = {
  label: 1,
  cellcolor: 1,
  rowcolor: 1,
  columncolor: 1,
  color: 1,
  vspace: 1,
  index: 1,
  setlength: 2,
  addtolength: 2,
  renewcommand: 2,
  rule: 2,
  centering: 0,
  raggedright: 0,
  raggedleft: 0,
  arraybackslash: 0,
  left: 0,
  right: 0,
  big: 0,
  Big: 0,
  limits: 0,
  nolimits: 0,
  displaystyle: 0,
  textstyle: 0,
  strut: 0,
  noindent: 0,
  protect: 0,
  relax: 0,
  hfill: 0,
  hline: 0,
  fontsize: 2,
  selectfont: 0,
  tiny: 0,
  scriptsize: 0,
  footnotesize: 0,
  small: 0,
  normalsize: 0,
  large: 0,
  itshape: 0,
  normalfont: 0,
  rmfamily: 0,
  ttfamily: 0,
  sffamily: 0,
  em: 0,
  it: 0,
  scshape: 0,
}

// Arguments before the one that is printed
const BEFORE_TEXT: Record<string, number> = {
  textcolor: 1,
  colorbox: 1,
  fcolorbox: 2,
  href: 1,
  multicolumn: 2,
  multirow: 2,
  raisebox: 1,
  hyperref: 0,
  foreignlanguage: 1,
}

const SIGNS: Record<string, number> = {
  quad: 1,
  qquad: 2,
  enspace: 0.5,
  thinspace: 0.167,
  ldots: 1,
  dots: 1,
  cdots: 1,
  textbackslash: 0.5,
  textasciitilde: 0.5,
  textasciicircum: 0.5,
  textbar: 0.278,
  textless: 0.778,
  textgreater: 0.778,
  textdegree: 0.4,
  degree: 0.4,
  textbullet: 0.5,
  checkmark: 0.833,
  cmark: 0.833,
  xmark: 0.7,
  LaTeX: 2.5,
  TeX: 1.8,
  sum: 1.1,
  int: 0.5,
  infty: 1,
  rightarrow: 1.5,
  to: 1.5,
  leftarrow: 1.5,
  Rightarrow: 1.5,
  times: 1.2,
  cdot: 0.7,
  pm: 1.2,
  mp: 1.2,
  div: 1.2,
  circ: 0.5,
  prime: 0.3,
  leq: 1.33,
  geq: 1.33,
  le: 1.33,
  ge: 1.33,
  neq: 1.33,
  ne: 1.33,
  approx: 1.33,
  sim: 1.33,
  equiv: 1.33,
  propto: 1.33,
  in: 1.2,
  tablefootnote: 0.4,
}

const functions = /^(?:sin|cos|tan|log|ln|exp|max|min|lim|arg|det|sup|inf)$/

export type Look = { bold?: boolean; math?: boolean }

function charWidth(char: string, math: boolean) {
  const known = WIDTH_OF.get(char)
  if (known !== undefined) {
    if (!math) return known
    if ('=<>'.includes(char)) return known + 0.556
    if (char === '+' || char === '-') return 0.778 + 0.444
    return /[a-zA-Z]/.test(char) ? known * 1.06 : known
  }
  // vowel signs and accents that go on the letter before them
  if (/\p{M}/u.test(char)) return /\p{Mc}/u.test(char) ? 0.3 : 0.05
  if (char === '–') return 0.5
  if (char === '—') return 1
  if (/[‘’“”°]/.test(char)) return 0.4
  const code = char.codePointAt(0)!
  if (code > 0x2e7f) return 1
  return 0.58
}

/**
 * The width of some LaTeX on one line, in parts of the size of the type. Lines
 * that \\ breaks count as the longest of them.
 */
export function textWidth(
  latex: string,
  look: Look = {},
  line = 34.5,
  depth = 0
): number {
  if (depth > 20) return 0
  let widest = 0
  let width = 0
  let bold = look.bold ?? false
  let math = look.math ?? false
  let space = 0
  let started = false
  let pos = 0
  const add = (amount: number) => {
    if (started && !math) width += space
    space = 0
    started = true
    width += amount
  }
  const inside = (from: number, to: number, changes: Look = {}) =>
    textWidth(
      latex.slice(from, to),
      { bold, math, ...changes },
      line,
      depth + 1
    )
  const units = (length: string) => {
    const points = toPoints(length, line * 10, 10)
    return points === null ? null : points / 10
  }

  const command = (token: Token) => {
    const { name } = token
    let at = latex[token.to] === '*' ? token.to + 1 : token.to
    const option = () => {
      const found = optionAt(latex, at)
      if (found) at = found.end
      return found && latex.slice(found.inside.from, found.inside.to)
    }
    const group = () => {
      const found = groupAt(latex, at)
      if (found) at = found.end
      return found?.inside ?? null
    }
    const text = (changes: Look = {}) => {
      const found = group()
      return found ? inside(found.from, found.to, changes) : 0
    }

    if (name in SIGNS) {
      add(SIGNS[name])
    } else if (name in SILENT) {
      if (SILENT[name] > 0) option()
      for (let i = 0; i < SILENT[name]; i++) group()
    } else if (name === 'bfseries' || name === 'bf' || name === 'boldmath') {
      bold = true
    } else if (/^(?:textbf|mathbf|bm|boldsymbol|thead)$/.test(name)) {
      option()
      add(text({ bold: true }))
    } else if (/^(?:text|mbox|mathrm|textrm|textnormal)$/.test(name)) {
      add(text({ math: false }))
    } else if (/^(?:footnote|footnotemark|tnote|textsuperscript)$/.test(name)) {
      option()
      const inner = text()
      add(name === 'tnote' || name === 'textsuperscript' ? inner * 0.7 : 0.4)
    } else if (/^(?:d?frac|tfrac|nicefrac)$/.test(name)) {
      const parts = [text(), text()]
      add(Math.max(...parts) * (name === 'dfrac' ? 1 : 0.75) + 0.24)
    } else if (/^cite/.test(name)) {
      option()
      option()
      const keys = group()
      const count = keys ? latex.slice(keys.from, keys.to).split(',').length : 1
      add(0.56 + count * 0.5 + (count - 1) * 0.6)
    } else if (/^(?:eq|page|auto|c|C)?ref$/.test(name)) {
      group()
      add(name === 'ref' || name === 'pageref' ? 0.9 : 4)
    } else if (name === 'includegraphics') {
      const options = option() ?? ''
      group()
      const length = /\bwidth\s*=\s*([^,]+)/.exec(options)?.[1]
      add(
        units(length ?? '') ??
          units(/\bheight\s*=\s*([^,]+)/.exec(options)?.[1] ?? '') ??
          8
      )
    } else if (name === 'hspace') {
      const length = group()
      add(units(length ? latex.slice(length.from, length.to) : '') ?? 0)
    } else if (name === 'parbox') {
      option()
      const length = group()
      group()
      add(units(length ? latex.slice(length.from, length.to) : '') ?? 8)
    } else if (name === 'rotatebox') {
      option()
      group()
      group()
      add(1)
    } else if (/^(?:SI|qty)$/.test(name)) {
      option()
      add(text() + 0.17 + text({ math: false }))
    } else if (name === 'begin') {
      const environment = environmentAt(latex, at)
      if (environment) {
        at = environment.end
        option()
        const length = /^minipage|array|matrix|tabular/.test(environment.name)
          ? group()
          : null
        if (environment.name === 'minipage' && length) {
          const end = latex.indexOf('\\end{minipage}', at)
          at = end === -1 ? latex.length : end
          add(units(latex.slice(length.from, length.to)) ?? 8)
        }
      }
    } else if (name === 'end') {
      at = environmentAt(latex, at)?.end ?? at
    } else if (functions.test(name)) {
      add(textWidth(name))
    } else {
      option()
      for (let i = 0; i < (BEFORE_TEXT[name] ?? 0); i++) {
        option()
        group()
      }
      const before = at
      let printed = 0
      // a command that is not known probably prints what is in its braces
      for (
        let argument = groupAt(latex, at);
        argument && skipBlank(latex, at) === at;
        argument = groupAt(latex, at)
      ) {
        at = argument.end
        printed += inside(argument.inside.from, argument.inside.to)
      }
      add(before === at && math ? 0.6 : printed)
    }
    return at
  }

  for (const token of tokens(latex)) {
    if (token.from < pos) continue
    pos = token.to
    switch (token.type) {
      case 'space':
        space = SPACE
        break
      case 'row':
        widest = Math.max(widest, width)
        width = 0
        space = 0
        started = false
        break
      case 'symbol':
        add(SYMBOLS[token.name] ?? 0)
        break
      case 'dollar':
        math = !math
        break
      case 'verb':
        add((token.to - token.from - token.name.length - 3) * 0.525)
        break
      case 'open': {
        const group = groupAt(latex, token.from)
        if (group) {
          const inner = inside(group.inside.from, group.inside.to)
          if (inner > 0) add(inner)
          pos = group.end
        }
        break
      }
      case 'command':
        pos = command(token)
        // the space after the name of a command only ends the name
        if (pos === token.to) pos += /^\s*/.exec(latex.slice(pos))![0].length
        break
      case 'text': {
        let amount = 0
        let script = false
        const text = latex.slice(token.from, token.to)
        for (const char of text.replace(/---/g, '—').replace(/--/g, '–')) {
          if (char === '~') amount += SPACE
          else if (math && (char === '^' || char === '_')) script = true
          else {
            amount +=
              charWidth(char, math) * (script ? 0.72 : 1) * (bold ? BOLD : 1)
            script = false
          }
        }
        add(amount)
        if (script) {
          // ^{...} or _{...}, or a command
          const group = groupAt(latex, pos)
          if (group && group.start === pos) {
            add(inside(group.inside.from, group.inside.to) * 0.72)
            pos = group.end
          }
        }
        break
      }
    }
  }
  return Math.max(widest, width)
}

/** The widest word, which a line can't break */
export function longestWord(latex: string, look: Look = {}) {
  const plain = latex
    .replace(/(^|[^\\])%[^\n]*/g, '$1')
    .replace(/\$[^$]*\$/g, math => 'x'.repeat(Math.ceil(textWidth(math) * 1.9)))
    .replace(/\\(?:url|href)\s*\{[^{}]*\}/g, ' ')
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, ' ')
  return Math.max(
    0,
    ...plain
      .split(/[\s{}]+|(?<=[a-zA-Z]-)(?=[a-zA-Z])|(?<=\/)/)
      // TeX hyphenates long words
      .map(word => {
        const width = textWidth(word.replace(/[\\&$]/g, ''), look)
        return /^[a-zA-Z]{9,}[.,;:)]*$/.test(word) ? width * 0.62 : width
      })
  )
}
