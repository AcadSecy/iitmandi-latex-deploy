// Between what a person types in a field and LaTeX. Words are escaped, and
// formulas, commands and whole environments stay as they are typed. A blank
// to fill in is typed as [[answer]].
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'

export type TextProblem =
  /** a $ or \( without its partner */
  | 'dollar'
  | 'braces'
  /** \begin without its \end */
  | 'environment'
  /** a command that the paper itself is made of */
  | 'structure'
  /** [[ without ]] */
  | 'blank'
  /** verbatim text where LaTeX cannot have it */
  | 'verbatim'

export type Converted = { tex: string; problem: TextProblem | null }

const HINDI = /[\u0900-\u097f]/
// signs and digits between Hindi words stay with them
const HINDI_RUN =
  /[\u0900-\u097f](?:[\u0900-\u097f\u200c\u200d\s0-9,;:.\-()]*[\u0900-\u097f])?/g
const STRUCTURE =
  /\\(?:question|titledquestion|bonusquestion|part|subpart|choice|CorrectChoice|correctchoice|option|rightoption|mixedquestion|papersection|printanswers|documentclass|usepackage)(?![a-zA-Z@])|\\(?:begin|end)\s*\{(?:document|questions|parts|subparts|choices|oneparchoices|checkboxes|oneparcheckboxes|mixedoptions|mixedquestions|solution\w*|frame)\}/
const VERBATIM =
  /\\begin\s*\{(?:verbatim\*?|Verbatim|lstlisting|minted|alltt)\}|\\(?:verb|lstinline|mintinline)(?![a-zA-Z])/

export const hasHindi = (text: string) => HINDI.test(text)
export const hasVerbatim = (text: string) => VERBATIM.test(text)

/** The end, after the closing sign, of the group that opens at `at`, or -1 */
function closing(text: string, at: number) {
  const open = text[at]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  for (let i = at; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i + 1
    else if (open === '[' && text[i] === '{') {
      const end = closing(text, i)
      if (end === -1) return -1
      i = end - 1
    }
  }
  return -1
}

/** The end of the arguments that stand right after a command */
function argumentsEnd(text: string, at: number) {
  if (text[at] === '*') at++
  while (text[at] === '{' || (text[at] === '[' && text[at + 1] !== '[')) {
    const end = closing(text, at)
    if (end === -1) return text[at] === '{' ? -1 : at
    at = end
  }
  return at
}

function isBalanced(math: string) {
  let depth = 0
  for (const token of math.match(/\\[^]|[^]/g) ?? []) {
    if (token === '{') depth++
    if (token === '}' && --depth < 0) return false
  }
  return depth === 0 && !/(?:^|[^\\])(?:\\\\)*\\$/.test(math)
}

/** A % or # in a formula is meant as the sign */
const mathCode = (math: string) =>
  math.replace(/\\[^]|[%#]/g, token =>
    token.length > 1 ? token : `\\${token}`
  )

type Token =
  | { type: 'text'; text: string }
  | { type: 'raw'; text: string }
  /** an environment on lines of its own */
  | { type: 'block'; text: string }
  | { type: 'blank'; text: string }

const PAIRS: Record<string, string> = { '\\(': '\\)', '\\[': '\\]' }

/** Takes typed text apart */
function tokensOf(
  typed: string,
  hasBlanks: boolean
): {
  tokens: Token[]
  problem: TextProblem | null
} {
  const tokens: Token[] = []
  let problem: TextProblem | null = null
  let text = ''
  const flush = () => {
    if (text) tokens.push({ type: 'text', text })
    text = ''
  }
  const raw = (code: string) => {
    flush()
    tokens.push({ type: 'raw', text: code })
  }
  let i = 0
  while (i < typed.length) {
    const char = typed[i]
    const two = typed.slice(i, i + 2)
    if (two in PAIRS) {
      const end = typed.indexOf(PAIRS[two], i + 2)
      const math = typed.slice(i + 2, end)
      if (end === -1 || !isBalanced(math)) {
        problem ??= end === -1 ? 'dollar' : 'braces'
        text += char
        i++
        continue
      }
      raw(two + mathCode(math) + PAIRS[two])
      i = end + 2
    } else if (char === '$') {
      const mark = two === '$$' ? '$$' : '$'
      let end = i + mark.length
      while (end < typed.length && typed[end] !== '$') {
        end += typed[end] === '\\' ? 2 : 1
      }
      const math = typed.slice(i + mark.length, end)
      if (!typed.startsWith(mark, end) || math.trim() === '') {
        problem ??= 'dollar'
        text += char
        i++
        continue
      }
      if (!isBalanced(math)) problem ??= 'braces'
      raw(mark + mathCode(math) + mark)
      i = end + mark.length
    } else if (char === '\\') {
      const name = /^\\[a-zA-Z@]+/.exec(typed.slice(i, i + 60))?.[0]
      if (!name) {
        if (i + 1 >= typed.length) {
          text += char
          i++
        } else {
          raw(/\s/.test(two[1]) ? '\\ ' : two)
          i += 2
        }
        continue
      }
      const environment =
        name === '\\begin' &&
        /^\\begin\s*\{([^{}\n]+)\}/.exec(typed.slice(i, i + 80))
      if (environment) {
        const close = `\\end{${environment[1]}}`
        let end = typed.indexOf(close, i)
        // one of the same name may stand in it
        for (let at = i + 1; end !== -1; ) {
          const inner = typed.indexOf(environment[0], at)
          if (inner === -1 || inner > end) break
          at = inner + 1
          end = typed.indexOf(close, end + 1)
        }
        if (end === -1) {
          problem ??= 'environment'
          text += char
          i++
          continue
        }
        flush()
        tokens.push({ type: 'block', text: typed.slice(i, end + close.length) })
        i = end + close.length
        continue
      }
      const verb = /^\\verb\*?([^a-zA-Z\s*])/.exec(typed.slice(i, i + 8))
      const verbEnd = verb
        ? typed.indexOf(verb[1], i + verb[0].length) + 1
        : argumentsEnd(typed, i + name.length)
      if (verbEnd <= 0) {
        problem ??= 'braces'
        raw(name)
        i += name.length
        continue
      }
      // the space after a command belongs to it
      raw(typed.slice(i, verbEnd))
      i = verbEnd
    } else if (two === '[[' && hasBlanks) {
      let end = typed.indexOf(']]', i + 2)
      // [[a[1]]]
      while (end !== -1 && typed[end + 2] === ']') end++
      if (end === -1) {
        problem ??= 'blank'
        text += two
        i += 2
        continue
      }
      flush()
      tokens.push({ type: 'blank', text: typed.slice(i + 2, end) })
      i = end + 2
    } else if (char === '{' && /^\{\\[a-zA-Z]/.test(typed.slice(i, i + 3))) {
      // {\bf words}
      const end = closing(typed, i)
      if (end === -1) {
        problem ??= 'braces'
        text += char
        i++
        continue
      }
      raw(typed.slice(i, end))
      i = end
    } else {
      text += char
      i++
    }
  }
  flush()
  return { tokens, problem }
}

/** Words as LaTeX, with Hindi in the command that gives it its font */
function wordsCode(typed: string) {
  // most fonts of LaTeX do not have the sign of the rupee
  const words = typed.replace(/₹\s*/g, 'Rs.\u00a0')
  let code = ''
  let done = 0
  for (const { 0: run, index } of words.matchAll(HINDI_RUN)) {
    code += `${escapeLatex(words.slice(done, index))}\\texthindi{${escapeLatex(run)}}`
    done = index + run.length
  }
  return code + escapeLatex(words.slice(done))
}

/** About how long the line has to be for a written answer, in cm */
export function blankLength(answer: string) {
  const letters = answer.replace(/\\[a-zA-Z]+|[${}\\]/g, '').trim().length
  return Math.min(14, Math.ceil(letters * 0.5 + 1) / 2 + 0.5)
}

/** exam.cls makes a line of one inch when nothing else is asked for */
const USUAL_LENGTH = 2.5

function blankCode(answer: string): Converted {
  if (answer.trim() === '') return { tex: '\\fillin', problem: null }
  const { tex, problem } = typedToLatex(answer)
  const cm = blankLength(answer)
  return {
    tex:
      `\\fillin[${/[[\]]/.test(tex) ? `{${tex}}` : tex}]` +
      (cm > USUAL_LENGTH ? `[${cm}cm]` : ''),
    problem,
  }
}

/** LaTeX of typed text. Paragraphs are apart by an empty line. */
export function typedToLatex(typed: string, hasBlanks = true): Converted {
  if (STRUCTURE.test(typed)) {
    return { tex: escapeLatex(typed), problem: 'structure' }
  }
  const found = tokensOf(typed.replace(/\r\n?/g, '\n').trim(), hasBlanks)
  let { problem } = found
  const pieces = found.tokens.map((token, index) => {
    if (token.type === 'block') return token.text
    if (token.type === 'blank') {
      const blank = blankCode(token.text)
      problem ??= blank.problem
      return blank.tex
    }
    if (token.type === 'raw') return token.text.replace(/\s*\n\s*/g, ' ')
    const before = found.tokens[index - 1]
    return token.text
      .split(/\n[^\S\n]*\n\s*/)
      .map((paragraph, at) =>
        paragraph
          .replace(/[^\S\u00a0]+/g, ' ')
          .split(/(")/)
          .map((part, i, parts) => {
            if (part !== '"') return wordsCode(part)
            const last = parts.slice(0, i).join('').at(-1)
            const isOpen = last
              ? /[\s(\u201c]/.test(last)
              : at > 0 || !before || before.type === 'block'
            return isOpen ? '``' : "''"
          })
          .join('')
          .replaceAll('\u00a0', '~')
      )
      .join('\n\n')
  })
  let tex = ''
  let isAfterBlock = false
  found.tokens.forEach(({ type }, index) => {
    const piece = pieces[index]
    if (type === 'block') {
      tex = tex.replace(/[^\S\n]+$/, '')
      tex += (tex && !tex.endsWith('\n') ? '\n' : '') + piece
      isAfterBlock = true
      return
    }
    // some environments for code drop what stands on the line of their end
    const text = isAfterBlock ? piece.replace(/^[^\S\n]+/, '') : piece
    if (isAfterBlock && !text) return
    tex += (isAfterBlock && !text.startsWith('\n') ? '\n' : '') + text
    isAfterBlock = false
  })
  return { tex: tex.trim(), problem }
}

/** Text that must stay on one line, such as a heading */
export function typedLine(typed: string, hasBlanks = true): Converted {
  const { tex, problem } = typedToLatex(
    typed.replace(/[^\S\u00a0]+/g, ' '),
    hasBlanks
  )
  return { tex: tex.replace(/\s*\n\s*/g, ' '), problem }
}

const WIDTH = 92

/** Lines of a comfortable length; environments keep the lines they have */
export function latexLines(tex: string, indent = ''): string[] {
  const lines: string[] = []
  let inside = ''
  for (const line of tex.split('\n')) {
    const opening = !inside && /^\\begin\s*\{([^{}]+)\}/.exec(line)
    if (opening) inside = opening[1]
    if (inside) {
      lines.push(hasVerbatim(`\\begin{${inside}}`) ? line : indent + line)
      if (line.includes(`\\end{${inside}}`)) inside = ''
      continue
    }
    if (line.trim() === '') {
      lines.push('')
      continue
    }
    let current = ''
    for (const word of line.split(/(?<!\\) +/)) {
      if (current && indent.length + current.length + word.length >= WIDTH) {
        lines.push(indent + current)
        current = word
      } else {
        current += (current ? ' ' : '') + word
      }
    }
    lines.push(indent + current)
  }
  return lines
}

const PLAIN: Record<string, string> = {
  '\\%': '%',
  '\\#': '#',
  '\\&': '&',
  '\\_': '_',
  '\\{': '{',
  '\\}': '}',
}
const NAMED: Record<string, string> = {
  '\\textasciitilde': '~',
  '\\textasciicircum': '^',
  '\\textless': '<',
  '\\textgreater': '>',
  '\\textbar': '|',
}

/** An environment without the indentation that its last line has */
function withoutIndent(block: string) {
  const indent = /\n([^\S\n]*)\\end\b[^\n]*$/.exec(block)?.[1]
  return indent ? block.replaceAll(`\n${indent}`, '\n') : block
}

/** What to show in a field for a piece of LaTeX, the other way round */
export function latexToTyped(tex: string): string {
  let typed = ''
  let i = 0
  const text = tex.replace(/\r\n?/g, '\n')
  while (i < text.length) {
    const char = text[i]
    const two = text.slice(i, i + 2)
    if (char === '%') {
      const line = text.indexOf('\n', i)
      if (line === -1) break
      i = line + 1
      while (text[i] === ' ' || text[i] === '\t') i++
    } else if (two in PAIRS || char === '$') {
      const mark = two in PAIRS ? two : two === '$$' ? two : '$'
      const close = PAIRS[mark] ?? mark
      let end = i + mark.length
      while (end < text.length && !text.startsWith(close, end)) {
        end += text[end] === '\\' ? 2 : 1
      }
      typed += text.slice(i, end + close.length).replace(/\s+/g, ' ')
      i = end + close.length
    } else if (two in PLAIN) {
      // {\bf words} would be read as a group
      typed += /^\\\{\\[a-zA-Z]/.test(text.slice(i, i + 4)) ? '{ ' : PLAIN[two]
      i += 2
    } else if (char === '\\') {
      const name = /^\\(?:[a-zA-Z@]+|[^])/.exec(text.slice(i, i + 60))![0]
      const after = i + name.length
      const verb = /^\\verb\*?([^a-zA-Z\s*])/.exec(text.slice(i, i + 8))
      const verbEnd = verb ? text.indexOf(verb[1], i + verb[0].length) : -1
      if (verbEnd !== -1) {
        typed += text.slice(i, verbEnd + 1)
        i = verbEnd + 1
      } else if (name in NAMED) {
        typed += NAMED[name]
        i = text.startsWith('{}', after) ? after + 2 : after
      } else if (name === '\\texthindi' && text[after] === '{') {
        const end = closing(text, after)
        typed += latexToTyped(
          text.slice(after + 1, end === -1 ? text.length : end - 1)
        )
        i = end === -1 ? text.length : end
      } else if (name === '\\fillin') {
        let answer = ''
        let at = after
        for (let n = 0; n < 2 && text[at] === '['; n++) {
          const end = closing(text, at)
          if (end === -1) break
          if (n === 0) answer = text.slice(at + 1, end - 1)
          at = end
        }
        if (/^\{[^]*\}$/.test(answer) && closing(answer, 0) === answer.length) {
          answer = answer.slice(1, -1)
        }
        if (text.startsWith('{}', at)) at += 2
        typed += `[[${latexToTyped(answer)}]]`
        i = at
      } else if (name === '\\begin') {
        const named = /^\\begin\s*\{([^{}\n]+)\}/.exec(text.slice(i, i + 80))
        const close = named ? `\\end{${named[1]}}` : ''
        let found = named ? text.indexOf(close, i) : -1
        if (named && !hasVerbatim(named[0])) {
          for (let at = i + named[0].length; found !== -1; ) {
            const inner = text.indexOf(named[0], at)
            if (inner === -1 || inner > found) break
            at = inner + named[0].length
            found = text.indexOf(close, found + 1)
          }
        }
        const end = found === -1 ? after : found + close.length
        const block = text.slice(i, end)
        typed = typed.replace(/[^\S\n]+$/, '')
        typed +=
          (typed && !typed.endsWith('\n') ? '\n' : '') +
          (hasVerbatim(block) ? block : withoutIndent(block)) +
          '\n'
        i = end
        while (/[^\S\n]/.test(text[i] ?? '')) i++
        if (text[i] === '\n' && text[i + 1] !== '\n') i++
      } else {
        const end = /[a-zA-Z]/.test(name[1]) ? argumentsEnd(text, after) : after
        typed += text.slice(i, end === -1 ? after : end).replace(/\s+/g, ' ')
        i = end === -1 ? after : end
      }
    } else if (two === '``' || two === "''") {
      typed += '"'
      i += 2
    } else if (char === '~') {
      typed += '\u00a0'
      i++
    } else if (/\s/.test(char)) {
      let end = i
      while (end < text.length && /\s/.test(text[end])) end++
      const isParagraph = (text.slice(i, end).match(/\n/g)?.length ?? 0) > 1
      if (!typed.endsWith('\n') || isParagraph) {
        typed += isParagraph ? '\n\n' : ' '
      }
      i = end
    } else {
      typed += char
      i++
    }
  }
  return typed.replace(/\n{3,}/g, '\n\n').trim()
}
