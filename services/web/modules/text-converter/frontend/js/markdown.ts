import { Align, Block, Inline, Item } from './model'
import { looksLikeMath, parseInline, References } from './markdown-inline'

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`]*)$/
const HEADING = /^ {0,3}(#{1,6})(?:\s+|$)(.*?)(?:\s+#+)?\s*$/
const RULE = /^ {0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const MARKER = /^(\s*)(?:([-*+•▪◦‣●○])|(\d{1,4}|[a-z])([.)]))(\s+|$)/
const QUOTE = /^ {0,3}>\s?/
const MATH_ENV =
  /^\s*\\begin\{((?:equation|align|gather|multline|alignat|flalign|eqnarray|displaymath)\*?)\}/
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/

const indentOf = (line: string) => /^ */.exec(line)![0].length
const isBlank = (line: string | undefined) => line === undefined || !line.trim()

/** A list marker, unless it is a word such as "a." in the middle of a text */
function marker(line: string) {
  const match = MARKER.exec(line)
  if (!match || RULE.test(line)) return null
  const [whole, indent, bullet, number, , space] = match
  // "e.g" and a sentence that starts with one letter are not lists
  if (number && /[a-z]/.test(number) && !/^[a-e]$/.test(number)) return null
  return {
    indent: indent.length,
    isNumbered: !bullet,
    number: number && /\d/.test(number) ? Number(number) : 1,
    content: whole.length - Math.max(0, space.length - 1),
    text: line.slice(whole.length),
  }
}

const isTableStart = (line: string, next: string | undefined) =>
  line.includes('|') &&
  next !== undefined &&
  next.includes('-') &&
  DIVIDER.test(next) &&
  (next.includes('|') || next.includes(':')) &&
  cells(line).length === cells(next).length

/** A formula in a cell, with | only in pairs: $|x|$ */
const isCellMath = (part: string) =>
  /[\\^_=]/.test(part) ||
  (part.split('|').length % 2 === 1 && !/ \| /.test(part))

/** The cells of a row. A | in a formula or in code does not end a cell. */
export function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, '')
  const result: string[] = []
  let cell = ''
  let i = 0
  const skipTo = (close: string) => {
    const end = row.indexOf(close, i + close.length)
    if (end === -1) return false
    cell += row.slice(i, end + close.length)
    i = end + close.length
    return true
  }
  while (i < row.length) {
    const char = row[i]
    if (char === '\\' && row[i + 1] === '|') {
      cell += '|'
      i += 2
    } else if (char === '\\' && row[i + 1] === '(') {
      const end = row.indexOf('\\)', i)
      const stop = end === -1 ? i + 2 : end + 2
      cell += row.slice(i, stop)
      i = stop
    } else if (char === '\\') {
      cell += row.slice(i, i + 2)
      i += 2
    } else if (char === '`' && skipTo('`')) {
      continue
    } else if (
      char === '$' &&
      /^\$[^$\s][^$]*\$(?!\d)/.test(row.slice(i)) &&
      isCellMath(row.slice(i, row.indexOf('$', i + 1) + 1))
    ) {
      skipTo('$')
    } else if (char === '|') {
      result.push(cell.trim())
      cell = ''
      i++
    } else {
      cell += char
      i++
    }
  }
  if (cell.trim() || !/\|\s*$/.test(row)) result.push(cell.trim())
  return result
}

const alignOf = (cell: string): Align =>
  /^:-*:$/.test(cell) ? 'c' : /-:$/.test(cell) ? 'r' : 'l'

class Parser {
  constructor(private references: References) {}

  inline(text: string): Inline[] {
    return parseInline(text.trim(), this.references)
  }

  blocks(lines: string[], depth = 0): Block[] {
    const result: Block[] = []
    const noEnvEnd = new Set<string>()
    let i = 0
    let paragraph: string[] = []
    const flush = () => {
      const text = paragraph.join('\n').trim()
      paragraph = []
      if (!text) return
      const lone = this.loneFormula(text)
      result.push({
        type: 'paragraph',
        children: lone ? [lone] : this.inline(text),
      })
    }
    const math = (tex: string, source: string) => {
      flush()
      result.push({
        type: 'paragraph',
        children: [{ type: 'math', tex: tex.trim(), isBlock: true, source }],
      })
    }

    while (i < lines.length) {
      const line = lines[i]
      if (isBlank(line)) {
        flush()
        i++
        continue
      }

      const fence = FENCE.exec(line)
      if (fence) {
        flush()
        const [, indent, marks, info] = fence
        const code: string[] = []
        const close = new RegExp(`^\\s*${marks[0]}{${marks.length},}\\s*$`)
        for (i++; i < lines.length && !close.test(lines[i]); i++) {
          code.push(lines[i].replace(new RegExp(`^ {0,${indent.length}}`), ''))
        }
        i++
        const language = info
          .trim()
          .split(/[\s{,]/)[0]
          .toLowerCase()
        const text = code.join('\n')
        if (language === 'math') math(text, text)
        else if (text.trim()) result.push({ type: 'code', text, language })
        continue
      }

      // a formula on lines of its own
      const trimmed = line.trim()
      const opens = /^(\$\$|\\\\\[|\\\[)/.exec(trimmed)?.[1]
      if (opens) {
        const closes = opens === '$$' ? '$$' : opens.replace('[', ']')
        const end = this.until(lines, i, closes, trimmed.slice(opens.length))
        if (end && (opens === '$$' || looksLikeMath(end.tex))) {
          if (!end.rest.trim()) {
            math(end.tex, `${opens}${end.tex}${closes}`)
            i = end.next
            continue
          }
          // text behind it: read together with the paragraph
          if (end.next > i + 1) {
            paragraph.push(
              `${opens}${end.tex.replace(/\n/g, ' ')}${closes}${end.rest}`
            )
            i = end.next
            continue
          }
        }
      }
      const env = MATH_ENV.exec(line)
      if (env && !noEnvEnd.has(env[1])) {
        const closing = `\\end{${env[1]}}`
        let end = i
        while (end < lines.length && !lines[end].includes(closing)) end++
        if (end < lines.length) {
          const all = lines.slice(i, end + 1).join('\n')
          const stop = all.indexOf(closing) + closing.length
          math(all.slice(0, stop), all.slice(0, stop))
          lines[end] = all.slice(stop)
          i = isBlank(lines[end]) ? end + 1 : end
          continue
        }
        noEnvEnd.add(env[1])
      }
      // [ and ] alone on their lines: a copied formula without its backslashes
      if (trimmed === '[') {
        let end = i + 1
        while (
          end < lines.length &&
          end < i + 40 &&
          lines[end].trim() !== ']' &&
          lines[end].trim() !== '['
        )
          end++
        const tex = lines.slice(i + 1, end).join('\n')
        if (lines[end]?.trim() === ']' && tex.trim() && looksLikeMath(tex)) {
          math(tex, `[${tex}]`)
          i = end + 1
          continue
        }
      }
      if (
        /^\[\s.*\s\]$/.test(trimmed) &&
        /\\[a-zA-Z]|[\^_=]/.test(trimmed) &&
        !/^\[\s?[xX ]?\s?\]/.test(trimmed)
      ) {
        math(trimmed.slice(1, -1), trimmed)
        i++
        continue
      }

      const heading = HEADING.exec(line)
      if (heading) {
        flush()
        const children = this.inline(heading[2])
        if (children.length > 0) {
          result.push({ type: 'heading', level: heading[1].length, children })
        }
        i++
        continue
      }
      if (
        paragraph.length > 0 &&
        /^ {0,3}(?:=+|-+)\s*$/.test(line) &&
        (trimmed.length > 2 || trimmed[0] === '=')
      ) {
        const text = paragraph.join(' ')
        paragraph = []
        result.push({
          type: 'heading',
          level: trimmed[0] === '=' ? 1 : 2,
          children: this.inline(text),
        })
        i++
        continue
      }
      if (RULE.test(line)) {
        flush()
        result.push({ type: 'rule' })
        i++
        continue
      }

      if (QUOTE.test(line) && depth < 20) {
        flush()
        const quoted: string[] = []
        while (
          i < lines.length &&
          !isBlank(lines[i]) &&
          (QUOTE.test(lines[i]) ||
            (!marker(lines[i]) &&
              !FENCE.test(lines[i]) &&
              !HEADING.test(lines[i])))
        ) {
          quoted.push(lines[i].replace(QUOTE, ''))
          i++
        }
        // the title of a call out of note programs
        quoted[0] = quoted[0].replace(
          /^\[!(\w+)\][-+]?\s*(.*)$/,
          (_, kind: string, title: string) =>
            `**${title || kind[0].toUpperCase() + kind.slice(1).toLowerCase()}**\n`
        )
        const blocks = this.blocks(
          quoted.flatMap(text => text.split('\n')),
          depth + 1
        )
        if (blocks.length > 0) result.push({ type: 'quote', blocks })
        continue
      }

      if (isTableStart(line, lines[i + 1])) {
        flush()
        const header = cells(line)
        const align = cells(lines[i + 1]).map(alignOf)
        const rows: string[][] = []
        for (
          i += 2;
          i < lines.length && !isBlank(lines[i]) && lines[i].includes('|');
          i++
        ) {
          rows.push(cells(lines[i]))
        }
        const width = align.length
        const fit = (row: string[]) =>
          Array.from({ length: width }, (_, n) =>
            this.inline(
              (n === width - 1 ? row.slice(n).join(' | ') : row[n]) ?? ''
            )
          )
        result.push({
          type: 'table',
          align,
          header: header.some(Boolean) ? fit(header) : null,
          rows: rows.map(fit),
        })
        continue
      }

      const item = marker(line)
      // a number in the middle of a paragraph does not start a list
      if (
        item &&
        depth < 20 &&
        (paragraph.length === 0 || !item.isNumbered || item.number === 1)
      ) {
        flush()
        const list = this.list(lines, i, depth)
        result.push(list.block)
        i = list.next
        continue
      }

      if (/^ {4}/.test(line) && paragraph.length === 0) {
        const code: string[] = []
        while (
          i < lines.length &&
          (/^ {4}/.test(lines[i]) || isBlank(lines[i]))
        ) {
          code.push(lines[i].slice(4))
          i++
        }
        const text = code.join('\n').replace(/\s+$/, '')
        // text that is only moved to the right is not code
        if (/[{}();=<>]|^\s*(?:def|import|for|if|return)\b/m.test(text)) {
          result.push({ type: 'code', text, language: '' })
        } else {
          result.push(
            ...this.blocks(
              code.map(text => text.trimStart()),
              depth + 1
            )
          )
        }
        continue
      }

      paragraph.push(line.replace(/^\s+/, ''))
      i++
    }
    flush()
    return result
  }

  /** A line that is a formula without any signs around it */
  private loneFormula(text: string): Inline | null {
    if (
      !/\\[a-zA-Z]+\s*[{_^]|\\[a-zA-Z]+/.test(text) ||
      /[$`]|\\[()[\]]/.test(text)
    )
      return null
    const rest = text.replace(
      /\\(?:text|mathrm|operatorname)\{[^{}]*\}|\\[a-zA-Z]+/g,
      ' '
    )
    if (/[a-zA-Z]{3,}/.test(rest) || !/[=^_{]/.test(text)) return null
    return { type: 'math', tex: text, isBlock: true, source: text }
  }

  /** The text up to a closing sign, which may be many lines away */
  private until(lines: string[], from: number, closes: string, first: string) {
    let tex = ''
    for (let i = from; i < lines.length && i < from + 200; i++) {
      const line = i === from ? first : lines[i]
      const at = line.indexOf(closes)
      if (at !== -1) {
        return {
          tex: tex + line.slice(0, at),
          rest: line.slice(at + closes.length),
          next: i + 1,
        }
      }
      tex += `${line}\n`
    }
    return null
  }

  private list(
    lines: string[],
    from: number,
    depth: number
  ): { block: Block; next: number } {
    const first = marker(lines[from])!
    const items: Item[] = []
    let i = from
    while (i < lines.length) {
      const item = marker(lines[i])
      if (
        !item ||
        item.isNumbered !== first.isNumbered ||
        Math.abs(item.indent - first.indent) > 1
      )
        break
      const body = [item.text]
      i++
      // what is moved to the right belongs to the item; many write less than
      // the width of the marker
      const inside = item.indent + 2
      while (i < lines.length) {
        const line = lines[i]
        if (isBlank(line)) {
          let next = i
          while (next < lines.length && isBlank(lines[next])) next++
          if (next >= lines.length || indentOf(lines[next]) < inside) break
          body.push('')
          i++
          continue
        }
        const indent = indentOf(line)
        if (indent >= inside) {
          body.push(line.slice(Math.min(indent, item.content)))
          // code keeps its own indentation
          const fence = FENCE.exec(line.slice(Math.min(indent, item.content)))
          if (fence) {
            const shift = Math.min(indent, item.content)
            for (i++; i < lines.length; i++) {
              const code = lines[i].slice(Math.min(indentOf(lines[i]), shift))
              body.push(code)
              if (
                new RegExp(
                  `^\\s*${fence[2][0]}{${fence[2].length},}\\s*$`
                ).test(code)
              )
                break
            }
          }
          i++
          continue
        }
        if (
          marker(line) ||
          HEADING.test(line) ||
          FENCE.test(line) ||
          RULE.test(line) ||
          QUOTE.test(line) ||
          isTableStart(line, lines[i + 1]) ||
          /^\s*(?:\$\$|\\\[|\[$)/.test(line) ||
          isBlank(lines[i - 1])
        )
          break
        // a line that goes on with the sentence
        body.push(line.trimStart())
        i++
      }
      let done: boolean | undefined
      body[0] = body[0].replace(/^\[([ xX])\]\s+/, (_, mark: string) => {
        done = mark !== ' '
        return ''
      })
      items.push({ blocks: this.blocks(body, depth + 1), done })
      // an empty line between two items
      let next = i
      while (next < lines.length && isBlank(lines[next])) next++
      const following = next < lines.length ? marker(lines[next]) : null
      if (
        following &&
        following.isNumbered === first.isNumbered &&
        Math.abs(following.indent - first.indent) <= 1 &&
        (!first.isNumbered || following.number !== 1)
      ) {
        i = next
      } else if (next > i) {
        break
      }
    }
    return {
      block: {
        type: 'list',
        isNumbered: first.isNumbered,
        start: first.number,
        items,
      },
      next: Math.max(i, from + 1),
    }
  }
}

/** What chats add for their own pages: [12†source] and the like */
const CHAT_MARKS =
  /【[^】\n]{1,60}】|\ue200[^\ue201]{0,200}\ue201|[\ue000-\uf8ff]/g

/** Notes and addresses that nothing in the text points to, as paragraphs */
function leftOver(
  parser: Parser,
  { links, footnotes, used }: References
): Block[] {
  const blocks: Block[] = []
  const add = (name: string, children: Inline[]) =>
    blocks.push({
      type: 'paragraph',
      children: [{ type: 'text', text: `[${name}] ` }, ...children],
    })
  for (const [name, href] of links) {
    // [//]: # (words) is how people hide a remark
    if (used.has(name) || href === '#') continue
    add(name, [
      { type: 'link', href, children: [{ type: 'text', text: href }] },
    ])
  }
  for (const [name, body] of footnotes) {
    if (!used.has(`^${name}`) && body.trim()) add(name, parser.inline(body))
  }
  return blocks
}

export function parseMarkdown(source: string): {
  blocks: Block[]
  cut: number
  /** Lines such as "author: Asha" between two --- at the top */
  settings: string[]
} {
  let text = source.replace(/\r\n?/g, '\n')
  const cut = text.match(CHAT_MARKS)?.length ?? 0
  text = text.replace(CHAT_MARKS, '')
  // settings at the top of a note
  const settings: string[] = []
  text = text.replace(
    /^---\n((?:[\w-]+:.*\n|\s+.*\n|- .*\n)+)---\n/,
    (_, lines: string) => {
      settings.push(...lines.split('\n').filter(line => line.trim()))
      return ''
    }
  )

  const references: References = {
    links: new Map(),
    footnotes: new Map(),
    used: new Set(),
  }
  const lines: string[] = []
  let fence: string | null = null
  let isComment = false
  const all = text
    .split('\n')
    .map(line => line.replace(/^[ \t]+/, space => space.replace(/\t/g, '    ')))
  for (let i = 0; i < all.length; i++) {
    const line = all[i]
    const mark = FENCE.exec(line.trimStart())?.[2]
    if (fence !== null) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length)
        fence = null
      lines.push(line)
      continue
    }
    if (mark) fence = mark
    if (isComment || (/^\s*<!--/.test(line) && !line.includes('-->'))) {
      isComment = !line.includes('-->')
      continue
    }
    const footnote = /^ {0,3}\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line)
    if (footnote) {
      let body = footnote[2]
      while (i + 1 < all.length && /^ {2,}\S/.test(all[i + 1]))
        body += ` ${all[++i].trim()}`
      references.footnotes.set(footnote[1], body)
      continue
    }
    const link =
      /^ {0,3}\[([^\]^][^\]]*)\]:\s*<?(\S+?)>?(?:\s+["'(].*["')])?\s*$/.exec(
        line
      )
    if (link && /[./#]/.test(link[2])) {
      references.links.set(link[1].toLowerCase().trim(), link[2])
      continue
    }
    lines.push(line)
  }
  const parser = new Parser(references)
  const blocks = parser.blocks(lines)
  return { blocks: [...blocks, ...leftOver(parser, references)], cut, settings }
}
