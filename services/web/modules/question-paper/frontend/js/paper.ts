// A question paper as the window holds it
export type SpaceLook = 'none' | 'blank' | 'lines' | 'box'
export type Space = { look: SpaceLook; cm: number }

/** Where something stands in the versions B, C and D, lowest first */
export type Ranks = [number, number, number]

export type Part = {
  id: string
  text: string
  marks: number
  space: Space
  solution: string
}

export type Option = {
  id: string
  text: string
  isRight: boolean
  ranks: Ranks
}

export type Kind = 'open' | 'choice' | 'truefalse' | 'blank'

export type Question = {
  id: string
  type: 'question'
  kind: Kind
  text: string
  /** Not used when there are parts, which have marks of their own */
  marks: number
  /** Only for 'open' */
  parts: Part[]
  space: Space
  /** Only for 'choice' */
  options: Option[]
  inOneRow: boolean
  /** Only for 'truefalse' */
  isTrue: boolean
  solution: string
  ranks: Ranks
}

export type Section = {
  id: string
  type: 'section'
  title: string
  note: string
}

export type Item = Question | Section

export type Heading = {
  course: string
  title: string
  date: string
  time: string
  /** Empty for the sum of the marks */
  marks: string
  /** One in each line */
  instructions: string
  hasNameLine: boolean
}

export type Paper = {
  heading: Heading
  items: Item[]
  /** 1 to 4 */
  versions: number
  /** The version that is printed: 0 for A */
  printed: number
  mixQuestions: boolean
  mixOptions: boolean
  withSolutions: boolean
  /** Options of \documentclass */
  classOptions: string
  /** Lines of the preamble that somebody added by hand */
  preamble: string
}

export const LETTERS = ['A', 'B', 'C', 'D'] as const
export const MOST_OPTIONS = 8
export const CLASS_OPTIONS = '11pt,a4paper,addpoints'

let lastId = 0
const session = Date.now().toString(36)
export const newId = () => `${session}-${++lastId}`

export type Random = () => number
const ranks = (random: Random): Ranks => [random(), random(), random()]

/** "None of the above" means nothing in the middle */
export const staysLast = (text: string) =>
  /^\s*(?:(?:none|all|both|neither|any|either)\b.*\b(?:above|these|options|them)|none|can(?:not|'t) be determined.*)\s*\.?\s*$/i.test(
    text
  )

const noSpace = (): Space => ({ look: 'none', cm: 3 })

export const newOption = (
  random: Random = Math.random,
  text = '',
  isRight = false
): Option => ({ id: newId(), text, isRight, ranks: ranks(random) })

export const newPart = (text = ''): Part => ({
  id: newId(),
  text,
  marks: 1,
  space: noSpace(),
  solution: '',
})

export function newQuestion(
  kind: Kind,
  random: Random = Math.random
): Question {
  const question: Question = {
    id: newId(),
    type: 'question',
    kind,
    text: '',
    marks: kind === 'open' ? 2 : 1,
    parts: [],
    space: noSpace(),
    options: kind === 'choice' ? [0, 1, 2, 3].map(() => newOption(random)) : [],
    inOneRow: false,
    isTrue: true,
    solution: '',
    ranks: ranks(random),
  }
  spread([question.options], random)
  return question
}

export const newSection = (title: string): Section => ({
  id: newId(),
  type: 'section',
  title,
  note: '',
})

export const newPaper = (): Paper => ({
  heading: {
    course: '',
    title: '',
    date: '',
    time: '',
    marks: '',
    instructions: '',
    hasNameLine: true,
  },
  items: [],
  versions: 1,
  printed: 0,
  mixQuestions: true,
  mixOptions: true,
  withSolutions: false,
  classOptions: CLASS_OPTIONS,
  preamble: '',
})

export const isQuestion = (item: Item): item is Question =>
  item.type === 'question'
export const questionsOf = ({ items }: Pick<Paper, 'items'>) =>
  items.filter(isQuestion)

/** Whole and half marks are what the exam class can add up */
export const cleanMarks = (marks: number) =>
  Number.isFinite(marks)
    ? Math.min(999, Math.max(0, Math.round(marks * 2) / 2))
    : 0

export const hasParts = ({ kind, parts }: Question) =>
  kind === 'open' && parts.length > 0

export const marksOf = (question: Question) =>
  hasParts(question)
    ? question.parts.reduce((sum, { marks }) => sum + marks, 0)
    : question.marks

export const totalMarks = (paper: Pick<Paper, 'items'>) =>
  questionsOf(paper).reduce((sum, question) => sum + marksOf(question), 0)

/** 2.5 as people write it */
export const marksText = (marks: number) =>
  Number.isInteger(marks)
    ? String(marks)
    : `${marks < 1 ? '' : Math.floor(marks)}½`

/** The things in the order of a version; 0 is the order as written */
export function inVersion<T extends { ranks: Ranks; text: string }>(
  list: T[],
  version: number,
  pinsLast = false
): T[] {
  if (version === 0) return list
  const pinned = (item: T) => (pinsLast && staysLast(item.text) ? 1 : 0)
  return [...list].sort(
    (a, b) =>
      pinned(a) - pinned(b) ||
      a.ranks[version - 1] - b.ranks[version - 1] ||
      list.indexOf(a) - list.indexOf(b)
  )
}

/** Questions between two sections, which are mixed among themselves */
export type Group = { section: Section | null; questions: Question[] }

export function groupsOf({ items }: Pick<Paper, 'items'>): Group[] {
  const groups: Group[] = []
  for (const item of items) {
    if (item.type === 'section') groups.push({ section: item, questions: [] })
    else {
      if (groups.length === 0) groups.push({ section: null, questions: [] })
      groups.at(-1)!.questions.push(item)
    }
  }
  return groups
}

/** The paper as it is printed in one of its versions */
export function versionOf(paper: Paper, version: number): Group[] {
  const isMixed = paper.versions > 1
  return groupsOf(paper).map(({ section, questions }) => ({
    section,
    questions: inVersion(
      questions,
      isMixed && paper.mixQuestions ? version : 0
    ).map(question => ({
      ...question,
      options: inVersion(
        question.options,
        isMixed && paper.mixOptions ? version : 0,
        true
      ),
    })),
  }))
}

export type KeyEntry = { number: number; answer: string }

/** The right letters of a version, and True or False */
export function answerKey(paper: Paper, version: number): KeyEntry[] {
  return versionOf(paper, version)
    .flatMap(({ questions }) => questions)
    .flatMap((question, index) => {
      const answer =
        question.kind === 'choice'
          ? question.options
              .flatMap(({ isRight }, at) =>
                isRight ? [String.fromCharCode(65 + at)] : []
              )
              .join(', ')
          : question.kind === 'truefalse'
            ? question.isTrue
              ? 'True'
              : 'False'
            : null
      return answer === null ? [] : [{ number: index + 1, answer }]
    })
}

const order = (list: { ranks: Ranks; text: string }[], version: number) =>
  inVersion(list, version)
    .map(item => list.indexOf(item))
    .join()

/** Gives each list a new order in B, C and D, all different if they can be */
function spread(lists: { ranks: Ranks; text: string }[][], random: Random) {
  for (const list of lists) {
    if (list.length < 2) continue
    for (const version of [1, 2, 3]) {
      const before = Array.from({ length: version }, (_, v) => order(list, v))
      for (let attempt = 0; attempt < 30; attempt++) {
        for (const item of list) item.ranks[version - 1] = random()
        if (!before.includes(order(list, version))) break
      }
    }
  }
}

/** The paper with new orders for its versions */
export function shuffle(paper: Paper, random: Random = Math.random): Paper {
  const items = paper.items.map(item =>
    item.type === 'section'
      ? item
      : {
          ...item,
          ranks: [...item.ranks] as Ranks,
          options: item.options.map(option => ({
            ...option,
            ranks: [...option.ranks] as Ranks,
          })),
        }
  )
  const mixed = { ...paper, items }
  spread(
    [
      ...groupsOf(mixed).map(({ questions }) => questions),
      ...questionsOf(mixed).map(({ options }) => options),
    ],
    random
  )
  return mixed
}

/** Moves an item to the place that another has now */
export function moveItem<T extends { id: string }>(
  list: T[],
  id: string,
  to: number
): T[] {
  const from = list.findIndex(item => item.id === id)
  if (from === -1 || to < 0 || to >= list.length || from === to) return list
  const moved = [...list]
  const [item] = moved.splice(from, 1)
  moved.splice(to, 0, item)
  return moved
}

export function copyOf(item: Item): Item {
  return item.type === 'section'
    ? { ...item, id: newId() }
    : {
        ...item,
        id: newId(),
        ranks: [...item.ranks],
        parts: item.parts.map(part => ({ ...part, id: newId() })),
        options: item.options.map(option => ({
          ...option,
          id: newId(),
          ranks: [...option.ranks],
        })),
      }
}

export type Advice =
  | 'no-text'
  | 'few-options'
  | 'no-right'
  | 'same-options'
  | 'no-blank'

/** What is probably not finished in a question */
export function adviceFor(question: Question): Advice | null {
  if (question.text.trim() === '' && !question.parts.some(part => part.text)) {
    return 'no-text'
  }
  if (question.kind === 'blank' && !question.text.includes('[[')) {
    return 'no-blank'
  }
  if (question.kind !== 'choice') return null
  const texts = question.options.map(({ text }) => text.trim())
  if (texts.length < 2 || texts.some(text => text === '')) return 'few-options'
  if (new Set(texts).size < texts.length) return 'same-options'
  return question.options.some(({ isRight }) => isRight) ? null : 'no-right'
}

/** Whether nothing was written yet */
export const isUntouched = ({ heading, items }: Paper) =>
  items.length === 0 &&
  Object.values(heading).every(
    value => typeof value === 'boolean' || value.trim() === ''
  )
