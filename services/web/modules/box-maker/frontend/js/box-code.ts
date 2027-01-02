import {
  documentBodyStart,
  ensurePackage,
  lineChanges,
  maskComments,
  narrowChanges,
  TextChange,
} from '../../../page-setup/frontend/js/preamble'
import {
  documentEnd,
  outsideBlocks,
} from '../../../iitmandi-logo/frontend/js/logo-insertion'
import {
  environmentAt,
  tokens,
} from '../../../table-fit/frontend/js/latex-tokens'
import { captionCode } from '../../../figure-grid/frontend/js/grid-code'
import { BoxKind, ColourBox, Statement, STATEMENTS } from './kinds'
import type { Environment, ProjectBoxes } from './project-boxes'

/** How a new kind of statement is counted */
export type Numbering = 'own' | 'section' | 'shared' | 'none'

export type BoxInput = {
  kind: BoxKind
  /** Text with math between dollar signs */
  title: string
  /** LaTeX as it stands in the document */
  body: string
  numbering: Numbering
  /** Without one there is no \label */
  label: string
  /** Whether a slide has to be made around it */
  needsFrame: boolean
}

export type Plan = {
  code: string
  /** Packages that are missing, in order */
  packages: string[]
  /** Lines for the preamble after the packages */
  definitions: string[]
  /** The environment that is used */
  env: string
  /** Whether the project had it */
  isReused: boolean
  hasNumber: boolean
  takesTitle: boolean
}

const ofKind = (
  { word, aliases }: Statement,
  { environments }: ProjectBoxes
): Environment | undefined => {
  const all = [...environments.values()].filter(({ isUsable }) => isUsable)
  const sameWord = (environment: Environment) =>
    environment.word.toLowerCase() === word.toLowerCase()
  return (
    all.find(item => aliases.test(item.name) && sameWord(item)) ??
    all.find(sameWord) ??
    all.find(item => aliases.test(item.name) && item.word === '')
  )
}

/** The environment of the project for this kind, if it has one */
export function existingFor(
  kind: BoxKind,
  project: ProjectBoxes
): Environment | undefined {
  if (kind.family === 'statement') return ofKind(kind, project)
  const found = project.environments.get(kind.env)
  return found?.isUsable ? found : undefined
}

/** A statement of the project with a number, which a new one can share */
export function counterToShare(project: ProjectBoxes): Environment | undefined {
  if (project.beamer) return undefined
  const numbered = [...project.environments.values()].filter(
    ({ counter }) => counter !== null
  )
  return (
    numbered.find(({ name, word }) =>
      [name, word].some(text => STATEMENTS[0].aliases.test(text))
    ) ?? numbered[0]
  )
}

/** The numbering that suits the document when nothing was chosen */
export function usualNumbering(project: ProjectBoxes): Numbering {
  if (counterToShare(project)) return 'shared'
  return project.hasChapters || project.hasSections ? 'section' : 'own'
}

function letterSuffix(index: number): string {
  let value = index
  let suffix = ''
  do {
    suffix = String.fromCharCode(97 + (value % 26)) + suffix
    value = Math.floor(value / 26) - 1
  } while (value >= 0)
  return suffix
}

function freeName(name: string, { environments, names }: ProjectBoxes) {
  let free = name
  for (let i = 0; environments.has(free) || names.has(free); i++) {
    free = `${name}${letterSuffix(i)}`
  }
  return free
}

function newStatement(
  kind: Statement,
  numbering: Numbering,
  project: ProjectBoxes
): Pick<Plan, 'env' | 'packages' | 'definitions' | 'hasNumber'> {
  const hasNtheorem = project.packages.has('ntheorem')
  const packages =
    hasNtheorem || project.packages.has('amsthm') || project.beamer
      ? []
      : ['amsthm']
  const env = freeName(kind.env, project)
  if (kind.style === 'proof') {
    return {
      env,
      packages,
      definitions: hasNtheorem ? [`\\newtheorem*{${env}}{Proof}`] : [],
      hasNumber: false,
    }
  }
  const shared = counterToShare(project)
  const within = project.hasChapters ? 'chapter' : 'section'
  const line =
    numbering === 'none'
      ? `\\newtheorem*{${env}}{${kind.word}}`
      : numbering === 'shared' && shared
        ? `\\newtheorem{${env}}[${shared.counter}]{${kind.word}}`
        : numbering === 'section'
          ? `\\newtheorem{${env}}{${kind.word}}[${within}]`
          : `\\newtheorem{${env}}{${kind.word}}`
  // the style stays for all lines after it
  const needsStyle =
    !hasNtheorem &&
    kind.style !== project.styleAtEnd &&
    (kind.style !== 'plain' || project.hasTheoremStyle)
  return {
    env,
    packages,
    definitions: [
      ...(needsStyle ? [`\\theoremstyle{${kind.style}}`] : []),
      line,
    ],
    hasNumber: numbering !== 'none',
  }
}

function newColourBox(
  { env: usual, word, frame, back }: ColourBox,
  project: ProjectBoxes
) {
  const env = freeName(usual, project)
  const { libraries } = project
  const hasBreakable = ['breakable', 'most', 'many', 'all'].some(name =>
    libraries.has(name)
  )
  return {
    env,
    packages: project.packages.has('tcolorbox') ? [] : ['tcolorbox'],
    definitions: [
      ...(hasBreakable ? [] : ['\\tcbuselibrary{breakable}']),
      `\\newtcolorbox{${env}}[1][${word}]{breakable, title={#1}, fonttitle=\\bfseries,`,
      `  colback=${back}, colframe=${frame}}`,
    ],
  }
}

const TO_WRITE = '% write here'

/** The LaTeX of the box, and what the preamble has to get for it */
export function planBox(
  { kind, title, body, numbering, label, needsFrame }: BoxInput,
  project: ProjectBoxes
): Plan {
  const text = body.trim() === '' ? TO_WRITE : body.replace(/^\s*\n|\s+$/g, '')
  const heading = title.trim() === '' ? '' : captionCode(title)
  const inFrame = (lines: string[]) =>
    needsFrame ? ['\\begin{frame}', ...lines, '\\end{frame}'] : lines
  const option = heading
    ? /[[\]]/.test(heading)
      ? `[{${heading}}]`
      : `[${heading}]`
    : ''

  const existing = existingFor(kind, project)
  if (project.beamer && !existing) {
    const env = kind.family === 'colour' ? kind.block : 'block'
    return {
      code: inFrame([
        `\\begin{${env}}{${heading || kind.word}}`,
        text,
        `\\end{${env}}`,
      ]).join('\n'),
      packages: [],
      definitions: [],
      env,
      isReused: true,
      hasNumber: false,
      takesTitle: true,
    }
  }

  const made = existing
    ? {
        env: existing.name,
        packages: [] as string[],
        definitions: [] as string[],
        hasNumber: existing.counter !== null,
      }
    : kind.family === 'statement'
      ? newStatement(kind, numbering, project)
      : { ...newColourBox(kind, project), hasNumber: false }
  const style = existing?.title ?? 'option'
  const name = made.hasNumber ? label.trim() : ''
  // a [ at the start of the text would be read as the title
  const isOption =
    style !== 'tcbtheorem' && !option && !name && text.trimStart()[0] === '['
  const start =
    style === 'tcbtheorem'
      ? `\\begin{${made.env}}{${heading}}{${name || ''}}`
      : `\\begin{${made.env}}${style === 'option' ? option : ''}${name ? `\\label{${name}}` : ''}`
  return {
    ...made,
    code: inFrame([
      start,
      isOption ? `{}${text}` : text,
      `\\end{${made.env}}`,
    ]).join('\n'),
    isReused: existing !== undefined,
    takesTitle: style !== 'none',
  }
}

/** A label such as thm:pythagoras that the project does not have */
export function freeLabel(kind: BoxKind, title: string, taken: Set<string>) {
  if (kind.family !== 'statement' || !kind.label) return ''
  const words = title
    .replace(/\$[^$]*\$/g, ' ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .match(/[a-z\d]+/g)
  const base = `${kind.label}:${words ? words.slice(0, 4).join('-') : 'name'}`
  let label = base
  for (let i = 2; taken.has(label); i++) label = `${base}-${i}`
  return label
}

export type WrapProblem = 'preamble' | 'place' | 'cut' | 'heading' | 'float'

// Environments that text with a box can be in
const HOLDS = /^(?:itemize|enumerate|description|tcolorbox)$/

/**
 * Whether a box can be put around a part of the text: null, or what is in the
 * way. 'cut' is for a part that starts or ends in the middle of something.
 */
export function wrapProblem(
  doc: string,
  from: number,
  to: number
): WrapProblem | null {
  const bodyStart = documentBodyStart(doc)
  const start = bodyStart === -1 ? 0 : doc.indexOf('}', bodyStart) + 1
  const end = bodyStart === -1 ? -1 : documentEnd(doc, bodyStart)
  if (from < start || (end !== -1 && to > end)) return 'preamble'
  const part = doc.slice(from, to)
  const open: string[] = []
  let dollars = ''
  let items = false
  let jump = 0
  for (const token of tokens(part)) {
    if (token.from < jump) continue
    if (token.type === 'open') open.push('{')
    else if (token.type === 'close') {
      if (open.pop() !== '{') return 'cut'
    } else if (token.type === 'dollar') {
      if (dollars) dollars = ''
      else dollars = '$'
    } else if (token.type === 'symbol' && /[[\]()]/.test(token.name)) {
      if (/[[(]/.test(token.name)) open.push(token.name)
      else {
        const last = open.pop()
        if (last !== (token.name === ']' ? '[' : '(')) return 'cut'
      }
    } else if (token.type === 'command') {
      const named = environmentAt(part, token.to)
      if (token.name === 'begin' && named) {
        if (named.name === 'frame') return 'heading'
        open.push(named.name)
        if (/^(?:[vV]erbatim\*?|lstlisting|minted|comment)$/.test(named.name)) {
          const close = part.indexOf(`\\end{${named.name}}`, named.end)
          if (close === -1) return 'cut'
          jump = close
        } else jump = named.end
      } else if (token.name === 'end' && named) {
        if (open.pop() !== named.name) return 'cut'
        jump = named.end
      } else if (token.name === 'item' && open.length === 0) items = true
      else if (/^(?:chapter|part|frametitle)$/.test(token.name))
        return 'heading'
    }
  }
  if (open.length > 0 || dollars || items) return 'cut'
  const text = end === -1 ? doc : doc.slice(0, end)
  const lineStart = doc.lastIndexOf('\n', from - 1) + 1
  if (/^(?:[^\\%]|\\.)*%/.test(doc.slice(lineStart, from))) return 'place'
  // a selection that ends in a comment would take the \end with it: the end
  // goes on a line of its own, so only the outside counts
  return outsideBlocks(text, start, from, HOLDS) === from &&
    outsideBlocks(text, start, to, HOLDS) === to
    ? null
    : 'place'
}

const FLOATS =
  /\\begin\s*\{(?:sideways)?(?:figure|table|algorithm)\*?\}(?!\s*\[[^\]]*H)|\\(?:marginpar|todo)(?![a-zA-Z])(?!\s*\[[^\]]*inline)/

/** Whether the box would lose a figure or a margin note: LaTeX gives an error */
export function losesFloat(
  kind: BoxKind,
  selection: string,
  project: ProjectBoxes
) {
  const isColoured =
    kind.family === 'colour' ||
    existingFor(kind, project)?.title === 'tcbtheorem'
  return !project.beamer && isColoured && FLOATS.test(maskComments(selection))
}

/** Takes the white space at both ends out of a range */
export function trimmed(doc: string, from: number, to: number) {
  const text = doc.slice(from, to)
  if (text.trim() === '') return { from, to: from }
  return {
    from: from + text.length - text.trimStart().length,
    to: to - (text.length - text.trimEnd().length),
  }
}

/**
 * The preamble with what the plan needs: packages after the others, and the
 * definitions just before \begin{document}. Without a preamble nothing.
 */
export function preambleFor(
  doc: string,
  { packages, definitions }: Pick<Plan, 'packages' | 'definitions'>
): TextChange[] {
  let text = doc
  for (const name of packages) text = ensurePackage(text, name)
  const at = documentBodyStart(text)
  const hasClass = /\\documentclass(?![a-zA-Z])/.test(
    maskComments(text.slice(0, Math.max(at, 0)))
  )
  if (definitions.length > 0 && at !== -1 && hasClass) {
    const lineStart = text.lastIndexOf('\n', at - 1) + 1
    const alone = text.slice(lineStart, at).trim() === ''
    const lines = `${definitions.join('\n')}\n`
    text = alone
      ? text.slice(0, lineStart) + lines + text.slice(lineStart)
      : `${text.slice(0, at)}\n${lines}${text.slice(at)}`
  }
  return narrowChanges(doc, lineChanges(doc, text))
}

/** The changes that put `code` in the place of a part of the text */
export function wrapChanges(
  doc: string,
  from: number,
  to: number,
  code: string,
  preamble: TextChange[]
): { changes: TextChange[]; cursor: number } {
  const lineStart = doc.lastIndexOf('\n', from - 1) + 1
  const newline = doc.indexOf('\n', to)
  const lineEnd = newline === -1 ? doc.length : newline
  const before = doc.slice(lineStart, from).trim() !== '' ? '\n' : ''
  const after = doc.slice(to, lineEnd).trim() !== '' ? '\n' : ''
  const shift = preamble.reduce(
    (total, change) =>
      change.to <= from
        ? total + change.insert.length - (change.to - change.from)
        : total,
    0
  )
  return {
    changes: [...preamble, { from, to, insert: before + code + after }],
    cursor: from + shift + before.length + code.length,
  }
}
