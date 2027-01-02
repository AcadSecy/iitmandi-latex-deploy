import { groupAt, tokens } from '../../../table-fit/frontend/js/latex-tokens'
import {
  documentBodyStart,
  maskComments,
  splitList,
} from '../../../page-setup/frontend/js/preamble'
import { PACKAGES, PackageInfo } from './content/packages'
import { REAL_PACKAGES } from './content/real-packages'
import {
  AFTER_HYPERREF,
  CLASHES,
  CLASS_CLASHES,
  CLASS_LOADS,
  ORDER,
  PACKAGE_LOADS,
  SAME_JOB,
  TAKES_LATE_OPTIONS,
} from './content/relations'
import { Info } from './entry'
import { infoFor, readArguments, Value } from './read-latex'

export const packageInfo = new Map<string, PackageInfo>(
  PACKAGES.map(item => [item.name, item])
)

// Where CTAN keeps a package under another name
const CTAN: Record<string, string> = {
  algorithm: 'algorithms',
  algorithmic: 'algorithms',
  algpseudocode: 'algorithmicx',
  amssymb: 'amsfonts',
  amsthm: 'amscls',
  lmodern: 'lm',
  mathptmx: 'psnfss',
  mathpazo: 'psnfss',
  newtxmath: 'newtx',
  newtxtext: 'newtx',
  nicefrac: 'units',
  nccmath: 'ncctools',
  subcaption: 'caption',
  tikz: 'pgf',
  titletoc: 'titlesec',
}

/** The address of the page about a package, for real packages only */
export function ctanPage(name: string): string | null {
  if (Object.hasOwn(CTAN, name)) return `ctan.org/pkg/${CTAN[name]}`
  return name && REAL_PACKAGES.has(name) ? `ctan.org/pkg/${name}` : null
}

export type Note = {
  /** Something that gives an error or a wrong result, or only a hint */
  isProblem: boolean
  /** Key of the sentence, or of a sentence that the reason follows */
  key: string
  values?: Record<string, string | number>
  reason?: string
}

export type PreambleLine = {
  kind: 'command' | 'comment' | 'other'
  from: number
  to: number
  /** Counted from 1 */
  line: number
  source: string
  name: string
  info: Info | null
  values: Value[]
  /** The packages that the line loads */
  packages: string[]
  options: string
  notes: Note[]
  /** Whether the same line stands above, so that it can be removed */
  isDuplicate: boolean
}

const isLoad = (name: string) =>
  name === 'usepackage' || name === 'RequirePackage'

/** Every line of the preamble in order, without the empty ones */
export function readPreamble(text: string): PreambleLine[] {
  const start = documentBodyStart(text)
  const end = start === -1 ? text.length : start
  const result: PreambleLine[] = []
  let line = 1
  let counted = 0
  const add = (
    kind: PreambleLine['kind'],
    from: number,
    to: number,
    more: Partial<PreambleLine> = {}
  ) => {
    for (; counted < from; counted++) if (text[counted] === '\n') line++
    result.push({
      kind,
      from,
      to,
      line,
      source: text.slice(from, to),
      name: '',
      info: null,
      values: [],
      packages: [],
      options: '',
      notes: [],
      isDuplicate: false,
      ...more,
    })
  }
  let at = 0
  while (at < end) {
    const { value: token } = tokens(text, at, end).next()
    if (!token) break
    at = Math.max(token.to, at + 1)
    if (token.type === 'space') continue
    const last = result[result.length - 1]
    if (token.type === 'comment') {
      // a comment behind a command belongs to its line
      const lineStart = text.lastIndexOf('\n', token.from - 1) + 1
      if (text.slice(lineStart, token.from).trim() !== '') continue
      if (
        last?.kind === 'comment' &&
        /^\s*$/.test(text.slice(last.to, token.from))
      ) {
        last.to = token.to
        last.source = text.slice(last.from, last.to)
      } else add('comment', token.from, token.to)
    } else if (token.type === 'command') {
      const info = infoFor('command', token.name) ?? null
      let { values, end: to } = readArguments(text, token.to, info?.args)
      if (token.name === 'def') to = definitionEnd(text, token.to)
      else if (token.name === 'let') {
        to =
          token.to +
          (/^\s*\\[a-zA-Z@]+\s*=?\s*(?:\\[a-zA-Z@]+|\S)?/.exec(
            text.slice(token.to, token.to + 120)
          )?.[0].length ?? 0)
      } else if (
        values.length === 0 &&
        (!info || /^[^\S\n]*=/.test(text.slice(to, to + 20)))
      ) {
        // a setting such as \parindent=0pt goes on to the end of the line
        const rest = /^[^\S\n]*=?[^\n%\\{}]*/.exec(text.slice(to, to + 200))![0]
        to += rest.trimEnd().length
      } else if (
        token.name === 'titleformat' ||
        token.name === 'titlespacing'
      ) {
        to = readArguments(text, token.to).end
      }
      to = Math.min(to, end)
      const isPackage = isLoad(token.name)
      const needed = values.find(({ info }) => info?.kind === 'needed')
      const option = values.find(({ info }) => info?.kind === 'optional')
      add('command', token.from, to, {
        name: token.name,
        info,
        values,
        packages:
          isPackage && needed
            ? splitList(maskComments(needed.text)).filter(name =>
                /^[\w-]+$/.test(name)
              )
            : [],
        options: isPackage && option ? option.text.trim() : '',
      })
      at = Math.max(to, token.to)
    } else {
      const newline = text.indexOf('\n', token.from)
      const to = Math.min(newline === -1 ? end : newline, end)
      const group = token.type === 'open' ? groupAt(text, token.from) : null
      add('other', token.from, Math.min(group?.end ?? to, end))
      at = result[result.length - 1].to
    }
  }
  return result
}

// \def\name#1#2{...}
function definitionEnd(text: string, at: number) {
  const head = /^\s*\\(?:[a-zA-Z@]+|[^a-zA-Z])[^{}\n]*/.exec(
    text.slice(at, at + 200)
  )
  if (!head) return at
  const end = at + head[0].length
  return groupAt(text, end)?.end ?? end
}

/** The lines between \if... and \fi: only one of the branches is read */
function inBranches(lines: PreambleLine[]) {
  const result = new Set<PreambleLine>()
  const open: number[] = []
  lines.forEach(({ name }, index) => {
    if (/^if/.test(name) && lines[index - 1]?.name !== 'newif') {
      open.push(index)
    } else if (name === 'fi' && open.length > 0) {
      lines.slice(open.pop(), index).forEach(line => result.add(line))
    }
  })
  return result
}

const squeeze = (text: string) => text.replace(/\s+/g, '')

// ---- what the project uses ----

function patternOf(uses: string) {
  const parts = uses.split(' ').map(item => {
    if (item.startsWith('{')) return `\\\\begin\\{${item.slice(1, -1)}\\}`
    if (!item.startsWith('\\')) return item
    const open = /\\\W$/.test(item) || /\)\S*$/.test(item)
    return `\\${item}${open ? '' : '(?![a-zA-Z])'}`
  })
  return new RegExp(parts.join('|'))
}

const patterns = new Map<string, RegExp>()

// Packages that do their work with options alone
const ACTS_WITH_OPTIONS = new Set([
  'amsmath',
  'caption',
  'placeins',
  'setspace',
  'subfig',
  'titlesec',
  'tocloft',
  'ulem',
])

/** Whether nothing of a package is in the text; null when it can't be said */
export function seemsUnused(name: string, options: string, text: string) {
  const uses = packageInfo.get(name)?.uses
  if (!uses || (options && ACTS_WITH_OPTIONS.has(name))) return null
  let pattern = patterns.get(name)
  if (!pattern) {
    pattern = patternOf(uses)
    patterns.set(name, pattern)
  }
  return !pattern.test(text)
}

/** The text of a project in which the use of packages is looked for */
export function textToSearch(files: Map<string, string>) {
  return [...files]
    .filter(([path]) => /\.(?:tex|ltx|rnw|sty|cls|tikz|pgf)$/i.test(path))
    .map(([, text]) =>
      maskComments(text).replace(
        /\\(?:usepackage|RequirePackage)\s*(?:\[(?:[^[\]{}]|\{[^{}]*\})*\])?\s*\{[^{}]*\}/g,
        ''
      )
    )
    .join('\n')
}

/**
 * Adds to each line what may be wrong with it. `project` is the text of the
 * whole project, or null when it could not be read: then nothing is said
 * about packages that are not used.
 */
export function checkPreamble(
  lines: PreambleLine[],
  project: string | null
): PreambleLine[] {
  const result = lines.map(line => ({ ...line, notes: [] as Note[] }))
  const branches = inBranches(result)
  const loads = result
    .filter(line => !branches.has(line))
    .flatMap(line => line.packages.map(name => ({ name, line })))
  const documentClass =
    result
      .find(({ name }) => name === 'documentclass')
      ?.values.find(({ info }) => info?.kind === 'needed')
      ?.text.trim() ?? ''
  const first = new Map<string, PreambleLine>()
  const place = new Map<string, number>()
  const seen = new Map<string, PreambleLine>()
  const noted = new Set<string>()

  loads.forEach(({ name, line }, position) => {
    const earlier = first.get(name)
    if (!earlier) {
      first.set(name, line)
      place.set(name, position)
      return
    }
    if (noted.has(`${line.from}`)) return
    const same = seen.get(squeeze(line.source))
    if (same && same !== line) return
    if (earlier !== line) {
      const before = splitList(earlier.options).map(squeeze)
      const clash = splitList(line.options).some(
        option => !before.includes(squeeze(option))
      )
      if (clash && TAKES_LATE_OPTIONS.has(name)) return
      line.notes.push({
        isProblem: clash,
        key: clash ? 'explain_latex_again_options' : 'explain_latex_again',
        values: { name, line: earlier.line },
      })
    }
  })
  for (const line of result) {
    if (line.packages.length === 0 || branches.has(line)) continue
    const key = squeeze(line.source)
    const same = seen.get(key)
    if (same) {
      line.isDuplicate = true
      line.notes = [
        {
          isProblem: false,
          key: 'explain_latex_duplicate',
          values: { line: same.line },
        },
      ]
    } else seen.set(key, line)
  }

  const later = (a: string, b: string) => {
    const [lineA, lineB] = [first.get(a), first.get(b)]
    if (!lineA || !lineB) return null
    return place.get(a)! > place.get(b)! ? [a, b] : [b, a]
  }
  for (const [a, b, reason] of CLASHES) {
    const pair = later(a, b)
    if (!pair) continue
    first.get(pair[0])!.notes.push({
      isProblem: true,
      key: 'explain_latex_clash',
      values: { name: pair[0], other: pair[1], line: first.get(pair[1])!.line },
      reason,
    })
  }
  for (const [a, b] of SAME_JOB) {
    const pair = later(a, b)
    if (!pair) continue
    first.get(pair[0])!.notes.push({
      isProblem: false,
      key: 'explain_latex_same_job',
      values: { name: pair[0], other: pair[1], line: first.get(pair[1])!.line },
    })
  }
  for (const [before, after, reason] of ORDER) {
    if (!first.has(before) || !first.has(after)) continue
    if (place.get(before)! < place.get(after)!) continue
    first.get(after)!.notes.push({
      isProblem: true,
      key: 'explain_latex_order',
      values: { name: after, other: before, line: first.get(before)!.line },
      reason,
    })
  }
  const hyperref = first.get('hyperref')
  if (hyperref) {
    const after = [...first.keys()].filter(
      name =>
        place.get(name)! > place.get('hyperref')! &&
        !AFTER_HYPERREF.has(name) &&
        packageInfo.has(name)
    )
    if (after.length > 0) {
      hyperref.notes.push({
        isProblem: false,
        key: 'explain_latex_hyperref_late',
        values: {
          names: after.slice(0, 4).join(', ') + (after.length > 4 ? ' …' : ''),
        },
      })
    }
  }
  for (const [name, line] of first) {
    for (const [pattern, pkg, reason] of CLASS_CLASHES) {
      if (pkg === name && pattern.test(documentClass)) {
        line.notes.push({
          isProblem: true,
          key: 'explain_latex_class_clash',
          values: { name, class: documentClass },
          reason,
        })
      }
    }
    const byClass = CLASS_LOADS.some(
      ([pattern, names]) => pattern.test(documentClass) && names.includes(name)
    )
    const byPackage = Object.keys(PACKAGE_LOADS).find(
      other => first.has(other) && PACKAGE_LOADS[other].includes(name)
    )
    if (byClass || byPackage) {
      const isLoaded = byClass || place.get(byPackage!)! < place.get(name)!
      const values = { name, other: byClass ? documentClass : byPackage! }
      if (line.options === '') {
        line.notes.push({
          isProblem: false,
          key: 'explain_latex_loaded_already',
          values,
        })
      } else if (isLoaded && !TAKES_LATE_OPTIONS.has(name)) {
        line.notes.push({
          isProblem: true,
          key: 'explain_latex_loaded_options',
          values,
        })
      }
    } else if (
      project !== null &&
      seemsUnused(name, line.options, project) === true
    ) {
      line.notes.push({
        isProblem: false,
        key: 'explain_latex_unused',
        values: { name },
      })
    }
  }
  return result
}

/**
 * The range of a line that loads the same packages as a line above, if it is
 * still there: for one that stands alone on its line, with the line break.
 */
export function duplicateRange(
  text: string,
  { from, source }: Pick<PreambleLine, 'from' | 'source'>
): { from: number; to: number } | null {
  const same = checkPreamble(readPreamble(text), null)
    .filter(line => line.isDuplicate && line.source === source)
    .sort((a, b) => Math.abs(a.from - from) - Math.abs(b.from - from))[0]
  if (!same) return null
  const start = text.lastIndexOf('\n', same.from - 1) + 1
  const newline = text.indexOf('\n', same.to)
  const end = newline === -1 ? text.length : newline
  const alone =
    text.slice(start, same.from).trim() === '' &&
    text.slice(same.to, end).trim() === ''
  return alone ? { from: start, to: newline === -1 ? end : end + 1 } : null
}
