// Reads a paper of this tool back from its LaTeX, also after somebody changed
// it by hand. What the window could not write again is named, not dropped.
import {
  argumentAt,
  groupEnd,
  maskLatex,
  skipSpace,
} from '../../../submit-check/frontend/js/document-text'
import { linesForHindi } from '../../../hindi-typing/frontend/js/hindi-setup'
import {
  cleanMarks,
  Heading,
  isQuestion,
  Item,
  LETTERS,
  newId,
  newOption,
  newPaper,
  newPart,
  newQuestion,
  Option,
  Paper,
  Part,
  Question,
  questionsOf,
  Ranks,
  Space,
} from './paper'
import { latexToTyped } from './typed-text'
import {
  MADE_HERE,
  MIX_LINES,
  MIX_START,
  SOLUTIONS_COMMENT,
  writePaper,
} from './write-paper'

export type ReadPaper = {
  paper: Paper
  /** Lines that would not be there after the window wrote the paper again */
  lost: string[]
}

const CLASS = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{\s*exam\s*\}/
const BLOCK =
  /(?:\\par\s*)?\\begin\s*\{(choices|oneparchoices|mixedoptions|parts|oneparcheckboxes|solution|solutionorlines|solutionorbox)\}|\\(vspace|fillwithlines|makeemptybox)(?![a-zA-Z])\*?\s*(?=\{)/g
const ITEMS =
  /\\papersection(?![a-zA-Z])|\\question(?![a-zA-Z])|\\mixedquestion(?![a-zA-Z])|\\begin\s*\{mixedquestions\}|\\end\s*\{mixedquestions\}/g

type Orders = (number[] | null)[]

/** "B = 3 1 2, C = 2 3 1" as the places of things in B, C and D */
function readOrders(text: string): Orders {
  return LETTERS.slice(1).map(letter => {
    const found = new RegExp(`(?:^|,)\\s*${letter}\\s*=\\s*([\\d\\s]+)`).exec(
      text
    )
    return found ? found[1].trim().split(/\s+/).map(Number) : null
  })
}

function applyOrders(list: { ranks: Ranks }[], orders: Orders) {
  orders.forEach((order, version) => {
    order?.forEach((number, place) => {
      const item = list[number - 1]
      if (item) item.ranks[version] = (place + 0.5) / order.length
    })
  })
}

function readMarks(text: string) {
  const found = /^\s*(\d*(?:\.\d+)?)\s*(\\half)?\s*$/.exec(text)
  return found ? cleanMarks(Number(found[1] || 0) + (found[2] ? 0.5 : 0)) : 0
}

const CM: Record<string, number> = { cm: 1, mm: 0.1, in: 2.54, pt: 0.03515 }
function readLength(text: string) {
  const found = /^\s*(\d+(?:\.\d+)?|\.\d+)\s*(cm|mm|in|pt)\s*$/.exec(text)
  return found ? Math.round(Number(found[1]) * CM[found[2]] * 2) / 2 || 0.5 : 3
}

const LOOKS: Record<string, Space['look']> = {
  vspace: 'blank',
  fillwithlines: 'lines',
  makeemptybox: 'box',
  solution: 'blank',
  solutionorlines: 'lines',
  solutionorbox: 'box',
}

class Reader {
  text: string
  hasMixedQuestions = false
  /** Whether mixed options had an order of their own; null without any */
  mixedOptions: boolean | null = null
  /** The last version that an order names */
  lastVersion = 1

  constructor(private source: string) {
    this.text = maskLatex(source).text
  }

  typed(from: number, to: number) {
    return latexToTyped(this.source.slice(from, to))
  }

  /** The text of an argument at or after a place, and where it ends */
  argument(at: number) {
    const found = argumentAt(this.text, at)
    return found && { from: found.start + 1, to: found.end - 1, end: found.end }
  }

  orders(from: number, to: number) {
    const orders = readOrders(this.text.slice(from, to))
    orders.forEach((order, index) => {
      if (order) this.lastVersion = Math.max(this.lastVersion, index + 2)
    })
    return orders
  }

  /** Where the marks begin: the class allows spaces before them */
  marksAt(at: number) {
    return (
      at + (/^[ \t]*(?=\[)/.exec(this.text.slice(at, at + 40))?.[0].length ?? 0)
    )
  }

  /** Options in square brackets and the {} that stands for none */
  afterCommand(at: number, hasGuard = true) {
    let option = ''
    let next = at
    if (this.text[at] === '[') {
      const end = groupEnd(this.text, at, '[', ']')
      if (end !== -1) {
        option = this.text.slice(at + 1, end - 1)
        next = end
      }
    }
    if (hasGuard && this.text.startsWith('{}', next)) next += 2
    return { option, next }
  }

  /** Whether nothing follows, or another block */
  isBlockNext(from: number, to: number) {
    const rest = this.text.slice(from, to)
    return rest.trim() === '' || rest.search(BLOCK) === rest.search(/\S/)
  }

  /** The text of a question or part, and the blocks after it */
  blocks(from: number, to: number) {
    const blocks: {
      name: string
      option: string
      from: number
      to: number
    }[] = []
    let textEnd = to
    const pattern = new RegExp(BLOCK)
    pattern.lastIndex = from
    for (let match; (match = pattern.exec(this.text)) && match.index < to; ) {
      const [whole, env, command] = match
      const start = match.index + whole.length
      if (command) {
        const size = this.argument(start)
        // with words after it, it is a part of the text
        if (!size || !this.isBlockNext(size.end, to)) continue
        if (blocks.length === 0) textEnd = match.index
        blocks.push({ name: command, option: '', from: size.from, to: size.to })
        pattern.lastIndex = size.end
        continue
      }
      if (blocks.length === 0) textEnd = match.index
      const end = this.text.indexOf(`\\end{${env}}`, start)
      const close = end === -1 || end > to ? to : end
      const { option, next } = this.afterCommand(start, false)
      blocks.push({ name: env, option, from: next, to: close })
      pattern.lastIndex = Math.max(close, start)
    }
    return { text: this.typed(from, textEnd), blocks }
  }

  space(block: { name: string; option: string; from: number; to: number }): {
    space: Space
    solution: string
  } {
    const { name, option, from, to } = block
    const isSolution = name.startsWith('solution')
    return {
      space: {
        look: name === 'solution' && !option ? 'none' : LOOKS[name],
        cm: readLength(isSolution ? option : this.text.slice(from, to)),
      },
      solution: isSolution ? this.typed(from, to) : '',
    }
  }

  parts(from: number, to: number): Part[] {
    const starts = [
      ...this.text.slice(from, to).matchAll(/\\part(?![a-zA-Z])/g),
    ].map(({ index }) => from + index)
    return starts.map((start, index) => {
      const { option, next } = this.afterCommand(this.marksAt(start + 5))
      const { text, blocks } = this.blocks(next, starts[index + 1] ?? to)
      const part = { ...newPart(text), marks: readMarks(option) }
      const space = blocks.find(({ name }) => name in LOOKS)
      return space ? { ...part, ...this.space(space) } : part
    })
  }

  choices(from: number, to: number): Option[] {
    const found = [
      ...this.text
        .slice(from, to)
        .matchAll(
          /\\(choice|CorrectChoice|correctchoice|option|rightoption)(?![a-zA-Z])/g
        ),
    ]
    return found.map((match, index) => {
      const start = from + match.index + match[0].length
      const isMixed = match[1].endsWith('option')
      const braces = isMixed ? this.argument(start) : null
      const next = found[index + 1]
      return newOption(
        undefined,
        braces
          ? this.typed(braces.from, braces.to)
          : this.typed(
              this.afterCommand(start).next,
              next ? from + next.index : to
            ),
        /^(?:[cC]orrect|right)/.test(match[1])
      )
    })
  }

  question(at: number, to: number): Question {
    const { option, next } = this.afterCommand(
      this.marksAt(at + '\\question'.length)
    )
    const { text, blocks } = this.blocks(next, to)
    const question: Question = {
      ...newQuestion('open'),
      text,
      marks: readMarks(option),
    }
    for (const block of blocks) {
      const { name, from, to } = block
      if (name === 'parts') question.parts = this.parts(from, to)
      else if (name === 'oneparcheckboxes') {
        question.kind = 'truefalse'
        question.isTrue = !/\\[cC]orrect[cC]hoice\s+False/.test(
          this.text.slice(from, to)
        )
      } else if (name === 'mixedoptions') {
        question.kind = 'choice'
        question.inOneRow = block.option === 'oneparchoices'
        const given = this.argument(from)
        question.options = this.choices(given?.end ?? from, to)
        if (!given) continue
        const orders = this.orders(given.from, given.to)
        applyOrders(question.options, orders)
        this.mixedOptions = this.mixedOptions || orders.some(Boolean)
      } else if (/choices$/.test(name)) {
        question.kind = 'choice'
        question.inOneRow = name === 'oneparchoices'
        question.options = this.choices(from, to)
      } else Object.assign(question, this.space(block))
    }
    if (question.kind === 'open' && question.parts.length === 0) {
      if (text.includes('[[')) question.kind = 'blank'
    }
    return question
  }

  items(from: number, to: number): Item[] {
    const items: Item[] = []
    const found = [...this.text.slice(from, to).matchAll(ITEMS)].map(match => ({
      at: from + match.index,
      end: from + match.index + match[0].length,
      name: match[0],
    }))
    let mixed: Question[] | null = null
    let orders: Orders = []
    let done = from
    found.forEach(({ at, end, name }, index) => {
      if (at < done) return
      if (name === '\\papersection') {
        const title = this.argument(end)
        const note = title && this.argument(title.end)
        if (!title || !note) return
        items.push({
          id: newId(),
          type: 'section',
          title: this.typed(title.from, title.to),
          note: this.typed(note.from, note.to),
        })
        done = note.end
      } else if (name.startsWith('\\begin')) {
        const given = this.argument(end)
        mixed = []
        orders = given ? this.orders(given.from, given.to) : []
        this.hasMixedQuestions = true
      } else if (name.startsWith('\\end')) {
        if (mixed) applyOrders(mixed, orders)
        mixed = null
      } else {
        const braces = name === '\\mixedquestion' ? this.argument(end) : null
        const start = braces ? this.text.indexOf('\\question', braces.from) : at
        const close = braces ? braces.to : (found[index + 1]?.at ?? to)
        if (name === '\\mixedquestion' && (!braces || start > close)) return
        const question = this.question(start, close)
        items.push(question)
        mixed?.push(question)
        done = braces ? braces.end : close
      }
    })
    return items
  }
}

const withoutSpace = (text: string) => text.replace(/\s+/g, '')

/** The lines that somebody added to the preamble */
function ownPreamble(preamble: string, names: [number, number][]) {
  let own = preamble
  // from the end, so that the places before stay right
  for (const [from, to] of [...names].sort((a, b) => b[0] - a[0])) {
    own = own.slice(0, from) + own.slice(to)
  }
  own = own
    .replace(/[^]*?\\documentclass\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/, '')
    .replace(MIX_LINES, '')
    .replace(
      /\\ExplSyntaxOn\s*\\seq_new:N \\g_paper_questions_seq[^]*?\\ExplSyntaxOff/,
      ''
    )
    .replace(
      /\\newcommand\{\\papersection\}\[2\]\{\\fullwidth\{[^\n]*\n[^\n]*\n?/,
      ''
    )
  const known = new Set([
    MADE_HERE,
    SOLUTIONS_COMMENT,
    MIX_START,
    '% \\printanswers',
    '%\\printanswers',
    '\\printanswers',
    ...linesForHindi('\\documentclass{exam}'),
  ])
  return own
    .split('\n')
    .filter(line => {
      const words = line.trim()
      return !(
        known.has(words) ||
        /^% Version to print: /.test(words) ||
        /^\\(?:pagestyle\{headandfoot\}|runningheader\{|firstpagefooter\{|runningfooter\{|pointsinrightmargin$|bracketedpoints$)/.test(
          words
        ) ||
        /^\\usepackage\{(?:amsmath|amssymb|graphicx|,)+\}$/.test(words)
      )
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Whether the file is a paper that this tool made */
export const isOwnPaper = (source: string) =>
  source.includes(MADE_HERE.slice(0, 35)) &&
  CLASS.test(maskLatex(source).text) &&
  source.includes('\\begin{questions}')

export function readPaper(source: string): ReadPaper | null {
  if (!isOwnPaper(source)) return null
  const reader = new Reader(source)
  const { text } = reader
  const classOptions = CLASS.exec(text)?.[1]
  const body = text.indexOf('\\begin{document}')
  const start = text.indexOf('\\begin{questions}', body)
  const end = text.indexOf('\\end{questions}', start)
  if (body === -1 || start === -1 || end === -1) return null

  const paper = newPaper()
  const names: [number, number][] = []
  const heading: Heading = { ...paper.heading }
  let printed = -1
  for (const match of text
    .slice(0, body)
    .matchAll(
      /\\newcommand\s*\{\\paper(course|title|date|time|marks|version)\}/g
    )) {
    const value = reader.argument(match.index + match[0].length)
    if (!value) continue
    names.push([match.index, value.end])
    const typed = reader.typed(value.from, value.to)
    const name = match[1]
    if (name === 'version') {
      printed = LETTERS.indexOf(typed.trim() as (typeof LETTERS)[number])
      printed = Math.max(0, printed)
    } else if (!(name === 'marks' && /^\\numpoints$/.test(typed))) {
      heading[name as 'course'] = typed
    }
  }
  heading.hasNameLine = /Roll number:/.test(text.slice(body, start))
  const list = /\\begin\s*\{itemize\}([^]*?)\\end\s*\{itemize\}/.exec(
    text.slice(body, start)
  )
  if (list) {
    const from = body + list.index + list[0].indexOf(list[1])
    const items = [...list[1].matchAll(/\\item(?![a-zA-Z])/g)]
    heading.instructions = items
      .map((item, index) =>
        reader.typed(
          reader.afterCommand(from + item.index + 5).next,
          from + (items[index + 1]?.index ?? list[1].length)
        )
      )
      .join('\n')
  }

  const items = reader.items(start + '\\begin{questions}'.length, end)
  const isMixed = printed !== -1
  const last = /change the letter to [A-D, ]+ or ([B-D])/.exec(source)?.[1]
  const versions = Math.max(
    last ? LETTERS.indexOf(last as (typeof LETTERS)[number]) + 1 : 2,
    reader.lastVersion
  )
  const read: Paper = {
    ...paper,
    heading,
    items,
    versions: isMixed ? versions : 1,
    printed: isMixed ? Math.min(printed, versions - 1) : 0,
    mixQuestions:
      !isMixed || reader.hasMixedQuestions || questionsOf({ items }).length < 2,
    mixOptions: !isMixed || reader.mixedOptions !== false,
    withSolutions: /\\printanswers(?![a-zA-Z])/.test(text.slice(0, body)),
    classOptions: classOptions ?? '',
    preamble: ownPreamble(source.slice(0, body), names),
  }
  const again = withoutSpace(writePaper(read).code)
  // a line that is there twice has to come back twice
  const left = new Map<string, number>()
  const lost = source
    .split('\n')
    .filter(line => {
      const words = withoutSpace(line)
      if (!words) return false
      const from = left.get(words) ?? 0
      const at = from === -1 ? -1 : again.indexOf(words, from)
      left.set(words, at === -1 ? -1 : at + words.length)
      return at === -1
    })
    .map(line => line.trim())
  return { paper: read, lost }
}
