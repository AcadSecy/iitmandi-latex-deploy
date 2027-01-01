// Finds where a template still has its own "Your Name", "B25001" and so on.
// Only commands that are made for a detail and the exact texts of known
// templates count, so that ordinary text is never offered for a change.
import { escapeLatex } from '@/features/source-editor/utils/escape-latex'
import {
  splitCourse,
  splitDepartment,
  splitProgramme,
  tidy,
  type Detail,
  type Details,
} from './details'

export type Place = {
  /** stays the same while other places change */
  id: string
  detail: Detail
  /** the command, such as \studentname, or empty for a place in the text */
  command: string
  /** counted from 1 */
  line: number
  from: number
  to: number
  /** The exact text that a fill would replace */
  original: string
  /** what is there now, and what would be there; null without that detail */
  before: string
  after: string | null
  /** the text that goes from `from` to `to` */
  insert: string | null
  /** placeholder: still the template's own text; other: somebody's own text */
  state: 'placeholder' | 'other'
  /** whether to tick it from the start */
  ticked: boolean
}

// ----------------------------------------------------------------- reading

const HIDDEN =
  /\\verb\*?([^\sa-zA-Z*])[^\n]*?\1|\\lstinline\*?(?:\s*\[[^\]]*\])?\s*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}|([^\sa-zA-Z*{[])[^\n]*?\2)|\\begin\s*\{(verbatim|Verbatim|BVerbatim|LVerbatim|lstlisting|minted|alltt|filecontents|comment)(\*?)\}[^]*?\\end\s*\{\3\4\}|\\[^]|%[^\n]*/g

/** Blanks comments and verbatim text; every offset stays the same */
function maskHidden(text: string) {
  const masked = text.replace(HIDDEN, match =>
    match.length === 2 && match[0] === '\\'
      ? match
      : match.replace(/[^\n]/g, ' ')
  )
  const end = masked.search(/\\end\s*\{document\}/)
  return end < 0
    ? masked
    : masked.slice(0, end) + masked.slice(end).replace(/[^\n]/g, ' ')
}

const MAX_GROUP = 4000

/** The inside of the group that opens at `at`, or null */
function groupAt(text: string, at: number, open = '{', close = '}') {
  if (text[at] !== open) return null
  let braces = 0
  const end = Math.min(text.length, at + MAX_GROUP)
  for (let i = at + 1; i < end; i++) {
    const char = text[i]
    if (char === '\\') i++
    else if (char === close && braces === 0) return { from: at + 1, to: i }
    else if (char === '{') braces++
    else if (char === '}' && --braces < 0) return null
  }
  return null
}

const afterSpace = (text: string, at: number) => {
  while (/\s/.test(text[at] ?? '')) at++
  return at
}

const SIGNS: Record<string, string> = {
  textbackslash: '\\',
  textasciitilde: '~',
  textasciicircum: '^',
  textless: '<',
  textgreater: '>',
  textbar: '|',
}

/** LaTeX of a short text as people read it */
export const plain = (latex: string) =>
  latex
    .replace(
      /\\(text[a-z]+)\{\}|\\([^a-zA-Z])|~|\s+/g,
      (found, name?: string, sign?: string) => {
        if (name) return SIGNS[name] ?? found
        if (!sign) return ' '
        if (/[&%$#_{}]/.test(sign)) return sign
        return /[ ,\n]/.test(sign) ? ' ' : found
      }
    )
    .replace(/\s+/g, ' ')
    .trim()

// ------------------------------------------------------------------ writing

/** Escaped, with the space after "Dr." that LaTeX does not make wider */
export const toLatex = (text: string) =>
  escapeLatex(tidy(text)).replace(
    /\b(Dr|Prof|Mr|Mrs|Ms|Er|Smt|Sh|St)\. /g,
    '$1.\\ '
  )

// In the address of \href, the signs that end it or start a comment
const toAddress = (text: string) => tidy(text).replace(/[%#&\\{}]/g, '\\$&')

/** What a place asks for, which is not always the whole detail */
type Wanted =
  | Detail
  | 'degree'
  | 'discipline'
  | 'courseCode'
  | 'courseName'
  | 'school'
  | 'instructor'

const DETAIL_OF: Partial<Record<Wanted, Detail>> = {
  degree: 'programme',
  discipline: 'programme',
  courseCode: 'course',
  courseName: 'course',
  school: 'department',
  instructor: 'supervisor',
}
const detailOf = (wanted: Wanted) => DETAIL_OF[wanted] ?? (wanted as Detail)

function valueOf(wanted: Wanted, details: Details) {
  const value = tidy(details[detailOf(wanted)])
  switch (wanted) {
    case 'degree':
      return splitProgramme(value).degree
    case 'discipline':
      return splitProgramme(value).discipline
    case 'courseCode':
      return splitCourse(value).code
    case 'courseName':
      return splitCourse(value).name
    case 'department':
    case 'school':
      return splitDepartment(value).name
    default:
      return value
  }
}

// ---------------------------------------------------------- known templates

/** Commands that a template defines, as in \newcommand{\studentname}{...} */
const DEFINED: Record<string, Wanted> = {
  studentname: 'name',
  sendername: 'name',
  authorname: 'name',
  candidatename: 'name',
  rollnumber: 'roll',
  rollno: 'roll',
  studentroll: 'roll',
  programme: 'programme',
  programmename: 'programme',
  department: 'department',
  departmentname: 'department',
  supervisorname: 'supervisor',
  studentemail: 'email',
  coursecode: 'courseCode',
  coursename: 'courseName',
  instructor: 'instructor',
}
/** Commands of a class that take a detail, as in \enrolment{...} */
const CALLED: Record<string, Wanted> = {
  author: 'name',
  enrolment: 'roll',
  degree: 'degree',
  discipline: 'discipline',
  school: 'school',
  supervisor: 'supervisor',
  course: 'course',
}

const SCHOOL = 'School of Computing and Electrical Engineering'
const BRANCH = 'Computer Science and Engineering'
/** What the templates have there, as people read it, in small letters */
const PLACEHOLDERS: Partial<Record<Wanted, string[]>> = {
  name: [
    'Your Name',
    'Your Full Name',
    'You',
    'Name',
    'Author',
    'Author Name',
    'Student Name',
    'First Author',
    'First Student',
    'John Doe',
  ],
  roll: [
    'B25001',
    'B22001',
    'B21001',
    'D00000',
    'Roll Number',
    'Your Roll Number',
  ],
  programme: [
    `B.Tech (${BRANCH})`,
    `B.Tech, ${BRANCH}`,
    'Programme',
    'Your Programme',
  ],
  degree: ['Doctor of Philosophy'],
  discipline: [BRANCH],
  department: [SCHOOL, 'Department', 'Your Department', 'Department Name'],
  school: [SCHOOL],
  supervisor: [
    'Dr. Supervisor Name',
    'Dr. Faculty Mentor',
    'Supervisor Name',
    'Your Supervisor',
  ],
  instructor: ['Dr. Instructor Name', 'Instructor Name'],
  email: ['b25001@students.iitmandi.ac.in', 'you@example.com'],
  course: ['DP 301P: Design Practicum'],
  courseCode: ['IC 152', 'IC 161P'],
  courseName: ['Computing and Data Science', 'Applied Electronics Lab'],
}
const isPlaceholder = (wanted: Wanted, text: string) =>
  text === '' ||
  (PLACEHOLDERS[wanted] ?? []).some(
    item => item.toLowerCase() === text.toLowerCase()
  ) ||
  (wanted === 'roll' && /^[a-z]{0,2}\d{0,2}(?:x{3,}|0{4,})$/i.test(text))

/** Details inside a longer argument: [command, before, the text, after] */
const INSIDE: [string, Wanted, RegExp][] = [
  ['author', 'name', /^(\s*)(First (?:Student|Author))(?=[ ,(])/],
  ['author', 'roll', /^(\s*[^\\(]*\()(B21001)(?=\))/],
  ['author', 'supervisor', /( and )(Supervisor Name)(?=\s*$)/],
  [
    'institute',
    'department',
    /^(\s*)(School of Computing and Electrical Engineering)(?=\s*(?:\\\\|,|$))/,
  ],
]

/** Exact texts of the letter, CV and thesis templates, outside of commands */
const IN_TEXT: [Wanted, RegExp][] = [
  ['name', /(\{\\LARGE\\bfseries )(Your Name)(?=\})/g],
  ['name', /(\\item )(Your Name)(?=, Co-author Name\.)/g],
  ['roll', /(\bRoll number )(B2[25]001)(?![A-Za-z0-9])/g],
  [
    'programme',
    /(\bRoll number [^,\\\n]*, )(B\.Tech \(Computer Science and Engineering\))(?=\\\\)/g,
  ],
  [
    'programme',
    /(\n[ \t]*)(B\.Tech, Computer Science and Engineering)(?= \\textbar\\ Roll number )/g,
  ],
  ['supervisor', /(\{Guide: )(Dr\.\\ Faculty Name)(?=\})/g],
  [
    'email',
    /()(\\href\{mailto:(b2[25]001@students\.iitmandi\.ac\.in)\}\{\3\})/g,
  ],
]

// ------------------------------------------------------------------ places

const DEFINITION =
  /\\(?:(?:new|renew|provide)command\*?|def)\s*(?:\{\s*\\([a-zA-Z]+)\s*\}|\\([a-zA-Z]+))\s*(?=\{)/g
const CALL = new RegExp(
  `\\\\(${[...Object.keys(CALLED), 'institute'].join('|')})(?![a-zA-Z@])`,
  'g'
)
/** Text with commands or several lines in it is more than one detail */
const isSimple = (latex: string) =>
  !/\\[a-zA-Z\\]|#/.test(latex.replace(/\\text[a-z]+\{\}|\\#/g, ''))

type Found = Omit<Place, 'id' | 'line' | 'original'>

type Places = {
  places: Place[]
  /** how many already have the student's own details */
  filled: number
}

export function findPlaces(source: string, details: Details): Places {
  const text = maskHidden(source)
  const found: Found[] = []
  let filled = 0
  const hasHidden = ({ from, to }: { from: number; to: number }) =>
    source.slice(from, to) !== text.slice(from, to)

  const add = (
    wanted: Wanted,
    command: string,
    range: { from: number; to: number },
    {
      before = text.slice(range.from, range.to).trim(),
      write = (latex: string) => latex,
      known = false,
    }: {
      before?: string
      write?: (latex: string) => string
      /** whether it was found by the exact text of a template */
      known?: boolean
    } = {}
  ) => {
    const value = valueOf(wanted, details)
    const now = plain(before)
    if (value && now.toLowerCase() === value.toLowerCase()) {
      filled++
      return
    }
    const isTemplate = known || isPlaceholder(wanted, now)
    // A longer text that has the detail in it, such as "Asha Rao (B25042)"
    if (!isTemplate && value && now.includes(value)) {
      filled++
      return
    }
    if (!isTemplate && !value) return
    if (hasHidden(range)) return
    const overlaps = (item: Found) =>
      item.from < range.to && item.to > range.from
    if (
      found.some(
        item => overlaps(item) && (!isTemplate || item.state === 'placeholder')
      )
    ) {
      return
    }
    if (isTemplate) {
      for (let i = found.length - 1; i >= 0; i--) {
        if (overlaps(found[i])) found.splice(i, 1)
      }
    }
    const after = value ? toLatex(value) : null
    found.push({
      detail: detailOf(wanted),
      command,
      ...range,
      before,
      after,
      insert: after === null ? null : write(after),
      state: isTemplate ? 'placeholder' : 'other',
      // The teacher of a course is often somebody else than the supervisor
      ticked: isTemplate && after !== null && wanted !== 'instructor',
    })
  }

  for (const match of text.matchAll(DEFINITION)) {
    const name = match[1] ?? match[2]
    if (!Object.hasOwn(DEFINED, name.toLowerCase())) continue
    const group = groupAt(text, match.index + match[0].length)
    if (!group || !isSimple(text.slice(group.from, group.to))) continue
    add(DEFINED[name.toLowerCase()], `\\${name}`, group)
  }

  const body = text.search(/\\begin\s*\{document\}/)
  for (const match of text.matchAll(CALL)) {
    const name = match[1]
    let at = afterSpace(text, match.index + match[0].length)
    const short = groupAt(text, at, '[', ']')
    if (short) at = afterSpace(text, short.to + 1)
    const group = groupAt(text, at)
    if (!group) continue
    const argument = text.slice(group.from, group.to)
    // in the text 30\degree{} and 30\degree{C} are temperatures and angles
    const inBody = match.index > body
    const isSign = name === 'degree' ? /^\s*\S{0,3}\s*$/ : /^\s*$/
    if (inBody && name !== 'author' && isSign.test(argument)) continue
    const inner = INSIDE.flatMap(([command, wanted, pattern]) => {
      const part = command === name ? pattern.exec(argument) : null
      if (!part) return []
      const from = group.from + part.index + part[1].length
      return [{ wanted, from, to: from + part[2].length }]
    })
    if (inner.length > 0) {
      for (const { wanted, ...range } of inner) {
        add(wanted, `\\${name}`, range, { known: true })
      }
      continue
    }
    if (name === 'institute' || !isSimple(argument)) continue
    const wanted = CALLED[name]
    const shortText = short ? plain(text.slice(short.from, short.to)) : ''
    if (
      !short ||
      hasHidden({ from: short.from, to: group.from }) ||
      (shortText !== plain(argument) &&
        !isPlaceholder(wanted, shortText) &&
        !(wanted === 'school' && shortText === 'SCEE'))
    ) {
      add(wanted, `\\${name}`, group)
      continue
    }
    // The short form goes with the long one, as in \author[short]{long}
    const shortName =
      wanted === 'school'
        ? toLatex(splitDepartment(tidy(details.department)).short)
        : null
    add(
      wanted,
      `\\${name}`,
      { from: short.from - 1, to: group.to + 1 },
      {
        before: argument.trim(),
        write: latex => {
          const brief = shortName ?? latex
          if (!brief) return `{${latex}}`
          return `[${/[[\]]/.test(brief) ? `{${brief}}` : brief}]{${latex}}`
        },
      }
    )
  }

  for (const [wanted, pattern] of IN_TEXT) {
    for (const match of text.matchAll(pattern)) {
      const from = match.index + match[1].length
      const range = { from, to: from + match[2].length }
      if (wanted === 'email') {
        const address = toAddress(details.email)
        add(wanted, '', range, {
          known: true,
          before: match[3],
          write: latex => `\\href{mailto:${address}}{${latex}}`,
        })
      } else {
        add(wanted, '', range, { known: true })
      }
    }
  }

  found.sort((a, b) => a.from - b.from)
  const counts = new Map<string, number>()
  let line = 1
  let counted = 0
  return {
    filled,
    places: found.map(place => {
      for (; counted < place.from; counted++) {
        if (source.charCodeAt(counted) === 10) line++
      }
      const key = `${place.command}/${place.detail}/${place.before}`
      const nth = counts.get(key) ?? 0
      counts.set(key, nth + 1)
      return {
        ...place,
        line,
        id: `${key}/${nth}`,
        original: source.slice(place.from, place.to),
      }
    }),
  }
}

/**
 * The changes that fill in the chosen places of the text as it is now. Null
 * when one of them is no longer what was shown.
 */
export function fillIn(
  source: string,
  details: Details,
  chosen: Place[],
  before?: Place[]
) {
  const current = findPlaces(source, details).places
  const now = new Map(current.map(place => [place.id, place]))
  const countByKey = (items: Place[]) => {
    const counts = new Map<string, number>()
    for (const item of items) {
      const key = item.id.slice(0, item.id.lastIndexOf('/'))
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }
  const beforeCounts = before ? countByKey(before) : null
  const nowCounts = before ? countByKey(current) : null
  const changes: { from: number; to: number; insert: string }[] = []
  for (const { id, insert, original } of chosen) {
    const key = id.slice(0, id.lastIndexOf('/'))
    if (
      beforeCounts &&
      nowCounts &&
      beforeCounts.get(key) !== nowCounts.get(key)
    ) {
      return null
    }
    const place = now.get(id)
    if (
      !place ||
      place.insert === null ||
      place.insert !== insert ||
      place.original !== original
    ) {
      return null
    }
    changes.push({ from: place.from, to: place.to, insert: place.insert })
  }
  return changes.sort((a, b) => a.from - b.from)
}

// -------------------------------------------------------------- other files

const INCLUDE =
  /\\(?:input|include|subfile)(?![a-zA-Z@])\s*(?:\{([^{}]*)\}|([^\s{}\\]+))/g

const MAX_FILES = 1000

/** The files of a document in the order in which LaTeX reads them */
export function documentFiles(
  root: string,
  read: (path: string) => string | null,
  find: (path: string, from: string) => string | null
) {
  const files = new Map<string, string>()
  const visit = (path: string) => {
    if (files.has(path) || files.size >= MAX_FILES) return
    const text = read(path)
    if (!text) return
    files.set(path, text)
    for (const match of maskHidden(text).matchAll(INCLUDE)) {
      const found = find((match[1] ?? match[2]).trim(), path)
      if (found) visit(found)
    }
  }
  visit(root)
  return files
}
