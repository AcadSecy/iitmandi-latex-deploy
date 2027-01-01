import { writeOutUnits } from '@/features/mathjax/siunitx'
import type { Card, Notes } from './cards'
import { displayForm } from './formulas'
import { Block, Inline, parseLatexLine, parseLatexText } from './latex-text'
import { expandMacro, Macro } from './macros'
import { readGroup } from './notes-reader'

// Writes the cards as a text file that Anki and similar apps import: one card
// on each line, the question, the answer and the tags with a tab between. The
// MathJax of these apps draws what stands between \( \) and \[ \].

export type AnkiWords = {
  /** The name of a kind of card */
  kind: (kind: string) => string
  proof: string
  solution: string
  /** What stands in the place of a picture; the name can be empty */
  picture: (name: string) => string
}

const MAX_STEPS = 500
// One private letter stands for an argument until its command is written out,
// so that nothing in it is written out twice
const FIRST_LETTER = 0xe000
const LETTERS = /[\ue000-\uf8ff]/g

/** Puts two pieces together so that no command runs into a letter */
const joined = (before: string, after: string) =>
  /\\[a-zA-Z]+$/.test(before.slice(-60)) && /^[a-zA-Z]/.test(after)
    ? `${before} ${after}`
    : before + after

/** The formula with the commands of the project written out */
export function writeOutMacros(tex: string, macros: Macro[]) {
  const own = new Map(macros.map(macro => [macro.name, macro]))
  const kept: string[] = []
  let steps = 0

  const write = (text: string, hidden: ReadonlySet<string>): string => {
    const commands = /\\([a-zA-Z@]+|[^])/g
    let result = ''
    let done = 0
    for (let match = commands.exec(text); match; match = commands.exec(text)) {
      const [whole, name] = match
      const macro = own.get(name)
      if (!macro || macro.type === 'environment' || hidden.has(name)) continue
      if (++steps > MAX_STEPS) break
      let next = match.index + whole.length
      let written: string
      if (macro.type === 'let') {
        // \let\oldvec\vec is \vec as it was before the project changed it
        const target = own.get(macro.body.slice(1))
        written =
          target && !target.renews
            ? write(macro.body, new Set([...hidden, name]))
            : macro.body
      } else {
        const args: string[] = []
        if (macro.type === 'delimiter' && text[next] === '*') next++
        if (macro.args > 0 && macro.optional !== null) {
          const option = readGroup(text, next, '[', ']')
          args.push(
            option ? text.slice(option.start, option.end) : macro.optional
          )
          next = option?.next ?? next
        }
        while (args.length < macro.args) {
          const group = readGroup(text, next)
          const token =
            !group && /^\s*(\\[a-zA-Z@]+|\\?[^\s{}\\])/.exec(text.slice(next))
          args.push(
            group ? text.slice(group.start, group.end) : token ? token[1] : ''
          )
          next = group?.next ?? next + (token ? token[0].length : 0)
        }
        const letters = args.map(arg => {
          kept.push(write(arg, hidden))
          return String.fromCharCode(FIRST_LETTER + kept.length - 1)
        })
        written = write(expandMacro(macro, letters), new Set([...hidden, name]))
          .split(/([\ue000-\uf8ff])/)
          .reduce(
            (result, part, i) =>
              joined(
                result,
                i % 2 ? (kept[part.charCodeAt(0) - FIRST_LETTER] ?? part) : part
              ),
            ''
          )
      }
      result += text.slice(done, match.index)
      if (/[_^]\s*$/.test(result)) written = `{${written}}`
      const gap =
        /\\[a-zA-Z]+$/.test(written) && /^[a-zA-Z]/.test(text.slice(next))
      result = joined(result, written) + (gap ? ' ' : '')
      done = next
      commands.lastIndex = next
    }
    return result + text.slice(done)
  }
  return write(tex.replace(LETTERS, ''), new Set())
}

/** What the MathJax of the cards app does not know, in other words */
const OTHER_WORDS: [RegExp, string][] = [
  [/\\(?:ensuremath|xspace|mathclap)(?![a-zA-Z])/g, ''],
  [/\\bm(?![a-zA-Z])/g, '\\boldsymbol'],
  [/\\(?:mathds|mathbbm)(?![a-zA-Z])/g, '\\mathbb'],
  [/\\coloneqq(?![a-zA-Z])/g, '\\mathrel{:=}'],
  [/\\eqqcolon(?![a-zA-Z])/g, '\\mathrel{=:}'],
  [/\\(begin|end)\s*\{dcases\*?\}/g, '\\$1{cases}'],
  [/\\(begin|end)\s*\{multlined\}/g, '\\$1{gathered}'],
]

function mathText(tex: string, macros: Macro[]) {
  let text = writeOutUnits(writeOutMacros(tex, macros))
  for (const [pattern, words] of OTHER_WORDS) {
    text = text.replace(pattern, words)
  }
  // the marks of a formula cannot stand inside another
  text = text.replace(/\\(?:\\|[()])/g, mark => (mark === '\\\\' ? mark : '$'))
  return escapeHtml(text.replace(/\s+/g, ' ').trim())
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  // a field that begins with one would be read to the next one
  '"': '&quot;',
}
const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, char => ESCAPES[char])

const TAGS: Record<string, [string, string]> = {
  strong: ['<b>', '</b>'],
  em: ['<i>', '</i>'],
  code: ['<code>', '</code>'],
  underline: ['<u>', '</u>'],
  sup: ['<sup>', '</sup>'],
  sub: ['<sub>', '</sub>'],
  'small-caps': ['', ''],
}

const NUMBERS: Record<string, string> = {
  'lower-alpha': 'a',
  'upper-alpha': 'A',
  'lower-roman': 'i',
  'upper-roman': 'I',
}

type Context = { macros: Macro[]; notes: Notes; words: AnkiWords }

function inlineHtml(nodes: Inline[], context: Context): string {
  return nodes
    .map(node => {
      switch (node.type) {
        case 'text':
          return escapeHtml(node.text)
        case 'math':
          return `\\(${mathText(node.tex, context.macros)}\\)`
        case 'break':
          return '<br>'
        case 'reference': {
          const title = context.notes.labels.get(node.label)
          return title
            ? inlineHtml(parseLatexLine(title, context.macros), {
                ...context,
                // a title that refers to itself
                notes: { ...context.notes, labels: new Map() },
              })
            : escapeHtml(node.words)
        }
        case 'style': {
          const [open, close] = TAGS[node.style]
          return open + inlineHtml(node.children, context) + close
        }
        default:
          return ''
      }
    })
    .join('')
}

function blocksHtml(blocks: Block[], context: Context): string {
  let html = ''
  let wasText = false
  for (const block of blocks) {
    const isText = block.type === 'paragraph' || block.type === 'picture'
    if (isText && wasText) html += '<br><br>'
    wasText = isText
    html += blockHtml(block, context)
  }
  return html
}

function blockHtml(block: Block, context: Context): string {
  switch (block.type) {
    case 'paragraph':
      return inlineHtml(block.children, context)
    case 'math':
      return `\\[${mathText(displayForm(block.tex, context.macros), context.macros)}\\]`
    case 'list': {
      const tag = block.kind === 'numbers' ? 'ol' : 'ul'
      const type =
        tag === 'ol' && Object.hasOwn(NUMBERS, block.numbers)
          ? ` type='${NUMBERS[block.numbers]}'`
          : ''
      const items = block.items.map(({ term, blocks }) => {
        const name = term ? `<b>${inlineHtml(term, context)}</b> ` : ''
        return `<li>${name}${blocksHtml(blocks, context)}</li>`
      })
      return `<${tag}${type}>${items.join('')}</${tag}>`
    }
    case 'table': {
      const rows = block.rows.map(
        row =>
          `<tr>${row.map(cell => `<td>${inlineHtml(cell, context)}</td>`).join('')}</tr>`
      )
      return `<table border='1' cellpadding='4'>${rows.join('')}</table>`
    }
    case 'code':
      return `<pre>${escapeHtml(block.text).replace(/\n/g, '<br>')}</pre>`
    case 'quote':
      return `<blockquote>${blocksHtml(block.blocks, context)}</blockquote>`
    case 'picture':
      return `<i>[${escapeHtml(context.words.picture(block.name ?? ''))}]</i>`
    default:
      return ''
  }
}

const textHtml = (tex: string, context: Context) =>
  blocksHtml(parseLatexText(tex, context.macros), context)
const lineHtml = (tex: string, context: Context) =>
  inlineHtml(parseLatexLine(tex, context.macros), context)

function question(card: Card, context: Context) {
  const parts = [`<small>${escapeHtml(context.words.kind(card.kind))}</small>`]
  if (card.title) parts.push(`<b>${lineHtml(card.title, context)}</b>`)
  if (card.prompt) {
    parts.push(
      textHtml(card.prompt, context) + (card.promptIsCut ? ' \u2026' : '')
    )
  }
  if (parts.length === 1 && card.heading) {
    parts.push(lineHtml(card.heading, context))
  }
  return parts.join('<br>')
}

function answer(card: Card, context: Context) {
  const statement = textHtml(card.statement, context)
  if (!card.extra) return statement
  const { type, text } = card.extra
  return `${statement}<hr><b>${escapeHtml(context.words[type])}</b><br>${textHtml(text, context)}`
}

/** One word, as tags have no spaces */
const tag = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')

/** In one line, and not one that the app would read as a comment */
const field = (html: string) =>
  html
    .replace(/[\t\r\n\u2028\u2029]+/g, ' ')
    .trim()
    .replace(/^#/, '&#35;')

/** The file for the chosen cards. `name` is the project's, for a tag */
export function ankiFile(
  notes: Notes,
  cards: Card[],
  name: string,
  words: AnkiWords
) {
  const questions = new Map<string, number>()
  const lines = cards.map(card => {
    const context = { macros: notes.macros[card.document], notes, words }
    let front = field(question(card, context))
    // The app takes two cards with the same question for one
    if (questions.has(front) && card.heading) {
      const place = field(
        `${front}<br><small>${lineHtml(card.heading, context)}</small>`
      )
      if (place !== front) front = place
    }
    const count = (questions.get(front) ?? 0) + 1
    questions.set(front, count)
    if (count > 1) front += ` (${count})`
    const section = parseLatexLine(card.section.title, context.macros)
      .map(node => (node.type === 'text' ? node.text : ' '))
      .join('')
    const tags = [tag(words.kind(card.kind)), tag(section)].filter(Boolean)
    return [front, field(answer(card, context)), tags.join(' ')].join('\t')
  })
  return [
    '#separator:tab',
    '#html:true',
    `#tags:${tag(name) || 'LaTeX'}`,
    '#tags column:3',
    ...lines,
    '',
  ].join('\n')
}
