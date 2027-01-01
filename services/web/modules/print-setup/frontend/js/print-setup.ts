// Reads and changes how a document is printed: one or two sides, the room for
// the binding, where chapters begin, and a copy for proofreading.
import {
  documentBodyStart,
  hasPageSetup,
  readPageSetup,
} from '../../../page-setup/frontend/js/preamble'
import {
  addAfter,
  addToEnd,
  changeList,
  classOf,
  commandsOf,
  keyOf,
  loadOf,
  packagesIn,
  readable,
  splice,
  splitList,
  type Command,
} from '../../../language-setup/frontend/js/preamble-scan'

export type Proof = {
  margin: boolean
  spacing: boolean
  numbers: boolean
  pictures: 'colour' | 'grey' | 'frames'
}

export type PrintSetup = {
  twoSides: boolean
  /** In millimetres; null when the document has a length that is no number */
  binding: number | null
  chaptersRight: boolean
  /** null while the proofreading copy is off */
  proof: Proof | null
}

export type PrintInfo = {
  setup: PrintSetup
  /** Whether the document has chapters */
  hasChapters: boolean
  /** Whether its margins have to be written anew to make room for a binding */
  losesMargins: boolean
}

export type Unreadable =
  /** no \documentclass in this file */
  | 'no-preamble'
  /** slides and posters lay out their own pages */
  | 'own-pages'
  /** one of the two lines around the proofreading copy is gone */
  | 'broken-proof'

export const DEFAULT_PROOF: Proof = {
  margin: true,
  spacing: true,
  numbers: true,
  pictures: 'grey',
}
export const MAX_BINDING = 25

const TWO_SIDED_CLASSES = /^(?:book|memoir|scrbook|amsbook|tufte-book)$/
const RIGHT_CLASSES = /^(?:book|memoir|scrbook|amsbook)$/
const CHAPTER_CLASSES =
  /^(?:report|book|memoir|scrreprt|scrbook|amsbook|iitmandi-thesis|extreport|extbook)$/
const KOMA = /^scr(?:artcl|reprt|book)$/
/** Classes that set their margins without the geometry package */
const PLAIN_CLASSES =
  /^(?:article|report|book|ext(?:article|report|book)|proc|memoir|ams(?:art|book))$/

const PROOF_BEGIN =
  '% Proofreading copy: take these lines away before the final print'
const PROOF_END = '% End of the proofreading copy'

/** Stands above lines that were written only to make room for the binding */
const BINDING_NOTE = '% Room for the binding'
const BINDING_LINES = new RegExp(
  `^${BINDING_NOTE}\\n\\\\usepackage\\{geometry\\}\\n\\\\geometry\\{[^{}\\n]*\\}[ \\t]*(?:\\n|$)`,
  'm'
)

const TO_MM: Record<string, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72.27,
  bp: 25.4 / 72,
}

function toMillimetres(length: string) {
  const match = /^\{?\s*(\d*\.?\d+)\s*(mm|cm|in|pt|bp)\s*\}?$/.exec(
    length.trim()
  )
  if (!match) return null
  return Math.round(Number(match[1]) * TO_MM[match[2]] * 10) / 10
}

// ------------------------------------------------------------------- reading

type Place = { command: Command; from: number; to: number; text: string }

/** The option lists that the geometry package reads */
const geometryLists = (commands: Command[]): Place[] =>
  commands.flatMap(command => {
    if (command.name === 'geometry' && command.groups[0]) {
      return [{ command, ...command.groups[0] }]
    }
    const isLoad =
      packagesIn(command).includes('geometry') &&
      packagesIn(command).length === 1
    return isLoad && command.options ? [{ command, ...command.options }] : []
  })

const valueOf = (option: string) => option.slice(option.indexOf('=') + 1)
const isBinding = (option: string) => keyOf(option) === 'bindingoffset'
const isBcor = (option: string) => keyOf(option) === 'BCOR'
const isSides = (option: string) => /^(?:one|two)side$/.test(keyOf(option))
/** The geometry package switches the two sides on as well */
const isGeometrySides = (option: string) =>
  /^(?:twoside|asymmetric)$/.test(keyOf(option))
const isOpen = (option: string) =>
  /^(?:open(?:right|any|left)|open)$/.test(keyOf(option))

/** Where the lines of the proofreading copy are, null without, -1 if broken */
function proofPlace(text: string) {
  const end = documentBodyStart(text)
  const preamble = end === -1 ? text : text.slice(0, end)
  const from = preamble.indexOf(PROOF_BEGIN)
  const last = preamble.lastIndexOf(PROOF_END)
  if (from === -1 && last === -1) return null
  if (from === -1 || last < from) return 'broken' as const
  const newline = text.indexOf('\n', last)
  return { from, to: newline === -1 ? text.length : newline + 1 }
}

function readProof(text: string): Proof | null {
  const place = proofPlace(text)
  if (!place || place === 'broken') return null
  const block = text.slice(place.from, place.to)
  return {
    margin: block.includes('\\geometry{'),
    spacing: /\\doublespacing|\\DoubleSpacing/.test(block),
    numbers: block.includes('\\linenumbers'),
    pictures: block.includes('{gray}')
      ? 'grey'
      : block.includes('draft')
        ? 'frames'
        : 'colour',
  }
}

/** The text without the lines of the proofreading copy */
function withoutProof(text: string) {
  const place = proofPlace(text)
  return place && place !== 'broken'
    ? splice(text, place.from, place.to, '')
    : text
}

/**
 * How the document is printed now. `more` is the text of the other files,
 * which may have the chapters and the class.
 */
export function readPrintSetup(
  text: string,
  more = ''
): PrintInfo | Unreadable {
  const page = readPageSetup(text)
  if (!page) return 'no-preamble'
  if (!hasPageSetup(page.documentClass)) return 'own-pages'
  if (proofPlace(text) === 'broken') return 'broken-proof'
  const bare = withoutProof(text)
  const commands = commandsOf(bare)
  const { name, options } = classOf(commands)

  let twoSides = TWO_SIDED_CLASSES.test(name)
  const inGeometry = geometryLists(commands).flatMap(({ text }) =>
    splitList(text)
  )
  for (const option of [
    ...options.filter(isSides),
    ...inGeometry.filter(isGeometrySides),
  ]) {
    twoSides =
      keyOf(option) !== 'oneside' && !/=\s*(?:false|no|off)/.test(option)
  }
  let chaptersRight = RIGHT_CLASSES.test(name)
  for (const option of options.filter(isOpen)) {
    chaptersRight = option === 'openright' || valueOf(option).trim() === 'right'
  }
  const lengths = [...options.filter(isBcor), ...inGeometry.filter(isBinding)]
  const binding =
    lengths.length === 0 ? 0 : toMillimetres(valueOf(lengths.at(-1)!))
  return {
    setup: { twoSides, binding, chaptersRight, proof: readProof(text) },
    hasChapters:
      CHAPTER_CLASSES.test(name) ||
      /\\chapter\b/.test(readable(text)) ||
      /\\chapter\b/.test(more),
    losesMargins: !KOMA.test(name) && !knowsGeometry(commands, name, more),
  }
}

/** Whether the margins of the document are those of the geometry package */
function knowsGeometry(commands: Command[], className: string, more: string) {
  return (
    Boolean(loadOf(commands, 'geometry')) ||
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{geometry\}/.test(
      more
    ) ||
    !PLAIN_CLASSES.test(className)
  )
}

// ------------------------------------------------------------------ changing

function changeClassOptions(
  text: string,
  drop: (option: string) => boolean,
  add: string[]
) {
  const { command } = classOf(commandsOf(text))
  if (!command) return text
  if (!command.options) {
    const at = command.from + '\\documentclass'.length
    return add.length ? splice(text, at, at, `[${add.join(',')}]`) : text
  }
  const { from, to } = command.options
  const list = changeList(text.slice(from, to), drop, add)
  return list.trim() === ''
    ? splice(text, from - 1, to + 1, '')
    : splice(text, from, to, list)
}

function setTwoSides(text: string, twoSides: boolean) {
  text = dropFromGeometry(text, isGeometrySides)
  const { name } = classOf(commandsOf(text))
  const isDefault = TWO_SIDED_CLASSES.test(name) === twoSides
  return changeClassOptions(
    text,
    isSides,
    isDefault ? [] : [twoSides ? 'twoside' : 'oneside']
  )
}

function setChaptersRight(text: string, right: boolean) {
  const { name } = classOf(commandsOf(text))
  const isDefault = RIGHT_CLASSES.test(name) === right
  const option = KOMA.test(name)
    ? `open=${right ? 'right' : 'any'}`
    : right
      ? 'openright'
      : 'openany'
  return changeClassOptions(text, isOpen, isDefault ? [] : [option])
}

/** Takes a command out, with its line when nothing else is on it */
function removeCommand(text: string, { from, to }: Command) {
  const start = text.lastIndexOf('\n', from - 1) + 1
  const newline = text.indexOf('\n', to)
  const end = newline === -1 ? text.length : newline
  return (text.slice(start, from) + text.slice(to, end)).trim() === ''
    ? splice(text, start, newline === -1 ? end : end + 1, '')
    : splice(text, from, to, '')
}

/** Takes options out of every list that the geometry package reads */
function dropFromGeometry(text: string, drop: (option: string) => boolean) {
  for (;;) {
    const list = geometryLists(commandsOf(text)).find(({ text }) =>
      splitList(text).some(drop)
    )
    if (!list) break
    const next = changeList(text.slice(list.from, list.to), drop, [])
    text =
      next.trim() !== ''
        ? splice(text, list.from, list.to, next)
        : list.command.name === 'geometry'
          ? removeCommand(text, list.command)
          : splice(text, list.from - 1, list.to + 1, '')
  }
  return text
}

function setBinding(text: string, binding: number, more: string) {
  // what is there goes first, wherever it is
  text = text.replace(BINDING_LINES, '')
  text = changeClassOptions(text, isBcor, [])
  text = dropFromGeometry(text, isBinding)
  if (binding === 0) return text

  const option = `bindingoffset=${binding}mm`
  const commands = commandsOf(text)
  const { name, command } = classOf(commands)
  const list = geometryLists(commands).at(-1)
  if (list) {
    const next = changeList(text.slice(list.from, list.to), () => false, [
      option,
    ])
    return splice(text, list.from, list.to, next)
  }
  const load = loadOf(commands, 'geometry')
  if (load) return addAfter(text, load, [`\\geometry{${option}}`])
  if (KOMA.test(name)) {
    return changeClassOptions(text, () => false, [`BCOR=${binding}mm`])
  }
  if (knowsGeometry(commands, name, more)) {
    // the class loads it, and would not take other options for it
    return addAfter(text, command!, [
      BINDING_NOTE,
      '\\usepackage{geometry}',
      `\\geometry{${option}}`,
    ])
  }
  const lines = [
    BINDING_NOTE,
    '\\usepackage{geometry}',
    `\\geometry{margin=25mm,${option}}`,
  ]
  // after margins that were set by hand, which would win otherwise
  return readPageSetup(text)?.setup.margin === 'custom'
    ? (addToEnd(text, lines) ?? text)
    : addAfter(text, command!, lines)
}

const GREY_PICTURES = [
  '\\usepackage{tikz}',
  '\\selectcolormodel{gray}',
  '\\convertcolorsUtrue',
  '\\NewCommandCopy\\colourpicture\\includegraphics',
  '\\RenewDocumentCommand\\includegraphics{s O{} m}{%',
  '  \\sbox0{\\IfBooleanTF{#1}{\\colourpicture*}{\\colourpicture}[#2]{#3}}%',
  '  \\mbox{\\rlap{\\usebox0}\\pgfpicture',
  '    \\pgfpathrectangle{\\pgfpoint{0pt}{-\\dp0}}{\\pgfpoint{\\wd0}{\\ht0+\\dp0}}%',
  '    \\pgfsetblendmode{saturation}\\color{gray}\\pgfusepath{fill}%',
  '    \\pgfsetbaseline{0pt}\\endpgfpicture}}',
]

export function proofLines(proof: Proof, documentClass: string) {
  const isMemoir = documentClass === 'memoir'
  return [
    PROOF_BEGIN,
    ...(proof.margin
      ? [
          '\\usepackage{geometry}',
          '\\geometry{hdivide={20mm,*,60mm},marginparwidth=45mm}',
        ]
      : []),
    ...(proof.spacing
      ? isMemoir
        ? ['\\DoubleSpacing']
        : ['\\usepackage{setspace}', '\\doublespacing']
      : []),
    ...(proof.numbers ? ['\\usepackage{lineno}', '\\linenumbers'] : []),
    ...(proof.pictures === 'grey' ? GREY_PICTURES : []),
    ...(proof.pictures === 'frames'
      ? ['\\usepackage{graphicx}', '\\setkeys{Gin}{draft}']
      : []),
    PROOF_END,
  ]
}

/** Whether the copy would differ from the document at all */
export const isEmptyProof = ({ margin, spacing, numbers, pictures }: Proof) =>
  !margin && !spacing && !numbers && pictures === 'colour'

/**
 * The document with the chosen settings. Only what differs from the settings
 * in use is touched.
 */
export function applyPrintSetup(
  text: string,
  wanted: PrintSetup,
  more = ''
): string {
  const info = readPrintSetup(text, more)
  if (typeof info === 'string') return text
  const { setup: now, hasChapters } = info
  const place = proofPlace(text)
  const oldProof =
    place && place !== 'broken' ? text.slice(place.from, place.to) : ''
  let next = withoutProof(text)
  if (wanted.twoSides !== now.twoSides) {
    next = setTwoSides(next, wanted.twoSides)
  }
  if (!wanted.twoSides && now.twoSides) {
    // on one side every chapter begins on the front of a sheet
    next = changeClassOptions(next, isOpen, [])
  } else if (
    hasChapters &&
    wanted.twoSides &&
    wanted.chaptersRight !== now.chaptersRight
  ) {
    next = setChaptersRight(next, wanted.chaptersRight)
  }
  if (wanted.binding !== null && wanted.binding !== now.binding) {
    next = setBinding(next, wanted.binding, more)
  }
  const { proof } = wanted
  if (!proof || isEmptyProof(proof)) return next
  const isSame = JSON.stringify(proof) === JSON.stringify(now.proof)
  const { name } = classOf(commandsOf(next))
  return (
    addToEnd(
      next,
      // lines that somebody changed by hand stay as they are
      isSame ? [oldProof.replace(/\n$/, '')] : proofLines(proof, name)
    ) ?? next
  )
}
