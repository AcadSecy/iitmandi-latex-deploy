// \include{...} arguments: \includeonly and \includegraphics have more letters
// before the brace, so they do not match. The chapters can also be listed in
// a file of their own: \input{parts}, or \input parts without braces.
const INCLUDE_OR_INPUT =
  /\\include\s*\{([^{}]*)\}|\\input(?![A-Za-z])\s*(?:\{([^{}]*)\}|([^\s{}\\]+))/g

// What LaTeX does not run
const SKIPPED_ENV =
  /\\begin\s*\{(comment|verbatim\*?|lstlisting)\}[^]*?\\end\s*\{\1\}/g
const IF_WITH_ARGUMENTS =
  /^if(?:f|blank|bool|boolexpr|boolean|classloaded\w*|classwith|cs(?:def|undef|string|empty|void|macro|equal)|def(?:empty|void|string|equal|strequal|macro|param|protected|counter)?|empty|notblank|thenelse|toggle|undef|str(?:equal|empty|start)?|num\w+|dim\w+|packageloaded\w*|packagewith)$/
const AFTER_DOCUMENT = /\\end\s*\{document\}[^]*/

// Characters that can reach TeX code or a command line are refused. Spaces are
// allowed inside a name because students have files like "my chapter.tex".
const SAFE_CHAPTER = /^[A-Za-z0-9_][A-Za-z0-9_\-. /]*$/

function isEscaped(text, index) {
  let backslashes = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i--) backslashes++
  return backslashes % 2 === 1
}

// Removes \iffalse ... \else/\fi branches, tracking nested \if...\fi depth so
// an inner \else or \fi does not end the outer \iffalse early.
function dropIfFalse(text) {
  const stack = []
  let result = ''
  let from = 0
  for (const match of text.matchAll(/\\([a-zA-Z@]+)/g)) {
    if (isEscaped(text, match.index)) continue
    const name = match[1]
    const end = match.index + match[0].length
    const isIf =
      name.startsWith('if') &&
      !IF_WITH_ARGUMENTS.test(name) &&
      !/\\(?:newif|let|let\s*\\[a-zA-Z@]+\s*=?)\s*$/.test(
        text.slice(Math.max(0, match.index - 60), match.index)
      )
    if (isIf || name === 'else' || name === 'fi') {
      if (!stack.some(Boolean)) result += text.slice(from, match.index)
      from = end
    }
    if (isIf) {
      stack.push(name === 'iffalse')
    } else if (name === 'else' && stack.length > 0) {
      if (stack.at(-1)) stack[stack.length - 1] = false
    } else if (name === 'fi') {
      stack.pop()
    }
  }
  if (stack.length > 0) return text
  return result + text.slice(from)
}

// "\%" is a percent sign, but in "\\%" the "%" follows a line break and starts
// a comment.
function stripComment(line) {
  return line.replace(/(^|[^\\])((?:\\\\)*)%.*$/, '$1$2')
}

/**
 * Whether a chapter name can be put into \includeonly. It must be a relative
 * path without "..", a trailing separator or dot, or a .tex extension (the
 * argument has to match the \include argument exactly).
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isSafeChapter(name) {
  return (
    typeof name === 'string' &&
    name.length <= 200 &&
    SAFE_CHAPTER.test(name) &&
    !name.includes('..') &&
    !name.includes('//') &&
    !/[ /.]$/.test(name) &&
    !name.endsWith('.tex')
  )
}

/**
 * The \include arguments of a root file and of the files it \inputs, in
 * order, without repeats. Commented-out lines, text that LaTeX skips and
 * unsafe names are left out.
 *
 * @param {string} rootText
 * @param {(name: string) => string | undefined} [readInput] the text of the
 *   file that an \input argument names
 * @returns {string[]}
 */
export function listChapters(rootText, readInput = () => undefined) {
  const chapters = []
  const seen = new Set()
  const read = text => {
    const code = dropIfFalse(
      text.split('\n').map(stripComment).join('\n').replace(SKIPPED_ENV, '')
    ).replace(AFTER_DOCUMENT, '')
    for (const match of code.matchAll(INCLUDE_OR_INPUT)) {
      if (isEscaped(code, match.index)) continue
      const [, include, braced, plain] = match
      if (include !== undefined) {
        const name = include.trim()
        if (isSafeChapter(name) && !chapters.includes(name)) {
          chapters.push(name)
        }
        continue
      }
      const input = (braced ?? plain).trim()
      if (seen.has(input)) continue
      seen.add(input)
      const inputText = readInput(input)
      if (inputText !== undefined) read(inputText)
    }
  }
  read(rootText)
  return chapters
}
