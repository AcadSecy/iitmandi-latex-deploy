/** Checks and completes what the player types before MathJax gets it */

export const MAX_LENGTH = 600

// The MathJax copy is shared with the previews of the editor. Definitions and
// packages that change other commands would stay there after the game.
const NOT_HERE = new Set([
  'abs',
  'acomm',
  'class',
  'comm',
  'cssId',
  'curl',
  'data',
  'DeclareMathOperator',
  'DeclarePairedDelimiter',
  'DeclarePairedDelimiters',
  'DeclarePairedDelimitersX',
  'DeclarePairedDelimitersXPP',
  'def',
  'definecolor',
  'dv',
  'dyad',
  'expval',
  'fdv',
  'gdef',
  'global',
  'grad',
  'href',
  'label',
  'laplacian',
  'let',
  'matrixel',
  'mel',
  'mmlToken',
  'newcolumntype',
  'newcommand',
  'newenvironment',
  'newtagform',
  'norm',
  'pdv',
  'providecommand',
  'qty',
  'renewcommand',
  'renewenvironment',
  'renewtagform',
  'require',
  'setOptions',
  'style',
  'tag',
  'unicode',
  'url',
  'usetagform',
])

/** The first command that the game does not take, or null */
export function refusedCommand(tex: string): string | null {
  for (const [, name] of tex.matchAll(/\\([A-Za-z]+|[\s\S])/g)) {
    if (NOT_HERE.has(name)) return `\\${name}`
  }
  return null
}

/** Takes away \[ \], \( \) or dollar signs around the whole formula */
export function withoutDelimiters(tex: string) {
  const trimmed = tex.trim()
  for (const [start, end] of [
    ['$$', '$$'],
    ['$', '$'],
    ['\\[', '\\]'],
    ['\\(', '\\)'],
  ]) {
    if (
      trimmed.length >= start.length + end.length &&
      trimmed.startsWith(start) &&
      trimmed.endsWith(end)
    ) {
      return trimmed.slice(start.length, trimmed.length - end.length).trim()
    }
  }
  return trimmed
}

/**
 * Ways to finish a formula in the middle of typing, the likeliest first, so
 * that the preview can already show \frac{a}{b before the last brace.
 */
export function waysToFinish(tex: string): string[] {
  let start = tex.replace(/(^|[^\\])%.*$/gm, '$1').trimEnd()
  // a lone backslash, or an environment without its whole name
  if (/(^|[^\\])(\\\\)*\\$/.test(start)) start = start.slice(0, -1)
  start = start.replace(/\\(begin|end)\s*(\{[^{}]*)?$/, '').trimEnd()
  if (!start) return []

  const open: string[] = []
  for (const [token, , environment] of start.matchAll(
    /\\(begin|end)\s*\{([^{}]*)\}|\\[A-Za-z]+|\\[\s\S]|[{}]/g
  )) {
    if (token === '{') open.push('}')
    else if (token === '\\left') open.push('\\right.')
    else if (token === '}' || token === '\\right') open.pop()
    else if (environment !== undefined) {
      if (token.startsWith('\\begin')) open.push(`\\end{${environment}}`)
      else open.pop()
    }
  }
  open.reverse()

  const ways = [start + open.join('')]
  // what the last command, or one of the open ones, may still wait for
  for (let i = 0; i <= Math.min(open.length, 4); i++) {
    const [before, after] = [open.slice(0, i), open.slice(i)]
    ways.push(`${start}${before.join('')}{}${after.join('')}`)
  }
  ways.push(`${start}{}{}${open.join('')}`, `${start}.${open.join('')}`)
  if (/\\left$/.test(start)) ways.unshift(`${start}.${open.join('')}`)
  return ways
}

/** Puts the text of a helper key at the cursor */
export function insertKey(
  value: string,
  from: number,
  to: number,
  key: string
): { value: string; cursor: number } {
  const selected = value.slice(from, to)
  let text = key
  let cursor = from + key.length
  if (key === '\\frac') {
    text = `\\frac{${selected}}{}`
    cursor = from + (selected ? text.length - 1 : '\\frac{'.length)
  } else if (key === '\\sqrt') {
    text = `\\sqrt{${selected}}`
    cursor = from + (selected ? text.length : '\\sqrt{'.length)
  }
  const next = value.slice(0, from) + text + value.slice(to)
  return next.length > MAX_LENGTH
    ? { value, cursor: to }
    : { value: next, cursor }
}
