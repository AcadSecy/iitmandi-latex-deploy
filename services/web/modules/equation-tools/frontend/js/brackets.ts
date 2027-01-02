import type { Edit } from '../../../table-fit/frontend/js/latex-tokens'
import type { Place } from './find-formulas'
import {
  argumentEnd,
  isScript,
  isTrivia,
  MathToken,
  readMath,
} from './math-tokens'

const TALL =
  /^(?:frac|dfrac|cfrac|binom|dbinom|sum|prod|coprod|i{0,3}int|oint|bigcup|bigcap|bigoplus|bigotimes|underbrace|overbrace)$/
const TALL_IN_LINE = /^(?:dfrac|cfrac|dbinom)$/
const TALL_BLOCK = /^(?:[pbvBV]?matrix\*?|array|cases|aligned|gathered)$/

// The bracket after these is a part of the command
const TAKES_SQUARE =
  /^(?:sqrt|smash|x[a-zA-Z]*(?:arrow|arrows|harpoons|mapsto|equal))$/
const TAKES_BRACKET =
  /^(?:abs|norm|order|quantity|eval|expval|comm|acomm|pqty|bqty)$/
const INFIX = /^(?:over|atop|above|choose|brace|brack)$/

const OPENS: Record<string, string> = { '(': ')', '[': ']', '\\{': '\\}' }
const CLOSES = new Set(Object.values(OPENS))

/**
 * Plain brackets around something tall, such as a fraction: \left and \right
 * make them as high as it is. Brackets in an index stay small.
 */
export function bracketEdits(latex: string, place: Place): Edit[] {
  const tokens = readMath(latex)
  const edits: Edit[] = []
  type Open = { at: number; token: MathToken; stays: boolean }
  const levels: Open[][] = [[]]
  const inScript = scripts(tokens)
  const before = (at: number) => {
    let index = at - 1
    while (index >= 0 && isTrivia(tokens[index])) index--
    return tokens[index]
  }
  tokens.forEach((token, at) => {
    const { type, name, text } = token
    const level = levels[levels.length - 1]
    if (
      type === 'open' ||
      type === 'begin' ||
      (type === 'command' && name === 'left')
    ) {
      levels.push([])
      return
    }
    if (
      type === 'close' ||
      type === 'end' ||
      (type === 'command' && name === 'right')
    ) {
      if (levels.length > 1) levels.pop()
      return
    }
    // \left and \right have to be in the same cell
    if (type === 'ampersand' || type === 'row') {
      level.length = 0
      return
    }
    const isBracket = type === 'char' || type === 'command'
    if (!isBracket) return
    if (inScript[at]) {
      // in x^(a+b) only the first bracket is in the exponent
      if (text in OPENS && !inScript[at + 1]) {
        level.push({ at, token, stays: true })
      }
      return
    }
    const previous = before(at)
    if (
      previous?.type === 'command' &&
      /^(?:left|right|middle|[bB]igg?[lrm]?)$/.test(previous.name)
    ) {
      return
    }
    if (text in OPENS) {
      const stays =
        previous?.type === 'command' &&
        (TAKES_BRACKET.test(previous.name) ||
          (text === '[' && TAKES_SQUARE.test(previous.name)))
      level.push({ at, token, stays })
    } else if (CLOSES.has(text)) {
      const open = level.pop()
      if (!open || open.stays) return
      if (OPENS[open.token.text] !== text) {
        level.length = 0
        return
      }
      const isTall = tokens
        .slice(open.at + 1, at)
        .some(
          (inner, index) =>
            !inScript[open.at + 1 + index] &&
            ((inner.type === 'command' &&
              (place === 'inline' ? TALL_IN_LINE : TALL).test(inner.name)) ||
              (inner.type === 'begin' && TALL_BLOCK.test(inner.name)))
        )
      if (!isTall) return
      if (tokens.slice(open.at, at).some(({ name }) => INFIX.test(name))) return
      edits.push(
        { from: open.token.from, to: open.token.from, insert: '\\left' },
        { from: token.from, to: token.from, insert: '\\right' }
      )
    }
  })
  return edits.sort((a, b) => a.from - b.from)
}

/** Which tokens stand in an exponent or an index */
function scripts(tokens: MathToken[]) {
  const result = new Array<boolean>(tokens.length).fill(false)
  for (let i = 0; i < tokens.length; i++) {
    if (!isScript(tokens[i])) continue
    const end = argumentEnd(tokens, i + 1)
    for (let at = i; at < end && at < tokens.length; at++) result[at] = true
    i = end - 1
  }
  return result
}
