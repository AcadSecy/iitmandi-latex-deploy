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

const DRAWING =
  /\\begin\s*\{(circuitikz|forest|picture|pspicture|tikzcd|tikzpicture)\*?\}[^]*?\\end\s*\{\1\*?\}/g

// The options of a code listing, which its content starts with
const LISTING_OPTIONS =
  /(?<=\\begin\s*\{(?:lstlisting|minted|tcblisting|Verbatim)\*?\})(?:[ \t]*\[[^\]]*\])?(?:(?<=\{minted\}[^\n]*)\{\w+\})?/g

// A % that starts a comment, or a command
const TOKENS = /(?<!\\)(?:\\\\)*%.*|\\([A-Za-z@]+)\*?/g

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

/** Skips [...] and (...), and `count` groups */
const endOfArguments = (text: string, from: number, count: number) => {
  let end = from
  for (let i = 0; i <= count; i++) {
    end += matchAt(/(?:\s*(?:\[[^\]]*\]|\([^()]*\)))*/y, text, end)
    if (i === count) break
    const start = end + matchAt(/\s*/y, text, end)
    const groupEnd = text[start] === '{' ? endOfGroup(text, start) : -1
    if (groupEnd === -1) break
    end = groupEnd
  }
  return end
}

/** The end of the text between \iffalse and its \fi, or -1 */
const endOfSkippedBranch = (text: string, from: number) => {
  let depth = 0
  for (const match of text
    .slice(from)
    .matchAll(/\\(if[a-z]*|else|fi)(?![A-Za-z])/g)) {
    const end = from + match.index! + match[0].length
    if (match[1] === 'fi' && depth === 0) return end
    if (match[1] === 'else' && depth === 0) return end
    if (match[1] === 'fi') depth--
    // these take their branches as arguments, without a \fi
    else if (match[1] !== 'else' && !/^if(thenelse|bool|toggle)/.test(match[1]))
      depth++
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
  const blank = (start: number, end: number) => {
    result += content.slice(from, start)
    result += content.slice(start, end).replace(/[^\n]/g, ' ')
    from = end
  }

  const drawings = [...content.matchAll(DRAWING)]
  for (const match of content.matchAll(TOKENS)) {
    if (match.index! < from) continue
    while (drawings.length && drawings[0].index! <= match.index!) {
      const drawing = drawings.shift()!
      if (drawing.index! >= from) {
        blank(drawing.index!, drawing.index! + drawing[0].length)
      }
    }
    if (match.index! < from) continue
    const name = match[1]
    if (!name) continue
    const end = match.index! + match[0].length
    if (UNPRINTED.has(name)) {
      blank(match.index!, endOfArguments(content, end, UNPRINTED.get(name)!))
    } else if (PRINTS_AFTER.has(name)) {
      blank(match.index!, endOfArguments(content, end, PRINTS_AFTER.get(name)!))
    } else if (name === 'iffalse') {
      const branchEnd = endOfSkippedBranch(content, end)
      if (branchEnd !== -1) blank(match.index!, branchEnd)
    }
  }
  return (result + content.slice(from)).replace(LISTING_OPTIONS, options =>
    options.replace(/[^\n]/g, ' ')
  )
}
