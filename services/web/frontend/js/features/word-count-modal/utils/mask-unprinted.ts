// Commands whose arguments are not text in the PDF, with how many they take
const UNPRINTED = new Map<string, number>(
  Object.entries({
    addcontentsline: 3,
    addtocontents: 2,
    addtocounter: 2,
    addtolength: 2,
    arrayrulecolor: 1,
    bibitem: 1,
    bibliography: 1,
    bibliographystyle: 1,
    captionsetup: 1,
    cellcolor: 1,
    cline: 1,
    cmidrule: 1,
    color: 1,
    colorlet: 2,
    columncolor: 1,
    definecolor: 3,
    enlargethispage: 1,
    fontsize: 2,
    geometry: 1,
    graphicspath: 1,
    hphantom: 1,
    hspace: 1,
    hypersetup: 1,
    hyphenation: 1,
    index: 1,
    linespread: 1,
    lstset: 1,
    markboth: 2,
    markright: 1,
    newgeometry: 1,
    nocite: 1,
    pagecolor: 1,
    pagenumbering: 1,
    pagestyle: 1,
    pdfbookmark: 2,
    phantom: 1,
    refstepcounter: 1,
    rowcolor: 1,
    rowcolors: 3,
    rule: 2,
    selectlanguage: 1,
    setcounter: 2,
    setlength: 2,
    settowidth: 2,
    specialrule: 3,
    stepcounter: 1,
    thispagestyle: 1,
    todo: 1,
    vphantom: 1,
    vspace: 1,
  })
)

// Commands that print the argument after those they need for something else
const PRINTS_AFTER = new Map<string, number>(
  Object.entries({
    adjustbox: 1,
    colorbox: 1,
    fcolorbox: 2,
    foreignlanguage: 1,
    framebox: 0,
    hl: 0,
    hyperlink: 1,
    hyperref: 0,
    hypertarget: 1,
    makebox: 0,
    marginpar: 0,
    multirow: 2,
    parbox: 1,
    raisebox: 1,
    resizebox: 2,
    rotatebox: 1,
    scalebox: 1,
    sout: 0,
    textcolor: 1,
    uline: 0,
    uuline: 0,
    uwave: 0,
  })
)

const DRAWING_ENVS = new Set([
  'circuitikz',
  'forest',
  'picture',
  'pspicture',
  'tikzcd',
  'tikzpicture',
])

const LISTING_ENVS = new Set(['lstlisting', 'minted', 'tcblisting', 'Verbatim'])

// Commands that take optional [...] or (...) after their counted groups before
// the printed {...} argument
const OPTIONAL_BEFORE_GROUP = new Set([
  'framebox',
  'hyperref',
  'makebox',
  'marginpar',
  'multirow',
  'raisebox',
  'scalebox',
])

// Commands starting with \if that take their branches as arguments (or are the
// math arrow \iff), without a matching \fi
const NON_FI_IFS = new Set([
  'ifblank',
  'ifbool',
  'ifboolexpr',
  'ifcsdef',
  'ifcsempty',
  'ifcsequal',
  'ifcsmacro',
  'ifcsparam',
  'ifcsprotected',
  'ifcsstring',
  'ifcsstrequal',
  'ifcsundef',
  'ifcsvoid',
  'ifdef',
  'ifdefempty',
  'ifdefequal',
  'ifdefmacro',
  'ifdefparam',
  'ifdefprotected',
  'ifdefstring',
  'ifdefstrequal',
  'ifdefvoid',
  'ifdimcomp',
  'ifdimequal',
  'ifdimgreater',
  'ifdimless',
  'iff',
  'ifnotblank',
  'ifnumcomp',
  'ifnumequal',
  'ifnumgreater',
  'ifnumless',
  'ifnumodd',
  'ifstrempty',
  'ifstrequal',
  'ifthenelse',
  'iftoggle',
  'ifundef',
])

// A % that starts a comment, an escaped line break \\, or a command
const TOKENS = /(?<!\\)(?:\\\\)*%.*|\\\\|\\([A-Za-z@]+)\*?/g
const ENV_MARKER = /(?<!\\)(?:\\\\)*%.*|\\\\|\\(begin|end)\s*\{([A-Za-z*]+)\}/g
const CONDITIONAL =
  /(?<!\\)(?:\\\\)*%.*|\\\\|\\(if[a-zA-Z@]*|else|fi)(?![A-Za-z@])/g
const ENV_NAME_AT = /\s*\{([A-Za-z*]+)\}/y

const matchAt = (pattern: RegExp, text: string, from: number) => {
  pattern.lastIndex = from
  return pattern.exec(text)?.[0].length ?? 0
}

/** The end of "{...}" at `from`, or -1 */
const endOfGroup = (text: string, from: number) => {
  let depth = 0
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** The end of "[...]" at `from`, respecting nested "{...}" and "[...]", or -1 */
const endOfBracketGroup = (text: string, from: number) => {
  let bracketDepth = 0
  let braceDepth = 0
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') i++
    else if (ch === '{') braceDepth++
    else if (ch === '}' && braceDepth > 0) braceDepth--
    else if (braceDepth === 0) {
      if (ch === '[') bracketDepth++
      else if (ch === ']' && --bracketDepth === 0) return i + 1
    }
  }
  return -1
}

/** Skips [...] and (...), and `count` groups */
const endOfArguments = (
  text: string,
  from: number,
  count: number,
  allowTrailingOptional = false
) => {
  let end = from
  for (let i = 0; i < count; i++) {
    end += matchAt(/(?:\s*(?:\[[^\]]*\]|\([^()]*\)))*/y, text, end)
    const start = end + matchAt(/\s*/y, text, end)
    const groupEnd = text[start] === '{' ? endOfGroup(text, start) : -1
    if (groupEnd === -1) return end
    end = groupEnd
  }
  if (allowTrailingOptional) {
    const optEnd =
      end + matchAt(/(?:\s*(?:\[[^\]]*\]|\([^()]*\)))*/y, text, end)
    if (optEnd > end && text[optEnd + matchAt(/\s*/y, text, optEnd)] === '{') {
      end = optEnd
    }
  }
  return end
}

/** The end of the matching \end{env} starting after \begin{env}, or -1 */
const endOfDrawing = (
  text: string,
  env: string,
  from: number,
  unclosed: Set<string>
) => {
  if (unclosed.has(env)) return -1
  let depth = 1
  let sawEnd = false
  ENV_MARKER.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = ENV_MARKER.exec(text))) {
    if (match[2] !== env) continue
    if (match[1] === 'begin') depth++
    else {
      sawEnd = true
      if (--depth === 0) return match.index + match[0].length
    }
  }
  if (!sawEnd) unclosed.add(env)
  return -1
}

/** The end of the text between \iffalse and its \fi, or -1 */
const endOfSkippedBranch = (text: string, from: number) => {
  let depth = 0
  CONDITIONAL.lastIndex = from
  let match: RegExpExecArray | null
  while ((match = CONDITIONAL.exec(text))) {
    const cmd = match[1]
    if (!cmd) continue
    const end = match.index + match[0].length
    if (cmd === 'fi' && depth === 0) return end
    if (cmd === 'else' && depth === 0) return end
    if (cmd === 'fi') depth--
    else if (cmd !== 'else' && !NON_FI_IFS.has(cmd)) depth++
  }
  return -1
}

/**
 * Puts spaces in place of what LaTeX does not print: lengths, colours, the
 * names of counters, drawings, text after \iffalse. Everything else keeps its
 * position.
 */
export const maskUnprinted = (content: string) => {
  let result = ''
  let from = 0
  const unclosedDrawings = new Set<string>()
  const blank = (start: number, end: number) => {
    result += content.slice(from, start)
    result += content.slice(start, end).replace(/[^\n]/g, ' ')
    from = end
  }

  for (const match of content.matchAll(TOKENS)) {
    if (match.index! < from) continue
    const name = match[1]
    if (!name) continue
    const end = match.index! + match[0].length
    if (name === 'begin') {
      ENV_NAME_AT.lastIndex = end
      const envMatch = ENV_NAME_AT.exec(content)
      if (!envMatch) continue
      const envName = envMatch[1]
      const baseEnv = envName.replace(/\*$/, '')
      const envEnd = end + envMatch[0].length
      if (DRAWING_ENVS.has(baseEnv)) {
        const drawingEnd = endOfDrawing(
          content,
          envName,
          envEnd,
          unclosedDrawings
        )
        if (drawingEnd !== -1) blank(match.index!, drawingEnd)
      } else if (LISTING_ENVS.has(baseEnv)) {
        let pos = envEnd + matchAt(/[ \t]*/y, content, envEnd)
        if (content[pos] === '[') {
          const optEnd = endOfBracketGroup(content, pos)
          if (optEnd !== -1) pos = optEnd
        }
        if (baseEnv === 'minted') {
          const langStart = pos + matchAt(/\s*/y, content, pos)
          if (content[langStart] === '{') {
            const langEnd = endOfGroup(content, langStart)
            if (langEnd !== -1) pos = langEnd
          }
        }
        if (pos > envEnd) blank(envEnd, pos)
      }
    } else if (UNPRINTED.has(name)) {
      blank(match.index!, endOfArguments(content, end, UNPRINTED.get(name)!))
    } else if (PRINTS_AFTER.has(name)) {
      blank(
        match.index!,
        endOfArguments(
          content,
          end,
          PRINTS_AFTER.get(name)!,
          OPTIONAL_BEFORE_GROUP.has(name)
        )
      )
    } else if (name === 'iffalse') {
      const branchEnd = endOfSkippedBranch(content, end)
      if (branchEnd !== -1) blank(match.index!, branchEnd)
    }
  }
  return result + content.slice(from)
}
