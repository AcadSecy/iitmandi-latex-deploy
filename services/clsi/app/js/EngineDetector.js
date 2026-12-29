// Picks XeLaTeX or LuaLaTeX for documents that cannot compile with pdfLaTeX.
//
// pdfLaTeX is every project's default compiler, and a document that loads
// fontspec, polyglossia or unicode-math stops under it with "The fontspec
// package requires either XeTeX or LuaTeX", which few students know how to
// act on. Such documents are compiled with the engine they need instead; the
// web app then makes that the project's compiler and tells the user. A
// "% !TEX program = xelatex" line (the convention of TeXShop, TeXstudio and
// VS Code) names the engine outright.
//
// The preamble is read as pdfLaTeX would read it: with the project's own
// files that it loads, and without the parts that are only for other engines.
// A document that works with every engine stays with pdfLaTeX.
import fsPromises from 'node:fs/promises'
import Path from 'node:path'
import EnginePackages from './EnginePackages.js'

const { LUA_CLASSES, LUA_PACKAGES, UNICODE_CLASSES, UNICODE_PACKAGES } = EnginePackages

// Only the start of a file is read: the preamble and the magic comment are
// there
const READ_BYTES = 256 * 1024
// A preamble is spread over a few files at most
const MAX_FILES = 30
const MAX_DEPTH = 5

const ENGINES = ['pdflatex', 'latex', 'xelatex', 'lualatex']
const MAGIC = /^\s*%\s*!\s*TEX\s+(?:TS-)?program\s*=\s*([a-z]+)/im

const BEGIN_DOCUMENT = /\\begin\s*\{document\}/
// environments whose content LaTeX does not run
const UNUSED_ENVIRONMENT = /\\begin\s*\{(comment|filecontents\*?|verbatim\*?)\}[^]*?(?:\\end\s*\{\1\}|$)/g

// \if... commands that take their branches as arguments, without a \fi
const IF_WITH_ARGUMENTS =
  /^if(?:f|blank|bool|boolexpr|boolean|classloaded\w*|classwith|cs(?:def|undef|string|empty|void|macro|equal)|def(?:empty|void|string|equal|strequal|macro|param|protected|counter)?|empty|notblank|thenelse|toggle|undef|str(?:equal|empty|start)?|num\w+|dim\w+|packageloaded\w*|packagewith)$/
// What pdfTeX makes of the usual checks for the engine
const TRUE_IN_PDFTEX = /^if(?:true|pdf|pdftex|PDFTeX)$/
const FALSE_IN_PDFTEX = /^if(?:false|(?:xe|lua|luahb|tu)tex|XeTeX|LuaTeX|LuaHBTeX|TUTeX)$/
const ENGINE_NAME = 'XeTeX\\w*|directlua|luatexversion|Umath\\w*'
const PDFTEX_NAME = 'pdftexversion|pdfoutput|pdftexrevision|pdftexbanner'
const IF_DEFINED = new RegExp(`^\\s*(?:\\\\(?:${ENGINE_NAME})(?![A-Za-z])|(?:${ENGINE_NAME})\\s*\\\\endcsname)`)
const IF_UNDEFINED = new RegExp(
  `^\\s*(?:\\\\(?:${ENGINE_NAME})\\s*\\\\@?undefined|\\\\@?undefined\\s*\\\\(?:${ENGINE_NAME})(?![A-Za-z]))`
)
const IF_PDFTEX_DEFINED = new RegExp(`^\\s*(?:\\\\(?:${PDFTEX_NAME})(?![A-Za-z])|(?:${PDFTEX_NAME})\\s*\\\\endcsname)`)
const IF_PDFTEX_UNDEFINED = new RegExp(
  `^\\s*(?:\\\\(?:${PDFTEX_NAME})\\s*\\\\@?undefined|\\\\@?undefined\\s*\\\\(?:${PDFTEX_NAME})(?![A-Za-z]))`
)

// Checks for the engine with their branches as arguments, as in
// \ifthenelse{\boolean{xetex}}{...}{...}. Such a document knows about both.
const ENGINE_CHECK_WITH_ARGUMENTS =
  /\\(?:sys_if_engine_\w+:\w+|(?:ifthenelse|ifbool(?:expr|ean)?|if(?:un)?def|ifcs(?:un)?def|@ifundefined)\s*(?:\\[A-Za-z@]+|\{(?:[^{}]|\{[^{}]*\})*\}))/g
const ENGINE_MENTION = /xetex|luatex|pdftex|directlua|umath/i

// Definitions: their last argument is only run when something asks for it
const DEFINITION =
  /\\(?:DeclareOption\s*\*|(?:DeclareOption|(?:re)?newcommand|providecommand|newrobustcmd)\s*\*?\s*(?:\{[^{}]*\}|\\[A-Za-z@]+)\s*(?:\[[^\]]*\]\s*)*)/g

function stripComments(text) {
  // in "\%" the percent sign is text, in "\\%" it starts a comment
  return text.replace(/(^|[^\\])((?:\\\\)*)%.*$/gm, '$1$2')
}

/** The end of the group that starts at `from`, or -1 */
function endOfGroup(text, from) {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** The end of the groups that follow `from`, at most `count` of them */
function endOfGroups(text, from, count) {
  let end = from
  for (let i = 0; i < count; i++) {
    const start = end + text.slice(end).match(/^\s*/)[0].length
    const groupEnd = text[start] === '{' ? endOfGroup(text, start) : -1
    if (groupEnd === -1) break
    end = groupEnd
  }
  return end
}

/** Leaves out what a pattern matches, with the groups that follow it */
function dropWithGroups(text, pattern, count, check = () => true) {
  let result = ''
  let from = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index < from) continue
    const end = endOfGroups(text, match.index + match[0].length, count)
    if (!check(match[0])) continue
    result += text.slice(from, match.index)
    from = end
  }
  return result + text.slice(from)
}

/** Leaves out what pdfTeX skips between \if... and \fi */
function dropSkippedBranches(text) {
  const stack = []
  let skipCount = 0
  let result = ''
  let from = 0
  let unless = false
  for (const match of text.matchAll(/\\([a-zA-Z@]+)/g)) {
    let backslashes = 0
    for (let i = match.index - 1; i >= 0 && text[i] === '\\'; i--) backslashes++
    if (backslashes % 2 === 1) continue
    const name = match[1]
    const end = match.index + match[0].length
    const isIf =
      name.startsWith('if') &&
      !IF_WITH_ARGUMENTS.test(name) &&
      // \newif\ifdraft and \let\alias\iftrue define a check
      !/\\(?:newif|let|let\s*\\[a-zA-Z@]+\s*=?)\s*$/.test(text.slice(Math.max(0, match.index - 60), match.index))
    if (isIf || name === 'else' || name === 'fi') {
      if (skipCount === 0) result += text.slice(from, match.index)
      from = end
    }
    if (isIf) {
      const rest = text.slice(end, end + 80)
      let value = null
      if (TRUE_IN_PDFTEX.test(name)) value = true
      else if (FALSE_IN_PDFTEX.test(name)) value = false
      else if (/^if(?:defined|csname)$/.test(name)) {
        if (IF_DEFINED.test(rest)) value = false
        else if (IF_PDFTEX_DEFINED.test(rest)) value = true
      } else if (name === 'ifx') {
        if (IF_UNDEFINED.test(rest)) value = true
        else if (IF_PDFTEX_UNDEFINED.test(rest)) value = false
      }
      if (unless && value !== null) value = !value
      const skip = value === false
      if (skip) skipCount++
      stack.push({ value, skip })
    } else if (name === 'else' && stack.length > 0) {
      const item = stack.at(-1)
      const skip = item.value === true
      if (item.skip !== skip) {
        skipCount += skip ? 1 : -1
        item.skip = skip
      }
    } else if (name === 'fi') {
      if (stack.pop()?.skip) skipCount--
    }
    unless = name === 'unless'
  }
  // a \fi is missing, or is made in a way that is not understood here
  if (stack.length > 0) return text
  return result + text.slice(from)
}

/** The code of a file that pdfTeX runs, up to \begin{document} */
function activeCode(text) {
  let code = stripComments(text).replace(UNUSED_ENVIRONMENT, '')
  const begin = code.search(BEGIN_DOCUMENT)
  if (begin !== -1) code = code.slice(0, begin)
  code = dropWithGroups(code, ENGINE_CHECK_WITH_ARGUMENTS, 2, check => ENGINE_MENTION.test(check))
  return dropSkippedBranches(code)
}

function names(code, pattern) {
  return [...code.matchAll(pattern)].flatMap(([, list]) => list.split(',').map(name => name.trim()))
}

const PACKAGES = /\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^\]{}]|\{[^{}]*\})*\])?\s*\{([^{}]*)\}/g
const CLASSES = /\\(?:documentclass|LoadClass(?:WithOptions)?)\s*(?:\[(?:[^\]{}]|\{[^{}]*\})*\])?\s*\{([^{}]*)\}/g
const INPUTS = /\\(?:input|InputIfFileExists|subfileinclude)(?![A-Za-z])\s*(?:\{([^{}]*)\}|([\w./-]+))/g
const IMPORTS = /\\(?:sub)?import\*?\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g

// How babel sets text from right to left. bidi=basic and basic-r only work with
// LuaTeX, and XeTeX stops at them. The other methods are for XeTeX: with LuaTeX,
// bidi=default prints 42 as 24 in Arabic text.
const BABEL_OPTIONS =
  /\\(?:usepackage|RequirePackage)\s*\[((?:[^\]{}]|\{[^{}]*\})*)\]\s*\{(?:[^{}]*,)?\s*babel\s*(?:,[^{}]*)?\}/g
const BIDI_METHOD = /(?:^|,)\s*bidi\s*=\s*([a-z-]+)/
// Arabic and Urdu as babel names them: "arabic", "arabic-egypt", "urdu"
const BABEL_LANGUAGES = [
  /\\babelprovide\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g,
  /\\babelfont\s*\[([^\]]*)\]/g,
]
const ARABIC_OR_URDU = /(?:^|[\s,=*])(?:arabic|urdu)(?![a-z])/
// Packages for text from right to left that need XeTeX. The first three stop
// with LuaTeX, and polyglossia prints 42 as 24 in Arabic text with it.
const XETEX_ONLY = ['arabxetex', 'bidi', 'xepersian', 'polyglossia']

/** Whether babel sets text from right to left in a way that needs LuaTeX */
function needsLuaForRightToLeft(code, packages, needsUnicode) {
  const options = [...code.matchAll(BABEL_OPTIONS)].map(([, list]) => list)
  const method = options.map(list => list.match(BIDI_METHOD)?.[1]).find(Boolean)
  if (method) return method.startsWith('basic')
  if (!needsUnicode || packages.some(name => XETEX_ONLY.includes(name))) return false
  const languages = BABEL_LANGUAGES.flatMap(pattern => [...code.matchAll(pattern)].map(([, list]) => list))
  return [...options, ...languages].some(list => ARABIC_OR_URDU.test(list))
}

/** What the active code of one file says about the engine */
function detectInCode(code) {
  const loaded = dropWithGroups(code, DEFINITION, 1)
  const packages = names(loaded, PACKAGES)
  const classes = names(loaded, CLASSES)
  const lua = packages.find(name => LUA_PACKAGES.has(name)) ?? classes.find(name => LUA_CLASSES.has(name))
  if (lua) return { engine: 'lualatex', reason: lua }
  const luaCommand = loaded.match(/\\(?:directlua|RequireLuaTeX|usegdlibrary)(?![A-Za-z])/)
  if (luaCommand) return { engine: 'lualatex', reason: luaCommand[0] }
  const unicode =
    packages.find(name => UNICODE_PACKAGES.has(name)) ??
    classes.find(name => UNICODE_CLASSES.has(name)) ??
    loaded.match(/\\(?:babelfont|RequireXeTeX|RequireTUTeX)(?![A-Za-z])/)?.[0]
  if (needsLuaForRightToLeft(loaded, packages, unicode)) {
    return { engine: 'lualatex', reason: 'right-to-left' }
  }
  return unicode ? { engine: 'xelatex', reason: unicode } : null
}

function magicEngine(text) {
  const engine = text.match(MAGIC)?.[1].toLowerCase()
  return ENGINES.includes(engine) ? { engine, reason: 'magic-comment' } : null
}

/**
 * The engine a document needs, from the text of its root file, and why:
 * `{ engine: 'xelatex', reason: 'fontspec' }` (the package that needs it),
 * `{ engine: 'lualatex', reason: 'right-to-left' }` (Arabic or Urdu with babel),
 * `{ engine, reason: 'magic-comment' }`, or null when pdfLaTeX will do.
 *
 * @param {string} text
 * @return {{engine: string, reason: string} | null}
 */
export function detectEngine(text) {
  return magicEngine(text) ?? detectInCode(activeCode(text))
}

/** The project files that the active code of a file loads, as paths */
function loadedFiles(code) {
  const loaded = dropWithGroups(code, DEFINITION, 1)
  const files = []
  for (const name of names(loaded, PACKAGES)) files.push(`${name}.sty`)
  for (const name of names(loaded, CLASSES)) files.push(`${name}.cls`)
  for (const [, braced, plain] of loaded.matchAll(INPUTS)) {
    files.push((braced ?? plain).trim())
  }
  for (const [, folder, name] of loaded.matchAll(IMPORTS)) {
    files.push(Path.posix.join(folder.trim(), name.trim()))
  }
  return files
}

/** The start of a file of the project, or null when there is no such file */
async function readStart(projectDir, path) {
  // stay in the project, whatever the document asks for
  if (!path.startsWith(Path.join(projectDir, Path.sep))) return null
  let handle
  try {
    if (!(await fsPromises.lstat(path)).isFile()) return null
    handle = await fsPromises.open(path, 'r')
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(READ_BYTES), 0, READ_BYTES, 0)
    return buffer.toString('utf8', 0, bytesRead)
  } catch {
    return null
  } finally {
    await handle?.close()
  }
}

/** Looks through the files a preamble loads for one that needs an engine */
async function detectInFiles(projectDir, rootDir, code) {
  const seen = new Set()
  let level = loadedFiles(code)
  let found = null
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const next = []
    for (const name of level) {
      // latexmk runs in the folder of the root file, and paths start there
      const candidates = /\.(tex|sty|cls|ltx|def|cfg)$/i.test(name) ? [name] : [`${name}.tex`, name]
      for (const candidate of candidates) {
        const path = Path.join(rootDir, candidate)
        if (seen.has(path)) break
        if (seen.size >= MAX_FILES) return found
        const text = await readStart(projectDir, path)
        if (text === null) continue
        seen.add(path)
        const fileCode = activeCode(text)
        const needs = detectInCode(fileCode)
        // a package that only LuaTeX runs decides over one that both run
        if (needs?.engine === 'lualatex') return needs
        found ??= needs
        next.push(...loadedFiles(fileCode))
        break
      }
    }
    level = next
  }
  return found
}

/**
 * The compiler to use: the requested one, unless that is the default
 * pdfLaTeX and the document needs another engine.
 *
 * @param {string} rootFilePath
 * @param {string} requested
 * @param {string} [projectDir] the folder that files are read from, no others
 * @return {Promise<{compiler: string, reason?: string}>}
 */
export async function chooseCompiler(rootFilePath, requested, projectDir = Path.dirname(rootFilePath)) {
  if (requested !== 'pdflatex' || !rootFilePath.match(/\.tex$/i)) {
    return { compiler: requested }
  }
  const rootDir = Path.dirname(rootFilePath)
  const text = await readStart(projectDir, rootFilePath)
  if (text === null) return { compiler: requested }
  let found = detectEngine(text)
  if (found?.reason !== 'magic-comment' && found?.engine !== 'lualatex') {
    const inFiles = await detectInFiles(projectDir, rootDir, activeCode(text))
    if (!found || inFiles?.engine === 'lualatex') found = inFiles
  }
  return found ? { compiler: found.engine, reason: found.reason } : { compiler: requested }
}

export default { detectEngine, chooseCompiler }
