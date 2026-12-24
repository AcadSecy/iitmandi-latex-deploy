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
  /\\(?:lstnewenvironment|DefineVerbatimEnvironment|CustomVerbatimEnvironment|RecustomVerbatimEnvironment|(?:re)?newtcblisting|(?:New|Renew|Declare|Provide)TCBListing)\s*(?:\[[^\]]*\]\s*)?\{\s*([^{}\s]+)\s*\}|\\newminted\s*(?:\[\s*([^\]\s]+)\s*\]|\{\s*([^{}\s]+)\s*\})/g

// \newenvironment{name}{... \verbatim ...}{...}, also over several lines
const ENVIRONMENT_AS_VERBATIM =
  /\\(?:re)?newenvironment\s*\*?\s*\{\s*([^{}\s]+)\s*\}(?:\s*\[[^\]]*\])*\s*\{[^{}]*\\(?:verbatim|Verbatim|VerbatimEnvironment|lstlisting|comment)(?![a-zA-Z])/g

const TOKEN =
  /%.*|\\begin\s*\{([^{}\n]+)\}|\\end\s*\{document\}|\\verb(?![a-zA-Z])\*?|\\(?:lstinline|mintinline)(?![a-zA-Z])|\\(iffalse|ExplSyntaxOn)(?![a-zA-Z])|\\[a-zA-Z@]+|\\[^]/g

const CONDITIONAL = /%.*|\\(if[a-zA-Z@]*|fi)(?![a-zA-Z@])|\\[^]/g

const letters = (text: string) => text.replace(/[^\n]/g, 'x')

function verbatimNames(text: string) {
  const names = new Set(VERBATIM_NAMES)
  for (const match of text.matchAll(VERBATIM_DEFINITION)) {
    // \newminted{python}{...} defines the environment pythoncode
    names.add(match[1] ?? match[2] ?? `${match[3]}code`)
  }
  for (const match of text.matchAll(ENVIRONMENT_AS_VERBATIM)) {
    names.add(match[1])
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
    if (environment) {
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
      const off = text.indexOf('\\ExplSyntaxOff', end)
      const to = off === -1 ? text.length : off
      result += text.slice(copied, end) + text.slice(end, to).replace(/_/g, 'x')
      copied = to
      TOKEN.lastIndex = to
    } else if (/^\\end\s*\{/.test(token)) {
      mask(end, text.length)
      break
    } else if (/^\\verb\*?$/.test(token)) {
      const close = text.indexOf(text[end], end + 1)
      const lineEnd = text.indexOf('\n', end)
      if (close !== -1 && (lineEnd === -1 || close < lineEnd)) {
        mask(end + 1, close)
        TOKEN.lastIndex = close + 1
      }
    } else if (/^\\(lst|mint)inline$/.test(token)) {
      const code = inlineCode(text, end, token === '\\mintinline')
      if (code) mask(code.from, code.to)
    }
  }
  return result + text.slice(copied)
}

/**
 * The text with the dollar signs of table columns in maths, such as
 * >{$}c<{$}, replaced by letters: each is alone in its braces.
 */
export function maskColumnMaths(text: string): string {
  return text.replace(/([<>]\{[^{}$\n]*)\$([^{}$\n]*\})/g, '$1x$2')
}
