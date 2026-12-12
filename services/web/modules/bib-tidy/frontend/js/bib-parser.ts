/**
 * A strict BibTeX parser for the "Tidy .bib file" command.
 *
 * Unlike the editor's error-tolerant grammar, this parser refuses anything it
 * does not fully understand: the tidy rewrites the whole file, so a guess
 * could lose data. Every failure is a BibParseError that names a line.
 *
 * It keeps everything it reads:
 * - entries, with their fields, values and any `%` comment lines inside them;
 * - `@string`, `@preamble` and `@comment` blocks, verbatim;
 * - free text between blocks (usually `%` comments), verbatim.
 */

export class BibParseError extends Error {
  readonly line: number
  readonly reason: string

  constructor(line: number, reason: string) {
    super(`Line ${line}: ${reason}`)
    this.name = 'BibParseError'
    this.line = line
    this.reason = reason
  }
}

export type BibValuePart =
  | { type: 'braced'; text: string } // the text between the outer braces
  | { type: 'quoted'; text: string } // the text between the quotes
  | { type: 'number'; text: string }
  | { type: 'macro'; text: string } // a bare name: @string or month macro

export type BibField = {
  name: string // as written
  value: BibValuePart[] // parts joined with `#`
  comments: string[] // `%` lines inside the entry, before this field
  lineComment?: string // a `%` comment after the value, on the same line
}

export type BibEntry = {
  kind: 'entry'
  type: string // as written, e.g. "Article"
  key: string
  fields: BibField[]
  trailingComments: string[] // `%` lines after the last field
  line: number
}

export type BibRawBlock = {
  kind: 'string' | 'preamble' | 'comment' | 'text'
  text: string // the source, verbatim
  line: number
}

export type BibBlock = BibEntry | BibRawBlock

// BibTeX's own rule: a name is any run of printable characters except these
const NOT_IN_NAME = new Set([...'"#%\'(),={}'])
// keys may hold `:`, `-`, `_`, `/`, `'`, `#`… but not delimiters
const NOT_IN_KEY = new Set([...'",%(){}='])

const isSpace = (c: string) => /\s/.test(c)
const isDigit = (c: string) => c >= '0' && c <= '9'
const isNameChar = (c: string) => !isSpace(c) && !NOT_IN_NAME.has(c)
const isKeyChar = (c: string) => !isSpace(c) && !NOT_IN_KEY.has(c)

type Context = { entry: string; field?: string }

function describe(context: Context) {
  return context.field
    ? `field "${context.field}" of ${context.entry}`
    : context.entry
}

class Parser {
  private pos = 0
  // a cursor for line numbers, as most lookups move forward
  private linePos = 0
  private lineNumber = 1

  constructor(private readonly src: string) {}

  lineAt(offset: number) {
    if (offset < this.linePos) {
      this.linePos = 0
      this.lineNumber = 1
    }
    while (this.linePos < offset) {
      if (this.src[this.linePos] === '\n') this.lineNumber++
      this.linePos++
    }
    return this.lineNumber
  }

  fail(offset: number, reason: string): never {
    throw new BibParseError(this.lineAt(offset), reason)
  }

  parse(): BibBlock[] {
    const { src } = this
    const blocks: BibBlock[] = []
    let textStart = 0

    const flushText = (end: number) => {
      const text = src.slice(textStart, end)
      if (/\S/.test(text)) {
        blocks.push({ kind: 'text', text, line: this.lineAt(textStart) })
      }
    }

    while (this.pos < src.length) {
      const c = src[this.pos]
      if (c === '%') {
        // a comment line: an `@` in it does not start an entry
        this.pos = this.endOfLine(this.pos)
      } else if (c === '@') {
        flushText(this.pos)
        blocks.push(this.parseBlock())
        textStart = this.pos
      } else if (c === '{' || c === '}') {
        // free text is ignored by BibTeX, so a brace here is almost always a
        // brace too many in the entry above, and the rest of it would be lost
        this.fail(
          this.pos,
          `"${c}" outside an entry: the braces of the entry above are probably unbalanced`
        )
      } else {
        this.pos++
      }
    }
    flushText(this.pos)
    return blocks
  }

  private endOfLine(from: number) {
    const end = this.src.indexOf('\n', from)
    return end === -1 ? this.src.length : end
  }

  private readComment() {
    const end = this.endOfLine(this.pos)
    const comment = this.src.slice(this.pos, end).trimEnd()
    this.pos = end
    return comment
  }

  // skips white space, collecting any `%` comments
  private skipSpace(comments?: string[]) {
    const { src } = this
    while (this.pos < src.length) {
      const c = src[this.pos]
      if (isSpace(c)) {
        this.pos++
      } else if (c === '%' && comments) {
        comments.push(this.readComment())
      } else {
        break
      }
    }
  }

  private skipLineSpace(from: number) {
    let pos = from
    while (this.src[pos] === ' ' || this.src[pos] === '\t') pos++
    return pos
  }

  private readWhile(test: (c: string) => boolean) {
    const start = this.pos
    while (this.pos < this.src.length && test(this.src[this.pos])) this.pos++
    return this.src.slice(start, this.pos)
  }

  private parseBlock(): BibBlock {
    const { src } = this
    const start = this.pos
    const line = this.lineAt(start)
    this.pos++ // @
    this.skipSpace()
    const type = this.readWhile(isNameChar)
    if (!type || isDigit(type[0])) {
      this.fail(start, 'expected an entry type such as "article" after "@"')
    }
    this.skipSpace()
    const lowerType = type.toLowerCase()
    const open = src[this.pos]

    if (open !== '{' && open !== '(') {
      if (lowerType === 'comment') {
        // BibTeX skips the word "@comment": the rest of the line is free text
        this.pos = this.endOfLine(this.pos)
        return { kind: 'comment', text: src.slice(start, this.pos), line }
      }
      this.fail(
        this.pos < src.length ? this.pos : start,
        `expected "{" or "(" after "@${type}"`
      )
    }
    const close = open === '{' ? '}' : ')'
    this.pos++

    if (lowerType === 'comment') {
      this.skipBalanced(start, type, close)
      return { kind: 'comment', text: src.slice(start, this.pos), line }
    }
    if (lowerType === 'preamble') {
      const context = { entry: `"@${type}"` }
      this.skipSpace()
      this.parseValue(context)
      this.skipSpace()
      this.expectClose(start, close, context)
      return { kind: 'preamble', text: src.slice(start, this.pos), line }
    }
    if (lowerType === 'string') {
      const context = { entry: `"@${type}"` }
      this.skipSpace()
      const name = this.readWhile(isNameChar)
      if (!name || isDigit(name[0])) {
        this.fail(this.pos, `expected a name in "@${type}"`)
      }
      this.skipSpace()
      if (src[this.pos] !== '=') {
        this.fail(this.pos, `expected "=" after "${name}" in "@${type}"`)
      }
      this.pos++
      this.skipSpace()
      this.parseValue({ ...context, field: name })
      this.skipSpace()
      if (src[this.pos] === ',') {
        this.pos++
        this.skipSpace()
      }
      this.expectClose(start, close, context)
      return { kind: 'string', text: src.slice(start, this.pos), line }
    }
    return this.parseEntry(start, line, type, close)
  }

  // @comment{…}: any text with balanced braces
  private skipBalanced(start: number, type: string, close: string) {
    const { src } = this
    const opened: number[] = []
    while (this.pos < src.length) {
      const c = src[this.pos]
      if (c === '{') {
        opened.push(this.pos)
      } else if (c === '}') {
        if (opened.length === 0) {
          if (close === '}') {
            this.pos++
            return
          }
          this.fail(this.pos, `unbalanced braces in "@${type}": "}" too many`)
        }
        opened.pop()
      } else if (c === close && opened.length === 0) {
        this.pos++
        return
      }
      this.pos++
    }
    this.fail(
      opened.length ? opened[0] : start,
      `unbalanced braces: "@${type}" is never closed`
    )
  }

  private expectClose(start: number, close: string, context: Context) {
    if (this.src[this.pos] === close) {
      this.pos++
      return
    }
    if (this.pos >= this.src.length || this.src[this.pos] === '@') {
      this.fail(start, `${context.entry} is missing its closing "${close}"`)
    }
    this.fail(
      this.pos,
      `expected "${close}" to end ${context.entry}, found "${this.src[this.pos]}"`
    )
  }

  private parseEntry(
    start: number,
    line: number,
    type: string,
    close: string
  ): BibEntry {
    const { src } = this
    const pending: string[] = []
    this.skipSpace(pending)
    const key = this.readWhile(isKeyChar)
    if (!key) {
      const open = close === '}' ? '{' : '('
      this.fail(this.pos, `missing citation key after "@${type}${open}"`)
    }
    const entryName = `entry "${key}"`
    const fields: BibField[] = []
    let sawComma = false
    this.skipSpace(pending)

    for (;;) {
      if (this.pos >= src.length || src[this.pos] === '@') {
        this.fail(start, `${entryName} is missing its closing "${close}"`)
      }
      const c = src[this.pos]
      if (c === close) {
        this.pos++
        break
      }
      if (c === ',') {
        if (sawComma) this.fail(this.pos, `two commas in a row in ${entryName}`)
        sawComma = true
        this.pos++
        this.skipSpace(pending)
        continue
      }
      if (!sawComma) {
        this.fail(
          this.pos,
          fields.length
            ? `expected "," or "${close}" after field "${fields[fields.length - 1].name}" of ${entryName}, found "${c}"`
            : `expected "," or "${close}" after the key of ${entryName}, found "${c}"`
        )
      }
      const field = this.parseField(entryName, pending)
      fields.push(field)
      sawComma = false

      // keep a comment that follows the value (and its comma) on its line
      let pos = this.skipLineSpace(this.pos)
      if (src[pos] === ',') {
        sawComma = true
        pos = this.skipLineSpace(pos + 1)
        this.pos = pos
      }
      if (src[pos] === '%') {
        this.pos = pos
        field.lineComment = this.readComment()
      }
      this.skipSpace(pending)
    }

    return {
      kind: 'entry',
      type,
      key,
      fields,
      trailingComments: pending.splice(0),
      line,
    }
  }

  private parseField(entryName: string, pending: string[]): BibField {
    const { src } = this
    const name = this.readWhile(isNameChar)
    if (!name) {
      this.fail(
        this.pos,
        `expected a field name in ${entryName}, found "${src[this.pos]}"`
      )
    }
    const context = { entry: entryName, field: name }
    this.skipSpace(pending)
    if (src[this.pos] !== '=') {
      this.fail(
        this.pos < src.length ? this.pos : this.pos - 1,
        `expected "=" after field "${name}" of ${entryName}`
      )
    }
    this.pos++
    this.skipSpace(pending)
    const value = this.parseValue(context, pending)
    return { name, value, comments: pending.splice(0) }
  }

  private parseValue(context: Context, pending?: string[]): BibValuePart[] {
    const { src } = this
    const parts: BibValuePart[] = []
    for (;;) {
      const c = src[this.pos]
      if (c === '{') {
        parts.push({ type: 'braced', text: this.readBraced(context) })
      } else if (c === '"') {
        parts.push({ type: 'quoted', text: this.readQuoted(context) })
      } else if (c !== undefined && isNameChar(c)) {
        const tokenStart = this.pos
        const token = this.readWhile(isNameChar)
        if (isDigit(token[0])) {
          if (!/^\d+$/.test(token)) {
            this.fail(
              tokenStart,
              `"${token}" in ${describe(context)} must be in braces`
            )
          }
          parts.push({ type: 'number', text: token })
        } else {
          parts.push({ type: 'macro', text: token })
        }
      } else {
        this.fail(
          this.pos < src.length ? this.pos : src.length - 1,
          `expected a value for ${describe(context)}`
        )
      }
      // look past white space for a `#`, but leave it if there is none
      const before = this.pos
      const comments: string[] = []
      this.skipSpace(pending ? comments : undefined)
      if (src[this.pos] === '#') {
        this.pos++
        pending?.push(...comments)
        this.skipSpace(pending)
      } else {
        this.pos = before
        return parts
      }
    }
  }

  private readBraced(context: Context) {
    const { src } = this
    const open = this.pos
    let depth = 0
    for (; this.pos < src.length; this.pos++) {
      const c = src[this.pos]
      if (c === '{') {
        depth++
      } else if (c === '}') {
        depth--
        if (depth === 0) {
          this.pos++
          return src.slice(open + 1, this.pos - 1)
        }
      }
    }
    this.fail(
      open,
      `unbalanced braces: the "{" that starts ${describe(context)} is never closed`
    )
  }

  private readQuoted(context: Context) {
    const { src } = this
    const open = this.pos
    let depth = 0
    for (this.pos++; this.pos < src.length; this.pos++) {
      const c = src[this.pos]
      if (c === '{') {
        depth++
      } else if (c === '}') {
        if (depth === 0) {
          this.fail(
            this.pos,
            `unbalanced braces: "}" too many in ${describe(context)}`
          )
        }
        depth--
      } else if (c === '"' && depth === 0) {
        this.pos++
        return src.slice(open + 1, this.pos - 1)
      }
    }
    this.fail(
      open,
      depth > 0
        ? `unbalanced braces: a "{" in ${describe(context)} is never closed`
        : `the quote that starts ${describe(context)} is never closed`
    )
  }
}

/**
 * Parses a .bib file into its blocks, in source order. Throws a
 * BibParseError, naming the line, if any part of it cannot be read.
 */
export function parseBib(src: string): BibBlock[] {
  return new Parser(src).parse()
}
