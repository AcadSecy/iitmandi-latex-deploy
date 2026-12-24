// \include{...} arguments: \includeonly and \includegraphics have more letters
// before the brace, so they do not match. The chapters can also be listed in
// a file of their own: \input{parts}, or \input parts without braces.
const INCLUDE_OR_INPUT =
  /\\include\s*\{([^{}]*)\}|\\input(?![A-Za-z])\s*(?:\{([^{}]*)\}|([^\s{}\\]+))/g

// What LaTeX does not run
const SKIPPED =
  /\\begin\s*\{(comment|verbatim\*?|lstlisting)\}[^]*?\\end\s*\{\1\}|\\iffalse(?![A-Za-z])[^]*?\\(?:fi|else)(?![A-Za-z])/g
const AFTER_DOCUMENT = /\\end\s*\{document\}[^]*/

// Characters that can reach TeX code or a command line are refused. Spaces are
// allowed inside a name because students have files like "my chapter.tex".
const SAFE_CHAPTER = /^[A-Za-z0-9_][A-Za-z0-9_\-. /]*$/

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
    const code = text
      .split('\n')
      .map(stripComment)
      .join('\n')
      .replace(SKIPPED, '')
      .replace(AFTER_DOCUMENT, '')
    for (const [, include, braced, plain] of code.matchAll(INCLUDE_OR_INPUT)) {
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
