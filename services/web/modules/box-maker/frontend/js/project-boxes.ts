import {
  documentBodyStart,
  maskComments,
  readPageSetup,
  splitList,
} from '../../../page-setup/frontend/js/preamble'
import { groupAt, optionAt } from '../../../table-fit/frontend/js/latex-tokens'

/** An environment that the document has */
export type Environment = {
  name: string
  /** The word that it prints, when that is known */
  word: string
  /** The counter of its number; null without a number */
  counter: string | null
  /** Whether it counts again in each section or chapter, as 1.1 */
  isWithin?: boolean
  /**
   * How its title is written: [Title], {Title}{label} as for \newtcbtheorem,
   * or none when that is not known
   */
  title: 'option' | 'tcbtheorem' | 'none'
  /** False when it needs arguments that nobody can guess */
  isUsable: boolean
}

export type ProjectBoxes = {
  documentClass: string
  beamer: boolean
  hasChapters: boolean
  hasSections: boolean
  environments: Map<string, Environment>
  /** Commands and counters, whose names an environment can't have */
  names: Set<string>
  packages: Set<string>
  hasTheoremStyle: boolean
  /** The style that new lines at the end of the preamble have, if known */
  styleAtEnd: string | null
  libraries: Set<string>
}

const LOADED_BY: Record<string, string[]> = {
  thmtools: ['amsthm'],
}

// What these classes make themselves (tried with TeX Live 2026)
const NUMBERED = [
  'theorem',
  'lemma',
  'corollary',
  'proposition',
  'definition',
  'example',
]
const CLASSES: Record<string, string[]> = {
  llncs: [...NUMBERED, 'remark', 'proof'],
  svjour3: [...NUMBERED, 'remark', 'proof'],
  acmart: [...NUMBERED, 'proof'],
  beamer: ['theorem', 'lemma', 'corollary', 'definition', 'example', 'proof'],
  amsart: ['proof'],
  amsbook: ['proof'],
  amsproc: ['proof'],
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function tidy(path: string) {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('/')
}

const READS =
  /\\(?:(input|include|subfile|subfileinclude|InputIfFileExists)\s*\{([^{}]*)\}|input\s+([^\s{}\\]+)|(usepackage|RequirePackage|documentclass|LoadClass)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\})/g

/** The texts of the document: the main file and all that it reads */
export function documentTexts(
  files: Map<string, string>,
  mainPath: string
): string[] {
  const folder = folderOf(mainPath)
  const seen = new Set<string>([mainPath])
  const queue = [mainPath]
  const texts: string[] = []
  while (queue.length > 0) {
    const path = queue.shift()!
    const text = files.get(path)
    if (text === undefined) continue
    const masked = maskComments(text)
    texts.push(masked)
    for (const match of masked.matchAll(READS)) {
      const names = match[5]
        ? match[5]
            .split(',')
            .map(name => name.trim())
            .map(name =>
              /class/i.test(match[4]) ? [`${name}.cls`] : [`${name}.sty`]
            )
        : [(match[2] ?? match[3]).trim()].map(name => [name, `${name}.tex`])
      for (const choices of names) {
        const found = choices
          .flatMap(name => [tidy(folder + name), tidy(folderOf(path) + name)])
          .find(name => files.has(name))
        if (found && !seen.has(found)) {
          seen.add(found)
          queue.push(found)
        }
      }
    }
  }
  return texts
}

type Reader = {
  option: () => string | null
  brace: () => string | null
}

function readerAt(text: string, at: number): Reader {
  return {
    option: () => {
      const found = optionAt(text, at)
      if (!found) return null
      at = found.end
      return text.slice(found.inside.from, found.inside.to)
    },
    brace: () => {
      const found = groupAt(text, at)
      if (!found) return null
      at = found.end
      return text.slice(found.inside.from, found.inside.to)
    },
  }
}

const MAKES =
  /\\(newtheorem|spnewtheorem|newmdtheoremenv|newshadedtheorem|newframedtheorem|declaretheorem|newtcbtheorem|newtcolorbox|DeclareTColorBox|NewTColorBox|(?:re)?newenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment|newmdenv|newfloat)(\*?)(?![a-zA-Z@])/g

const option = (list: string | null, key: string) =>
  splitList(list ?? '')
    .map(item => item.split('='))
    .find(([name]) => name.trim() === key)?.[1]
    ?.trim()
    .replace(/^\{(.*)\}$/, '$1')

function environmentsIn(text: string, result: Map<string, Environment>) {
  const counterOf = (name: string) => result.get(name)?.counter ?? name
  const add = (environment: Environment) => {
    if (environment.name && !result.has(environment.name)) {
      result.set(environment.name, environment)
    }
  }
  for (const match of text.matchAll(MAKES)) {
    const [all, command, star] = match
    const { option: opt, brace } = readerAt(text, match.index! + all.length)
    const base = { title: 'option', isUsable: true } as const
    if (command === 'declaretheorem') {
      const first = opt()
      const name = brace()?.trim() ?? ''
      const options = first ?? opt()
      const shared = option(options, 'sibling') ?? option(options, 'numberlike')
      const word =
        option(options, 'name') ??
        option(options, 'title') ??
        name.charAt(0).toUpperCase() + name.slice(1)
      add({
        ...base,
        name,
        word,
        isWithin:
          option(options, 'within') !== undefined ||
          option(options, 'numberwithin') !== undefined ||
          option(options, 'parent') !== undefined ||
          result.get(shared ?? '')?.isWithin === true,
        counter:
          option(options, 'numbered') === 'no'
            ? null
            : shared
              ? counterOf(shared)
              : name,
      })
    } else if (command === 'newtcbtheorem') {
      opt()
      const name = brace()?.trim() ?? ''
      const word = brace()?.trim() ?? ''
      add({
        name,
        word,
        counter: null,
        title: 'tcbtheorem',
        isUsable: true,
      })
    } else if (/theorem/.test(command)) {
      if (command === 'newmdtheoremenv') opt()
      const name = brace()?.trim() ?? ''
      const shared = opt()?.trim()
      const word = brace()?.trim() ?? ''
      add({
        ...base,
        name,
        word,
        isWithin: shared
          ? result.get(shared)?.isWithin === true
          : opt() !== null,
        counter: star ? null : shared ? counterOf(shared) : name,
      })
    } else if (command === 'newtcolorbox') {
      opt()
      const name = brace()?.trim() ?? ''
      const count = Number(opt() ?? 0)
      const standard = count > 0 ? opt() : null
      add({
        name,
        word: '',
        counter: null,
        title: count === 1 && standard !== null ? 'option' : 'none',
        isUsable: count === 0 || (count === 1 && standard !== null),
      })
    } else if (/environment/.test(command)) {
      const name = brace()?.trim() ?? ''
      const count = Number(opt() ?? 0)
      const standard = count > 0 ? opt() : null
      add({
        name,
        word: '',
        counter: null,
        title: count === 1 && standard !== null ? 'option' : 'none',
        isUsable: count === 0 || (count === 1 && standard !== null),
      })
    } else {
      if (command === 'newmdenv') opt()
      add({
        name: brace()?.trim() ?? '',
        word: '',
        counter: null,
        title: 'none',
        isUsable: command === 'newmdenv',
      })
    }
  }
}

const NAMES =
  /\\(?:(?:(?:re)?new|provide)command|DeclareRobustCommand|DeclareMathOperator|(?:New|Renew|Provide|Declare)(?:Expandable)?DocumentCommand|newlength|newsavebox|def|let)\*?\s*\{?\s*\\([a-zA-Z]+)|\\newcounter\s*\{\s*([^{}\s]+)\s*\}/g

/** What the document has already, from the masked texts of its files */
export function readBoxes(main: string | null, texts: string[]): ProjectBoxes {
  const documentClass =
    (main === null ? undefined : readPageSetup(main)?.documentClass) ??
    'article'
  const environments = new Map<string, Environment>()
  for (const name of CLASSES[documentClass] ?? []) {
    environments.set(name, {
      name,
      word: name.charAt(0).toUpperCase() + name.slice(1),
      counter: name === 'proof' || documentClass === 'beamer' ? null : name,
      title: 'option',
      isUsable: true,
    })
  }
  const packages = new Set<string>()
  const libraries = new Set<string>()
  for (const text of texts) {
    for (const match of text.matchAll(
      /\\(?:usepackage|RequirePackage)\s*(?:\[((?:[^\]{}]|\{[^{}]*\})*)\]\s*)?\{([^{}]*)\}/g
    )) {
      for (const name of splitList(match[2])) {
        packages.add(name)
        for (const other of LOADED_BY[name] ?? []) packages.add(other)
        if (name === 'tcolorbox') {
          for (const library of splitList(match[1] ?? '')) {
            libraries.add(library)
          }
        }
      }
    }
    for (const match of text.matchAll(/\\tcbuselibrary\s*\{([^{}]*)\}/g)) {
      for (const library of splitList(match[1])) libraries.add(library)
    }
    environmentsIn(text, environments)
  }
  if (packages.has('amsthm') && !environments.has('proof')) {
    environments.set('proof', {
      name: 'proof',
      word: 'Proof',
      counter: null,
      title: 'option',
      isUsable: true,
    })
  }
  const all = texts.join('\n')
  const styles = (text: string) => [
    ...text.matchAll(/\\theoremstyle\s*\{([^{}]*)\}/g),
  ]
  const inMain = styles(texts[0] ?? '')
  return {
    documentClass,
    beamer: documentClass === 'beamer',
    hasChapters: /\\chapter\s*[[{*]/.test(all),
    hasSections: /\\section\s*[[{*]/.test(all),
    environments,
    names: new Set([...all.matchAll(NAMES)].map(match => match[1] ?? match[2])),
    packages,
    hasTheoremStyle: /\\theoremstyle(?![a-zA-Z])/.test(all),
    styleAtEnd:
      inMain.length > 0 && inMain.length === styles(all).length
        ? inMain[inMain.length - 1][1].trim()
        : null,
    libraries,
  }
}

/** Whether the position is in a slide of beamer */
export function isInFrame(doc: string, position: number) {
  const before = maskComments(doc.slice(0, position))
  const count = (pattern: RegExp) => before.match(pattern)?.length ?? 0
  return (
    count(/\\begin\s*\{frame\}/g) > count(/\\end\s*\{frame\}/g) ||
    // \frame{...}
    /\\frame\s*(?:<[^>]*>)?\s*\{[^]*$/.test(
      before.slice(before.lastIndexOf('\\frame'))
    )
  )
}

export const bodyStartOf = documentBodyStart
