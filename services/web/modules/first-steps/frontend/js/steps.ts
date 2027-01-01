import {
  maskVerbatim,
  readGroup,
} from '../../../revision-cards/frontend/js/notes-reader'
import {
  documentBodyStart,
  maskComments,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { documentEnd } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import { blockInsertion } from '../../../insert-plot/frontend/js/block-insertion'

// The six steps of a first document: how to see in the text that one is done,
// and the example that a click puts in.

export const STEPS = [
  'title',
  'compile',
  'section',
  'formula',
  'list',
  'reference',
] as const

export type Step = (typeof STEPS)[number]

/** What the steps look at in a text */
export type Reading = {
  /** Whether it has a \documentclass, as a main file has */
  isMain: boolean
  isEmpty: boolean
  title: string
  headings: string[]
  formulas: string[]
  /** Lists with words in them, and pictures */
  lists: string[]
  labels: string[]
  /** References to names that are in the text */
  references: string[]
}

const HEADING =
  /\\(?:chapter|section|subsection|subsubsection|frametitle)\*?(?![a-zA-Z])/g
const MATH_OPEN =
  /\\begin\s*\{((?:equation|align|gather|multline|eqnarray|displaymath|math)\*?)\}|\\\[|\\\((?![\\])|\$\$|(?<!\\)\$/g
const LIST_OPEN = /\\begin\s*\{(itemize|enumerate|description)\}/g
const PICTURE = /\\includegraphics\*?\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g
const LABEL = /\\label\s*\{([^{}]+)\}/g
const REFERENCE = /\\(?:eq|auto|c|C|page|v|name)?ref\*?\s*\{([^{}]+)\}/g

function findBodies(text: string, open: RegExp, isMath = false): string[] {
  const found: string[] = []
  const noEnd = new Set<string>()
  const re = new RegExp(open)
  for (let match; (match = re.exec(text)); ) {
    const start = re.lastIndex
    if (match[1]) {
      const name = match[1]
      if (noEnd.has(name)) continue
      const endRe = new RegExp(
        `\\\\end\\s*\\{${name.replace(/\*/g, '\\*')}\\}`,
        'g'
      )
      endRe.lastIndex = start
      const end = endRe.exec(text)
      if (!end) {
        noEnd.add(name)
        continue
      }
      found.push(text.slice(start, end.index))
      re.lastIndex = end.index + end[0].length
    } else if (isMath && (match[0] === '\\[' || match[0] === '\\(')) {
      const close = match[0] === '\\[' ? '\\]' : '\\)'
      if (noEnd.has(close)) continue
      const end = text.indexOf(close, start)
      if (end < 0) {
        noEnd.add(close)
        continue
      }
      found.push(text.slice(start, end))
      re.lastIndex = end + close.length
    } else if (isMath && match[0] === '$$') {
      if (noEnd.has('$$')) continue
      const end = text.indexOf('$$', start)
      if (end < 0) {
        noEnd.add('$$')
        continue
      }
      const inside = text.slice(start, end)
      if (inside && !inside.includes('$')) {
        found.push(inside)
        re.lastIndex = end + 2
      }
    } else if (isMath && match[0] === '$') {
      if (noEnd.has('$')) continue
      let i = start
      while (i < text.length) {
        if (text[i] === '\\') i += 2
        else if (text[i] === '$') break
        else i++
      }
      if (i >= text.length) {
        noEnd.add('$')
        continue
      }
      if (i > start) found.push(text.slice(start, i))
      re.lastIndex = i + 1
    }
  }
  return found
}

const squeeze = (text: string) => text.replace(/\s+/g, '')

/** Where the words of the title are, or null */
export function titlePlace(text: string) {
  const scan = maskVerbatim(maskComments(text))
  const command = /\\title(?![a-zA-Z])/.exec(scan)
  if (!command) return null
  const from = command.index + command[0].length
  const group = readGroup(scan, readGroup(scan, from, '[', ']')?.next ?? from)
  return group && { from: group.start, to: group.end }
}

export function readText(text: string): Reading {
  const scan = maskVerbatim(maskComments(text))
  const bodyStart = Math.max(0, documentBodyStart(text))
  const body = scan.slice(bodyStart)
  const title = titlePlace(text)
  const labels = Array.from(body.matchAll(LABEL), ([, name]) => name.trim())
  const labelSet = new Set(labels)
  return {
    isMain: /\\documentclass(?![a-zA-Z])/.test(scan),
    isEmpty: scan.trim() === '',
    title: title ? text.slice(title.from, title.to).trim() : '',
    headings: Array.from(body.matchAll(HEADING), match => {
      const group = readGroup(body, match.index + match[0].length)
      return group ? body.slice(group.start, group.end).trim() : ''
    }).filter(heading => /[\p{L}\p{M}\p{N}]{2}/u.test(heading)),
    formulas: findBodies(body, MATH_OPEN, true)
      .map(raw => squeeze(raw).replace(/\\label\{[^{}]*\}/g, ''))
      .filter(formula => formula.length > 1),
    lists: [
      ...findBodies(body, LIST_OPEN)
        .filter(list =>
          /\\item(?![a-zA-Z])\s*(?:\[[^\]]*\]\s*)?(?!\\item)\S/.test(list)
        )
        .map(squeeze),
      ...Array.from(body.matchAll(PICTURE), match => match[1].trim()),
    ],
    labels,
    references: Array.from(body.matchAll(REFERENCE), ([, name]) =>
      name.trim()
    ).filter(name => labelSet.has(name)),
  }
}

/** Whether `now` has something that `before` had not */
function hasMore(before: string[], now: string[]) {
  const left = new Map<string, number>()
  for (const item of before) left.set(item, (left.get(item) ?? 0) + 1)
  return (
    now.length >= before.length &&
    now.some(item => {
      const count = left.get(item) ?? 0
      left.set(item, count - 1)
      return count <= 0
    })
  )
}

/** Whether a step is done in the text, compared with how the step began */
export function isDone(step: Step, before: Reading, now: Reading) {
  switch (step) {
    case 'title':
      return squeeze(now.title).length > 1 && now.title !== before.title
    case 'section':
      return hasMore(before.headings, now.headings)
    case 'formula':
      return hasMore(before.formulas, now.formulas)
    case 'list':
      return hasMore(before.lists, now.lists)
    case 'reference':
      return hasMore(before.references, now.references)
    default:
      // only a compile does that one
      return false
  }
}

/** The words of the examples, in the language of the page */
export type ExampleWords = {
  title: string
  section: string
  sectionText: string
  formula: string
  items: [string, string]
  /** What stands before a number, such as Equation */
  equation: string
  sectionName: string
  figure: string
  table: string
  reference: string
  place: string
}

function freeLabel(wanted: string, labels: string[]) {
  let name = wanted
  for (let n = 2; labels.includes(name); n++) name = `${wanted}-${n}`
  return name
}

/** The example of a step as LaTeX; the title is changed in its place */
export function exampleCode(
  step: Step,
  { labels }: Pick<Reading, 'labels'>,
  words: ExampleWords
) {
  switch (step) {
    case 'section':
      return `\\section{${words.section}}\n${words.sectionText}`
    case 'formula':
      return [
        words.formula,
        '\\begin{equation}',
        '    E = mc^2',
        `    \\label{${freeLabel('eq:energy', labels)}}`,
        '\\end{equation}',
      ].join('\n')
    case 'list':
      return [
        '\\begin{itemize}',
        ...words.items.map(item => `    \\item ${item}`),
        '\\end{itemize}',
      ].join('\n')
    case 'reference': {
      const label = labels.at(-1)
      if (!label) {
        const place = freeLabel('sec:place', labels)
        return `\\section{${words.place}}\n\\label{${place}}\n${words.sectionName}~\\ref{${place}} ${words.reference}`
      }
      const kind = /^(eq|fig|tab)/i.exec(label)?.[1].toLowerCase()
      const name =
        kind === 'eq'
          ? words.equation
          : kind === 'fig'
            ? words.figure
            : kind === 'tab'
              ? words.table
              : words.sectionName
      return `${name}~\\ref{${label}} ${words.reference}`
    }
    default:
      return ''
  }
}

const emptyDocument = (title: string) =>
  [
    '\\documentclass{article}',
    '',
    `\\title{${title}}`,
    '\\date{\\today}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '',
    '',
    '\\end{document}',
    '',
  ].join('\n')

export type Example = {
  changes: TextChange[]
  /** Where the cursor goes, in the changed text */
  cursor: number
}

/** The change that puts the example of a step in at the cursor */
export function exampleChange(
  step: Step,
  text: string,
  cursor: number,
  words: ExampleWords
): Example {
  if (text.trim() === '') {
    const code = emptyDocument(words.title)
    return {
      changes: [{ from: 0, to: text.length, insert: code }],
      cursor: code.indexOf('\\end{document}') - 1,
    }
  }
  if (step === 'title') {
    const place = titlePlace(text)
    if (place) {
      return {
        changes: [{ ...place, insert: words.title }],
        cursor: place.from + words.title.length,
      }
    }
    const code = `\\title{${words.title}}\n\\maketitle`
    return blockInsertion(text, 0, code)
  }
  const code = exampleCode(step, readText(text), words)
  const at = bodyPlace(text, cursor)
  const { changes, cursor: end } = blockInsertion(text, at, code, [], true)
  const [change] = changes
  // a paragraph of its own
  const before = text.slice(0, change.from)
  const lead = /\S[^\S\n]*\n?[^\S\n]*$/.test(before) ? '\n' : ''
  return {
    changes: [{ ...change, insert: lead + change.insert }],
    cursor: end + lead.length,
  }
}

/** The cursor, or the end of the text when it is above the first words */
function bodyPlace(text: string, cursor: number) {
  const bodyStart = documentBodyStart(text)
  if (bodyStart === -1) return cursor
  const scan = maskVerbatim(maskComments(text))
  const head = /\\maketitle(?![a-zA-Z])/.exec(scan.slice(bodyStart))
  const top = head
    ? bodyStart + head.index + head[0].length
    : scan.indexOf('}', bodyStart) + 1
  const end = documentEnd(text, bodyStart)
  if (cursor > top || end === -1) return cursor
  // after the last words, and not after the empty lines that follow them
  const words = text.slice(0, end).trimEnd().length
  return Math.min(end, words + (text[words] === '\n' ? 1 : 0))
}
