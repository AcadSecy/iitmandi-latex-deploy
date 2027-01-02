import {
  findFile,
  folderOf,
  INPUT,
  maskVerbatim,
  readGroup,
} from '../../../revision-cards/frontend/js/notes-reader'
import {
  documentBodyStart,
  maskComments,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { documentEnd } from '../../../iitmandi-logo/frontend/js/logo-insertion'
import {
  linesForHindi,
  readHindiSetup,
  wholePreamble,
} from '../../../hindi-typing/frontend/js/hindi-setup'
import { escapeLatex } from '../../../slides-maker/frontend/js/latex-clean'
import { typedToLatex } from '../../../slides-maker/frontend/js/deck'

// Reads how a course document takes its lectures in, and writes the next one
// in the same way: the file, and the line for the document.

export type Files = Map<string, string>

/** How the files of the lectures are called: lectures/lecture-07.tex */
export type Names = {
  /** From the folder of the main file, such as lectures/ */
  folder: string
  prefix: string
  digits: number
}

type LectureInput = {
  number: number
  command: 'input' | 'include'
  names: Names
  /** Whether the line says .tex as well */
  extension: boolean
  /** The command in the text, from its backslash to its last brace */
  from: number
  to: number
}

/** How a lecture begins */
export type Opening =
  | { type: 'heading'; command: 'chapter' | 'section' }
  | { type: 'slides' }
  /** \lecture{7}{5 January}{Title}, with the arguments in their order */
  | { type: 'own'; order: ('number' | 'date' | 'title')[] }

export type Course = {
  main: string
  /** The file with the lines that take the lectures in */
  host: string
  lectures: { number: number; path: string }[]
  names: Names
  opening: Opening
  /** The next number that is free */
  next: number
  /** Whether \includeonly may leave a new lecture out of the PDF */
  includeOnly: boolean
  hindi: ReturnType<typeof readHindiSetup>
}

export const DEFAULT_NAMES: Names = {
  folder: 'lectures/',
  prefix: 'lecture-',
  digits: 2,
}

const LECTURE_WORD =
  /(?:lec|class|vorl|week|day|session|note|tutorial|unit|module)/i
const NUMBERED = /^(.*?)(\d{1,3})(?:[-_ .].*)?$/

const mask = (text: string) => maskVerbatim(maskComments(text))

/** The lines of a text that take lectures in */
export function lectureInputs(text: string): LectureInput[] {
  const scan = mask(text)
  const found: LectureInput[] = []
  for (const match of scan.matchAll(INPUT)) {
    const [whole, command, braced] = match
    if (braced === undefined || !/^(?:input|include)$/.test(command)) continue
    const path = braced.trim().replace(/^\.\//, '')
    const name = path.slice(path.lastIndexOf('/') + 1)
    const numbered = NUMBERED.exec(name.replace(/\.tex$/, ''))
    if (!numbered) continue
    const [, prefix, number] = numbered
    const folder = folderOf(path)
    if (!LECTURE_WORD.test(folder + prefix) && prefix !== '') continue
    found.push({
      number: Number(number),
      command: command as 'input' | 'include',
      names: { folder, prefix, digits: number.length },
      extension: /\.tex$/.test(path),
      from: match.index,
      to: match.index + whole.length,
    })
  }
  return found
}

const fileName = ({ prefix, digits }: Names, number: number) =>
  `${prefix}${String(number).padStart(digits, '0')}.tex`

/** Where the file of a lecture goes, from the folder of the main file */
export const lecturePath = (names: Names, number: number) =>
  names.folder + fileName(names, number)

const sameNames = (a: Names, b: Names) =>
  a.folder === b.folder && a.prefix === b.prefix

/** How the newest lecture begins, for the next one */
function readOpening(text: string | undefined, isSlides: boolean) {
  const scan = mask(text ?? '')
  const first = /\\(lecture|chapter|section)(?![a-zA-Z])\*?/.exec(scan)
  if (first?.[1] === 'lecture') {
    const args: string[] = []
    let next = first.index + first[0].length
    for (let group = readGroup(scan, next); group; ) {
      args.push(scan.slice(group.start, group.end).trim())
      next = group.next
      group = /^[ \t]*\{/.test(scan.slice(next, next + 20))
        ? readGroup(scan, next)
        : null
    }
    const number = args.findIndex(arg => /^\d{1,3}$/.test(arg))
    const date = args.findIndex(
      (arg, index) => index !== number && /\d/.test(arg) && arg.length < 30
    )
    if (args.length === 3 && number !== -1 && date !== -1) {
      return {
        type: 'own' as const,
        order: args.map((_, index) =>
          index === number ? 'number' : index === date ? 'date' : 'title'
        ) as ('number' | 'date' | 'title')[],
      }
    }
  }
  if (isSlides) return { type: 'slides' as const }
  return first && first[1] !== 'lecture'
    ? { type: 'heading' as const, command: first[1] as 'chapter' | 'section' }
    : null
}

/**
 * How the lectures of a course document are made, or null when the project
 * has no main file. A document without lectures gets the usual names.
 */
export function readCourse(files: Files, main: string | null): Course | null {
  const text = main === null ? undefined : files.get(main)
  if (main === null || !text || !/\\documentclass/.test(mask(text))) return null
  const root = folderOf(main)

  // the main file, or the first file it reads that has the lectures
  let host = main
  let inputs = lectureInputs(text)
  for (const match of inputs.length === 0 ? mask(text).matchAll(INPUT) : []) {
    const name = match[2] ?? match[3]
    const file = name && findFile(files, name, [root, ''], ['.tex', '', '.ltx'])
    const inner = file ? lectureInputs(files.get(file) ?? '') : []
    if (file && inner.length > 1) {
      host = file
      inputs = inner
      break
    }
  }
  const last = inputs.at(-1)
  const names = last?.names ?? DEFAULT_NAMES
  const own = inputs.filter(input => sameNames(input.names, names))
  const lectures = own.map(({ number, names, extension, from, to }) => ({
    number,
    path:
      findFile(
        files,
        mask(host === main ? text : (files.get(host) ?? ''))
          .slice(from, to)
          .replace(/^[^{]*\{|\}$/g, ''),
        [root, ''],
        extension ? [''] : ['.tex', '']
      ) ?? root + lecturePath(names, number),
  }))

  // files that are there and not in the document yet count too
  const there = [...files.keys()].flatMap(path => {
    if (!path.startsWith(root + names.folder)) return []
    const rest = path.slice((root + names.folder).length)
    const numbered = NUMBERED.exec(rest.replace(/\.tex$/, ''))
    return numbered && !rest.includes('/') && numbered[1] === names.prefix
      ? [Number(numbered[2])]
      : []
  })
  const numbers = [...lectures.map(({ number }) => number), ...there]
  const newest = lectures.reduce<(typeof lectures)[number] | null>(
    (best, lecture) => (best && best.number > lecture.number ? best : lecture),
    null
  )
  const scan = mask(text)
  const documentClass =
    /\\documentclass\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/.exec(scan)?.[1].trim() ??
    ''
  const isSlides = documentClass === 'beamer'
  const hasChapters =
    /^(?:report|book|memoir|scrreprt|scrbook|amsbook)$/.test(documentClass) ||
    /\\chapter\*?\s*\{/.test(scan)
  return {
    main,
    host,
    lectures,
    names,
    opening: readOpening(
      newest ? files.get(newest.path) : undefined,
      isSlides
    ) ?? { type: 'heading', command: hasChapters ? 'chapter' : 'section' },
    next: numbers.length > 0 ? Math.max(...numbers) + 1 : 1,
    includeOnly: last?.command === 'include' && /\\includeonly\s*\{/.test(scan),
    hindi: readHindiSetup(
      wholePreamble({ read: path => files.get(path) ?? null }, main, text)
    ),
  }
}

/** The command that takes a lecture in, as the document writes the others */
export function inputCommand(hostText: string, names: Names, path: string) {
  const last = lectureInputs(hostText)
    .filter(input => sameNames(input.names, names))
    .at(-1)
  return `\\${last?.command ?? 'input'}{${
    last?.extension ? path : path.replace(/\.tex$/, '')
  }}`
}

const LAST_PARTS =
  /\\(?:appendix|backmatter|bibliography(?:style)?|printbibliography|printindex|printglossar(?:y|ies))(?![a-zA-Z])|\\begin\s*\{thebibliography\}/g

/**
 * The change that takes the lecture in: after the one before it, or at the end
 * of the text. Null when the document has it already, or has no place for it.
 */
export function inputChange(
  text: string,
  names: Names,
  number: number,
  path: string
): TextChange | null {
  const command = inputCommand(text, names, path)
  const scan = mask(text)
  const wanted = path.replace(/\.tex$/, '')
  for (const match of scan.matchAll(INPUT)) {
    const there = (match[2] ?? match[3] ?? '').trim()
    if (there.replace(/^\.\//, '').replace(/\.tex$/, '') === wanted) return null
  }
  const bodyStart = documentBodyStart(text)
  const end = bodyStart === -1 ? text.length : documentEnd(text, bodyStart)
  if (end === -1) return null

  const inputs = lectureInputs(text).filter(
    input => sameNames(input.names, names) && input.from < end
  )
  const before = inputs.filter(input => input.number < number).at(-1)
  const at = before ?? inputs[0]
  if (at) {
    const indent = /[ \t]*$/.exec(text.slice(0, at.from))![0]
    // the lines between two lectures stay the same: none, or an empty one
    const index = inputs.indexOf(at)
    const other = inputs[index + 1] ?? inputs[index - 1]
    const between = other
      ? scan.slice(Math.min(at.to, other.to), Math.max(at.from, other.from))
      : ''
    const gap =
      /\S/.test(between) || !/\n[ \t]*\n/.test(between)
        ? `\n${indent}`
        : `\n\n${indent}`
    if (!before) return { from: at.from, to: at.from, insert: command + gap }
    const newline = text.indexOf('\n', at.to)
    const lineEnd = newline === -1 ? text.length : newline
    const isAlone = scan.slice(at.to, lineEnd).trim() === ''
    const place = isAlone ? lineEnd : at.to
    return {
      from: place,
      to: place,
      insert: gap + command + (isAlone ? '' : '\n'),
    }
  }

  // before the references and the appendix, when nothing else follows them
  const body = Math.max(0, bodyStart)
  let place = end
  for (const match of scan.slice(body, end).matchAll(LAST_PARTS)) {
    place = body + match.index
    break
  }
  const lineStart = text.lastIndexOf('\n', place - 1) + 1
  const isLineStart = text.slice(lineStart, place).trim() === ''
  if (isLineStart) place = lineStart
  const head = text.slice(0, place)
  const gap =
    !isLineStart || (place === text.length && !/\n$/.test(head) && head)
      ? '\n\n'
      : /\S[^\S\n]*\n$/.test(head)
        ? '\n'
        : ''
  return {
    from: place,
    to: place,
    insert: `${gap}${command}\n${place === text.length ? '' : '\n'}`,
  }
}

const HINDI =
  /[\u0900-\u097f](?:[\u0900-\u097f\u200c\u200d]|\s+(?=[\u0900-\u097f]))*/g
export const hasHindi = (text: string) => /[\u0900-\u097f]/.test(text)

/** LaTeX with its Hindi words set as the document sets Hindi */
export const withHindi = (tex: string, hindi: Course['hindi']) => {
  const wrap = hindi?.wrap
  return wrap
    ? tex.replace(HINDI, words => `${wrap.open}${words}${wrap.close}`)
    : tex
}

/** A title as somebody typed it, in LaTeX; null when its $ or braces are open */
export function titleTex(text: string, hindi: Course['hindi']) {
  const tex = typedToLatex(text)
  return tex === null ? null : withHindi(tex, hindi)
}

/** 2027-01-05 as 5 January 2027, or '' */
export function longDate(iso: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso)
    ? new Date(`${iso}T00:00:00Z`)
    : null
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      })
    : ''
}

export type LectureWords = {
  /** The word Lecture */
  lecture: string
  /** Headings to fill in, or none */
  headings: string[]
}

/** The file of a new lecture. `title` is LaTeX, `date` is text. */
export function lectureFile(
  { opening, names }: Pick<Course, 'opening' | 'names'>,
  number: number,
  date: string,
  title: string,
  words: LectureWords
) {
  const name = `${words.lecture} ${number}`
  const when = date ? `${name}, ${date}` : name
  const lines = [`% ${when}`]
  const label = `lec:${String(number).padStart(names.digits, '0')}`
  const rest = words.headings.flatMap(heading => [
    opening.type === 'slides'
      ? `\\begin{frame}{${heading}}\n\n\\end{frame}`
      : opening.type === 'heading' && opening.command === 'chapter'
        ? `\\section*{${heading}}`
        : `\\subsection*{${heading}}`,
    '',
    '',
  ])
  if (opening.type === 'own') {
    const values = { number: String(number), date, title }
    lines.push(
      `\\lecture${opening.order.map(name => `{${values[name]}}`).join('')}`,
      ''
    )
  } else if (opening.type === 'slides') {
    lines.push(
      `\\section{${title || name}}`,
      '',
      `\\begin{frame}{${title || name}}`,
      `  ${when}`,
      '\\end{frame}',
      ''
    )
  } else {
    lines.push(
      `\\${opening.command}{${title || name}}`,
      `\\label{${label}}`,
      ...(title || date
        ? [`\\noindent\\emph{${title ? when : date}}\\par\\medskip`]
        : []),
      ''
    )
  }
  return [...lines, ...rest, ''].join('\n').replace(/\n{3,}$/, '\n\n')
}

export type CourseDetails = { title: string; teacher: string; author: string }

/**
 * The main file of a new course. The details are text, not LaTeX. `others` are
 * words that the document has to print too, such as the title of a lecture.
 */
export function courseFile(
  { title, teacher, author }: CourseDetails,
  lecture: string,
  words: { by: (teacher: string) => string },
  others = ''
) {
  const preamble = [
    '% The notes of one course. Every lecture is a file of its own.',
    '\\documentclass[11pt,a4paper]{article}',
    '\\usepackage[margin=2.5cm]{geometry}',
    '\\usepackage{amsmath,amssymb,amsthm}',
    '\\usepackage{graphicx}',
    ...(hasHindi(title + teacher + author + others)
      ? linesForHindi('\\documentclass{article}')
      : []),
    '\\usepackage[hidelinks]{hyperref}',
    '',
    '\\theoremstyle{definition}',
    '\\newtheorem{definition}{Definition}[section]',
    '\\newtheorem{example}[definition]{Example}',
    '\\theoremstyle{plain}',
    '\\newtheorem{theorem}[definition]{Theorem}',
    '\\newtheorem{lemma}[definition]{Lemma}',
  ]
  const hindi = readHindiSetup(preamble.join('\n'))
  const tex = (text: string) =>
    withHindi(escapeLatex(text.trim().replace(/\s+/g, ' ')), hindi)
  const people = [
    author.trim() && tex(author),
    teacher.trim() && `\\small ${tex(words.by(teacher.trim()))}`,
  ].filter(Boolean)
  return [
    ...preamble,
    '',
    `\\title{${tex(title)}}`,
    `\\author{${people.join(' \\\\ ')}}`,
    '\\date{}',
    '',
    '\\begin{document}',
    '\\maketitle',
    '\\tableofcontents',
    '\\clearpage',
    '',
    `\\input{${lecture.replace(/\.tex$/, '')}}`,
    '',
    '\\end{document}',
    '',
  ].join('\n')
}
