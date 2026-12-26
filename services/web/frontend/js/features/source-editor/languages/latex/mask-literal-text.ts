// Environments whose contents TeX does not read as LaTeX
const VERBATIM_NAMES = new Set([
  'verbatim',
  'verbatim*',
  'Verbatim',
  'Verbatim*',
  'BVerbatim',
  'BVerbatim*',
  'LVerbatim',
  'LVerbatim*',
  'SaveVerbatim',
  'boxedverbatim',
  'lstlisting',
  'minted',
  'tcblisting',
  'comment',
  'filecontents',
  'filecontents*',
])

// Commands that define verbatim environments with any name
const VERBATIM_DEFINITION =
  /\\(?:lstnewenvironment|DefineVerbatimEnvironment|CustomVerbatimEnvironment|RecustomVerbatimEnvironment|(?:re)?newtcblisting|(?:New|Renew|Declare|Provide)TCBListing)\s*\*?\s*(?:\[[^\]]*\]\s*)?\{\s*([^{}\s]+)\s*\}|\\newminted\s*(?:\[\s*([^\]\s]+)\s*\]|\{\s*([^{}\s]+)\s*\})/g

const ENVIRONMENT_DEFINITION =
  /\\(?:(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)(?![a-zA-Z])\s*\*?/g

const VERBATIM_IN_DEFINITION =
  /\\(?:(?:verbatim|Verbatim|VerbatimEnvironment|lstlisting|comment)(?![a-zA-Z])|(?:begin|end)\s*\{(?:verbatim|Verbatim|BVerbatim|LVerbatim|SaveVerbatim|boxedverbatim|lstlisting|minted|tcblisting|comment|filecontents)\*?\})/

const TOKEN =
  /%.*|\\begin\s*\{([^{}\n]+)\}|\\end\s*\{document\}|\\verb(?![a-zA-Z])\*?|\\(?:lstinline|mintinline)(?![a-zA-Z])|\\(iffalse|ExplSyntaxOn)(?![a-zA-Z])|\\[a-zA-Z@]+|\\[^]|[{}]/g

const CONDITIONAL = /%.*|\\(if[a-zA-Z@]*|fi)(?![a-zA-Z@])|\\[^]/g

const EXPL_SYNTAX_OFF = /%.*|\\ExplSyntaxOff(?![a-zA-Z@])|\\[^]/g

const letters = (text: string) => text.replace(/[^\n]/g, 'x')

export type EnvironmentDefinition = { name: string; from: number; to: number }

/** Replaces `%` comments with spaces, keeping every offset and line break. */
export function stripComments(text: string): string {
  return text.replace(/%.*|\\[^]/g, match =>
    match[0] === '%' ? ' '.repeat(match.length) : match
  )
}

// Where the group that opens at `from` ends, or -1 when it is not closed
function groupEnd(text: string, from: number) {
  const close = text[from] === '[' ? ']' : '}'
  const token = /\\[^]|%[^\n]*|[{}\]]/g
  token.lastIndex = from + 1
  let depth = 0
  for (let match = token.exec(text); match; match = token.exec(text)) {
    if (depth === 0 && match[0] === close) return token.lastIndex
    if (match[0] === '{') depth++
    if (match[0] === '}' && --depth < 0) return -1
  }
  return -1
}

/** The definitions of environments in the text, with where their arguments are. */
export function environmentDefinitions(text: string): EnvironmentDefinition[] {
  const uncommented = stripComments(text)
  const definitions: EnvironmentDefinition[] = []
  for (const match of uncommented.matchAll(ENVIRONMENT_DEFINITION)) {
    const from = match.index + match[0].length
    const name = /\s*\{\s*([^{}\s]+)\s*\}/y
    name.lastIndex = from
    const found = name.exec(uncommented)
    if (!found) continue
    let to = name.lastIndex
    // the arguments that follow: number of arguments, defaults and code
    for (;;) {
      const next = /\s*(?=[[{])/y
      next.lastIndex = to
      if (!next.test(uncommented)) break
      const end = groupEnd(uncommented, next.lastIndex)
      if (end === -1) break
      to = end
    }
    definitions.push({ name: found[1], from, to })
  }
  return definitions
}

/** Whether an environment definition's arguments wrap a verbatim environment. */
export function isVerbatimDefinition(code: string): boolean {
  return VERBATIM_IN_DEFINITION.test(code)
}

function verbatimNames(text: string) {
  const uncommented = stripComments(text)
  const names = new Set(VERBATIM_NAMES)
  for (const match of uncommented.matchAll(VERBATIM_DEFINITION)) {
    // \newminted{python}{...} defines the environment pythoncode
    names.add(match[1] ?? match[2] ?? `${match[3]}code`)
  }
  for (const { name, from, to } of environmentDefinitions(uncommented)) {
    if (isVerbatimDefinition(uncommented.slice(from, to))) names.add(name)
  }
  return names
}

// Where the \fi of an \iffalse that ends at `from` starts, or -1
function closingFi(text: string, from: number) {
  CONDITIONAL.lastIndex = from
  let depth = 0
  let match: RegExpExecArray | null
  while ((match = CONDITIONAL.exec(text))) {
    if (match[1] === 'fi') {
      if (depth-- === 0) return match.index
    } else if (match[1]) {
      depth++
    }
  }
  return -1
}

// Where the first uncommented \ExplSyntaxOff after `from` starts, or text.length
function closingExplSyntaxOff(text: string, from: number) {
  EXPL_SYNTAX_OFF.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = EXPL_SYNTAX_OFF.exec(text))) {
    if (match[0] === '\\ExplSyntaxOff') return match.index
  }
  return text.length
}

// The range of the code in \lstinline[...]|...| or \mintinline{...}{...},
// for a command that ends at `from`, or null
function inlineCode(text: string, from: number, isMinted: boolean) {
  const options = isMinted
    ? /\s*(?:\[[^\]\n]*\])?\s*\{[^{}\n]*\}/y
    : /(?:\s*\[[^\]\n]*\])?/y
  options.lastIndex = from
  if (!options.test(text)) return null
  const start = options.lastIndex
  const open = text[start]
  if (!open || /[\sa-zA-Z]/.test(open)) return null
  let depth = 0
  for (let i = start + 1; i < text.length && text[i] !== '\n'; i++) {
    if (open === '{' && text[i] === '{') depth++
    if (text[i] === (open === '{' ? '}' : open) && depth-- === 0) {
      return { from: start + 1, to: i }
    }
    if (open !== '{') depth = 0
  }
  return null
}

/**
 * The text with everything that TeX does not read as LaTeX replaced by
 * letters: verbatim text and code, \iffalse ... \fi, and what follows
 * \end{document}. Positions and line breaks stay the same. An environment or
 * a command that is not closed is left as it is.
 */
export function maskLiteralText(text: string): string {
  const names = verbatimNames(text)
  let result = ''
  let copied = 0
  let depth = 0
  const mask = (from: number, to: number) => {
    result += text.slice(copied, from) + letters(text.slice(from, to))
    copied = to
    TOKEN.lastIndex = to
  }
  TOKEN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN.exec(text))) {
    const [token, environment, block] = match
    const end = TOKEN.lastIndex
    if (token === '{') {
      depth++
    } else if (token === '}') {
      if (depth > 0) depth--
    } else if (environment) {
      if (!names.has(environment)) continue
      const close = text.indexOf(`\\end{${environment}}`, end)
      // the options of the environment, on the same line, stay
      if (close !== -1) {
        const lineEnd = text.indexOf('\n', end)
        mask(lineEnd === -1 || lineEnd > close ? end : lineEnd, close)
      }
    } else if (block === 'iffalse') {
      const close = closingFi(text, end)
      if (close !== -1) mask(end, close)
    } else if (block === 'ExplSyntaxOn') {
      // the names of commands have _ and : in them
      const to = closingExplSyntaxOff(text, end)
      result += text.slice(copied, end) + text.slice(end, to).replace(/_/g, 'x')
      copied = to
      TOKEN.lastIndex = to
    } else if (/^\\end\s*\{/.test(token)) {
      if (depth === 0) {
        mask(end, text.length)
        break
      }
    } else if (/^\\verb\*?$/.test(token)) {
      if (end < text.length && text[end] !== '\n') {
        const close = text.indexOf(text[end], end + 1)
        const lineEnd = text.indexOf('\n', end)
        if (close !== -1 && (lineEnd === -1 || close < lineEnd)) {
          if (text[end] === '%') {
            // Stop tokenisers from treating the % delimiter as a comment
            result +=
              text.slice(copied, end) +
              '|' +
              letters(text.slice(end + 1, close)) +
              '|'
            copied = close + 1
          } else {
            mask(end + 1, close)
          }
          TOKEN.lastIndex = close + 1
        }
      }
    } else if (/^\\(lst|mint)inline$/.test(token)) {
      const code = inlineCode(text, end, token === '\\mintinline')
      if (code) {
        if (text[code.from - 1] === '%' && text[code.to] === '%') {
          // Stop tokenisers from treating the % delimiter as a comment
          result +=
            text.slice(copied, code.from - 1) +
            '|' +
            letters(text.slice(code.from, code.to)) +
            '|'
          copied = code.to + 1
        } else {
          mask(code.from, code.to)
        }
        TOKEN.lastIndex = code.to + 1
      }
    }
  }
  return result + text.slice(copied)
}

/**
 * The text with the dollar signs of table columns in maths, such as
 * >{$}c<{$}, replaced by letters: each is alone in its braces.
 */
export function maskColumnMaths(text: string): string {
  return text.replace(
    /([<>]\{[^{}$\n]*)(\$)([^{}$\n]*\})/g,
    (match, before: string, _dollar: string, after: string) => {
      let backslashes = 0
      for (let i = before.length - 1; i >= 0 && before[i] === '\\'; i--) {
        backslashes++
      }
      return backslashes % 2 === 1 ? match : `${before}x${after}`
    }
  )
}
