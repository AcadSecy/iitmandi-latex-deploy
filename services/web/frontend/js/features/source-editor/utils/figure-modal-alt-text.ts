/**
 * Alt text for figures: the graphicx `alt` key, \includegraphics[alt={...}],
 * which LaTeX uses as the figure's alternative text in a tagged PDF.
 *
 * The text is written on one line and wrapped in braces, so that commas and
 * `=` stay inside the value. `%`, `#` and `$` are escaped, so that they can't
 * start a comment, a macro parameter or math. LaTeX would accept `[` and `]`
 * inside the braces, but the editor's parser ends the option list at a `]`,
 * so they are written as \lbrack{} and \rbrack{} (which LaTeX defines as `[`
 * and `]`). Backslashes and balanced braces are kept as they are, so a little
 * LaTeX in the text (\LaTeX, \%) still works.
 */

const ESCAPES: Record<string, string> = {
  '%': '\\%',
  '#': '\\#',
  $: '\\$',
  '[': '\\lbrack{}',
  ']': '\\rbrack{}',
}

export type AltTextProblem = 'unbalanced-braces' | 'trailing-backslash'

/** The text on one line: a blank line inside the option would end it */
export function normalizeAltText(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

/** Why the text can't be used as it is, or null if it can */
export function altTextProblem(text: string): AltTextProblem | null {
  const normalized = normalizeAltText(text)
  let depth = 0
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    if (ch === '\\') {
      if (i === normalized.length - 1) {
        // it would escape the closing brace of alt={...}
        return 'trailing-backslash'
      }
      i++ // \{, \} and \\ are not braces
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth < 0) {
        return 'unbalanced-braces'
      }
    }
  }
  return depth === 0 ? null : 'unbalanced-braces'
}

/** The text as it goes between the braces of alt={...} */
export function escapeAltText(text: string) {
  const normalized = normalizeAltText(text)
  let result = ''
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    if (ch === '\\' && i + 1 < normalized.length) {
      // already escaped (\%, \#) or a command: keep the pair as it is
      result += ch + normalized[i + 1]
      i++
    } else if (ch in ESCAPES) {
      result += ESCAPES[ch]
    } else {
      result += ch
    }
  }
  return result
}

/** The text to show for the value of an alt key in the document */
export function unescapeAltText(value: string) {
  let result = ''
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (ch === '\\' && i + 1 < value.length) {
      const bracket = value
        .slice(i)
        .match(/^\\([lr])brack(?:\{\}|(?![a-zA-Z@]) ?)/)
      if (bracket) {
        result += bracket[1] === 'l' ? '[' : ']'
        i += bracket[0].length - 1
        continue
      }
      const next = value[i + 1]
      result += '%#$&'.includes(next) ? next : ch + next
      i++
    } else {
      result += ch
    }
  }
  return result
}

/**
 * The key=value entries of an optional argument, split at the commas that are
 * outside braces, each with its spacing. Null if the braces don't balance.
 */
export function splitGraphicsOptions(content: string): string[] | null {
  const entries: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]
    if (ch === '\\') {
      i++
    } else if (ch === '%') {
      // a comment runs to the end of the line
      const newline = content.indexOf('\n', i)
      i = newline === -1 ? content.length : newline
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth < 0) {
        return null
      }
    } else if (ch === ',' && depth === 0) {
      entries.push(content.slice(start, i))
      start = i + 1
    }
  }
  if (depth !== 0) {
    return null
  }
  entries.push(content.slice(start))
  return entries
}

/** Whether the text is one group: a brace and the brace that closes it */
function isOneGroup(text: string) {
  if (!text.startsWith('{')) {
    return false
  }
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\\') {
      i++
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) {
        return i === text.length - 1
      }
    }
  }
  return false
}

/** The value of an `alt` entry, or null if the entry has another key */
function altValue(entry: string): string | null {
  const match = entry.match(/^\s*alt\s*(?:=([\s\S]*))?$/)
  if (!match) {
    return null
  }
  const value = (match[1] ?? '').trim()
  // like keyval, take off one pair of braces around the whole value
  return isOneGroup(value) ? value.slice(1, -1).trim() : value
}

/**
 * The alt text of an optional argument (undefined if it has no alt key) and
 * the argument without the alt entry. Without an alt key, `rest` is exactly
 * the content that was passed in.
 */
export function extractAltOption(content: string): {
  altText: string | undefined
  rest: string
} {
  const entries = splitGraphicsOptions(content)
  if (!entries) {
    return { altText: undefined, rest: content }
  }
  let altText: string | undefined
  const others: string[] = []
  for (const entry of entries) {
    const value = altValue(entry)
    if (value === null) {
      others.push(entry)
    } else {
      // as with keyval, the last one wins
      altText = unescapeAltText(value)
    }
  }
  if (altText === undefined) {
    return { altText: undefined, rest: content }
  }
  return { altText, rest: others.join(',').trim() }
}

/**
 * The optional argument with the alt text added at the end. With empty alt
 * text, the options are returned unchanged.
 */
export function withAltOption(options: string, altText: string) {
  // an & would end the cell of a table that the picture stands in
  const escaped = escapeAltText(altText).replace(/\\[\s\S]|&/g, match =>
    match === '&' ? '\\&' : match
  )
  if (!escaped) {
    return options
  }
  const alt = `alt={${escaped}}`
  return options ? `${options}, ${alt}` : alt
}
