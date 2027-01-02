import {
  documentBodyStart,
  ensurePackage,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'

// Environments whose text is not typeset
export const LITERAL =
  /^(?:[BL]?Verbatim|verbatim|lstlisting|minted|comment|filecontents|tcblisting)\*?$/
// Environments where the logo does not compile, is not shown, or would become
// part of a figure, table or list. It stays inside any other, such as titlepage.
const NO_LOGO =
  /figure|tab|tblr|array|math|equation|eqnarray|align|gather|multline|tikz|picture|algorithm|verbatim|listing|minted|comment|itemize|enumerate|description|bibliography/i

export function logoBlock(fileName: string) {
  return [
    '\\begin{center}',
    `    \\includegraphics[width=3cm]{${fileName}}`,
    '\\end{center}',
  ].join('\n')
}

/**
 * The edits that insert the logo at the cursor, on lines of its own. In a
 * main file graphicx is loaded if needed, a cursor in the preamble moves to
 * the start of the document body, and a cursor after \end{document} moves to
 * just before it (text after it is never typeset). A cursor inside a figure,
 * formula, comment or the like moves to just after it.
 */
export function logoInsertion(
  doc: string,
  cursor: number,
  fileName: string
): TextChange[] {
  const withPackage = ensurePackage(doc, 'graphicx', ['graphics', 'graphbox'])
  const added = withPackage.length - doc.length
  const changes: TextChange[] = []
  if (added > 0) {
    // only the added lines, as a change to a whole line could hold the cursor
    let from = 0
    while (from < doc.length && doc[from] === withPackage[from]) from++
    changes.push({
      from,
      to: from,
      insert: withPackage.slice(from, from + added),
    })
  }

  let at = cursor
  const bodyStart = documentBodyStart(doc)
  if (bodyStart !== -1 && cursor <= doc.indexOf('}', bodyStart)) {
    at = firstBodyPlace(doc, doc.indexOf('}', bodyStart) + 1)
  }
  const end = bodyStart === -1 ? -1 : documentEnd(doc, bodyStart)
  if (end !== -1 && at > end) {
    at = end
  }
  at = outsideBlocks(
    end === -1 ? doc : doc.slice(0, end),
    bodyStart === -1 ? 0 : doc.indexOf('}', bodyStart) + 1,
    at
  )
  const lineStart = doc.lastIndexOf('\n', at - 1) + 1
  const newline = doc.indexOf('\n', at)
  const lineEnd = newline === -1 ? doc.length : newline
  const textBefore = doc.slice(lineStart, at).trim() !== ''
  const textAfter = doc.slice(at, lineEnd).trim() !== ''
  const insert =
    (textBefore ? '\n' : '') +
    logoBlock(fileName) +
    (textAfter || at === lineStart ? '\n' : '')

  return [...changes, { from: at, to: at, insert }]
}

/** The first place for a block after the closing brace of \\begin{document} */
export function firstBodyPlace(doc: string, afterBegin: number) {
  const newline = doc.indexOf('\n', afterBegin)
  return newline !== -1 &&
    /^\s*(?:%[^\n]*)?$/.test(doc.slice(afterBegin, newline))
    ? newline + 1
    : afterBegin
}

/**
 * The end of the outermost block around `at` that can't hold the logo, or `at`.
 * `holds` are names of environments that can hold what is inserted.
 */
export function outsideBlocks(
  doc: string,
  from: number,
  at: number,
  holds?: Pick<RegExp, 'test'>
) {
  const pattern =
    /%|\n[^\S\n]*\n|\\(begin|end)\s*\{([^{}]*)\}|\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?(?!\[))(?=[^a-zA-Z\s])|\\(?:[a-zA-Z@]+|[^])|\$\$?|[{}[\]]/g
  pattern.lastIndex = from
  const closers: Record<string, string> = {
    '{': '}',
    '[': ']',
    '\\[': '\\]',
    '\\(': '\\)',
  }
  let open: { start: number; closer: string; noLogo: boolean }[] = []
  let result = at
  let nextArgument = -1
  for (let match; (match = pattern.exec(doc)); ) {
    const start = match.index
    const [token, command, name] = match
    const closer = command === 'begin' ? `\\end{${name}}` : closers[token]
    const closing = command === 'end' ? `\\end{${name}}` : token
    if (token[0] === '\\' && start < at && at < pattern.lastIndex) {
      // don't split a command from its name or arguments
      const newline = doc.indexOf('\n', at)
      at = result = newline === -1 ? doc.length : newline
    }
    // a ] in the text or in braces does not end the options around it
    const opened =
      token === ']' && open[open.length - 1]?.closer !== ']'
        ? -1
        : open.map(block => block.closer).lastIndexOf(closing)
    if (token === '%') {
      const newline = doc.indexOf('\n', start)
      pattern.lastIndex = newline === -1 ? doc.length : newline
      if (start < at && at < pattern.lastIndex) result = pattern.lastIndex
    } else if (token[0] === '\n') {
      // a formula or options can't contain an empty line, so this $ or [ was
      // not the start of one
      open = open.filter(block => !/^[$\]]/.test(block.closer))
      pattern.lastIndex = start + token.length - 1
    } else if (/^\\(?:verb|lstinline)(?![a-zA-Z])/.test(token)) {
      pattern.lastIndex = verbEnd(
        doc,
        pattern.lastIndex,
        token.startsWith('\\lstinline')
      )
      if (start < at && at < pattern.lastIndex) result = pattern.lastIndex
    } else if (opened !== -1) {
      const block = open[opened]
      open.length = opened
      if (block.noLogo && block.start < at && at < pattern.lastIndex) {
        result = pattern.lastIndex
      }
      if (block.noLogo && block.start < at && at <= pattern.lastIndex) {
        // the command goes on when another argument follows; \\[2pt] takes no more
        const next =
          token === ']' ? /^[^\S\n]*(?:(?:%[^\n]*)?\n)?[^\S\n]*[[{]/ : /^[[{]/
        const afterLineBreak = /\\\\\*?$/.test(
          doc.slice(Math.max(from, block.start - 3), block.start)
        )
        const argument =
          !afterLineBreak && next.exec(doc.slice(pattern.lastIndex))
        if (argument) {
          at = pattern.lastIndex + argument[0].length
          nextArgument = at - 1
        }
      }
    } else if (closer || token[0] === '$') {
      // braces around the argument of a command, not a group in the text
      const before = doc.slice(Math.max(from, start - 40), start)
      const isArgument =
        start === nextArgument ||
        /(?:\\[a-zA-Z@]+\*?|[\]}])$/.test(before) ||
        (token === '[' && /\\\\\*?$/.test(before)) ||
        // after a space, [ may be text: only options when ]{ ends them
        (token === '[' &&
          /\\[a-zA-Z@]+\*?[^\S\n]*\n?[^\S\n]*$/.test(before) &&
          isOptionsBeforeBrace(doc, start))
      if (token === '[' && !isArgument) continue
      open.push({
        start,
        closer: closer ?? token,
        noLogo: command
          ? (LITERAL.test(name) || NO_LOGO.test(name)) && !holds?.test(name)
          : token !== '{' || isArgument,
      })
      if (command && LITERAL.test(name)) {
        const end = doc.indexOf(closer, start)
        if (end === -1) return start < at ? start : result
        pattern.lastIndex = end
      }
    }
  }
  return result
}

// Whether the `[` at `start` closes with `]{`, allowing escaped characters,
// nested braces and comments, and stopping at a blank line or unmatched bracket
function isOptionsBeforeBrace(doc: string, start: number) {
  let depth = 0
  for (let i = start + 1; i < doc.length; i++) {
    const ch = doc[i]
    if (ch === '\\') {
      i++
    } else if (ch === '%') {
      const newline = doc.indexOf('\n', i + 1)
      if (newline === -1) return false
      i = newline - 1
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      if (depth === 0) return false
      depth--
    } else if (ch === '\n') {
      const next = doc.indexOf('\n', i + 1)
      const rest = doc.slice(i + 1, next === -1 ? doc.length : next)
      if (/^[^\S\n]*$/.test(rest)) return false
    } else if (depth === 0) {
      if (ch === '[') return false
      if (ch === ']') return doc[i + 1] === '{'
    }
  }
  return false
}

// The end of an inline listing whose delimiter is at `pos`
function verbEnd(doc: string, pos: number, isListing: boolean) {
  const newline = doc.indexOf('\n', pos)
  const lineEnd = newline === -1 ? doc.length : newline
  if (isListing && doc[pos] === '{') {
    let depth = 1
    for (let i = pos + 1; i < lineEnd; i++) {
      if (doc[i] === '\\') i++
      else if (doc[i] === '{') depth++
      else if (doc[i] === '}' && --depth === 0) return i + 1
    }
    return lineEnd
  }
  const end = doc.indexOf(doc[pos], pos + 1)
  if (end !== -1 && (newline === -1 || end < newline)) return end + 1
  return newline === -1 ? doc.length : newline + 1
}

/** Where the first \end{document} outside comments and literal text starts, or -1 */
export function documentEnd(doc: string, from: number) {
  const pattern =
    /%|\\(?:begin\s*\{([^{}\n]*)\}|(?:verb\*?|lstinline(?:\[[^\]\n]*\])?)(?=[^a-zA-Z\s])|end\s*\{document\})/g
  pattern.lastIndex = from
  for (let match; (match = pattern.exec(doc)); ) {
    const lineStart = doc.lastIndexOf('\n', match.index - 1) + 1
    const before = doc.slice(lineStart, match.index)
    // A token after an odd run of backslashes is escaped.
    if (/(^|[^\\])\\(\\\\)*$/.test(before)) {
      continue
    }
    if (match[0] === '%') {
      const newline = doc.indexOf('\n', pattern.lastIndex)
      pattern.lastIndex = newline === -1 ? doc.length : newline + 1
    } else if (match[1] !== undefined) {
      if (!LITERAL.test(match[1])) continue
      const closing = `\\end{${match[1]}}`
      const end = doc.indexOf(closing, pattern.lastIndex)
      if (end === -1) return -1
      pattern.lastIndex = end + closing.length
    } else if (!match[0].startsWith('\\end')) {
      pattern.lastIndex = verbEnd(
        doc,
        pattern.lastIndex,
        match[0].startsWith('\\lstinline')
      )
    } else {
      return match.index
    }
  }
  return -1
}

/** Whether `at` lies inside a literal environment (outside comments) */
export function inLiteralBlock(doc: string, at: number) {
  const pattern =
    /%|\\begin\s*\{([^{}\n]*)\}|\\(?:verb\*?|lstinline(?:\[[^\]\n]*\])?(?!\[))(?=[^a-zA-Z\s])|\\[^]/g
  for (let match; (match = pattern.exec(doc)) && match.index < at; ) {
    if (match[0] === '%') {
      const newline = doc.indexOf('\n', pattern.lastIndex)
      pattern.lastIndex = newline === -1 ? doc.length : newline + 1
    } else if (match[1] !== undefined) {
      if (!LITERAL.test(match[1])) continue
      const closing = `\\end{${match[1]}}`
      const end = doc.indexOf(closing, pattern.lastIndex)
      if (end === -1 || at < end + closing.length) return true
      pattern.lastIndex = end + closing.length
    } else if (match[0].length > 2) {
      pattern.lastIndex = verbEnd(
        doc,
        pattern.lastIndex,
        match[0].startsWith('\\lstinline')
      )
    }
  }
  return false
}
