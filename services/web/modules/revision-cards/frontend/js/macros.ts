import { lastAtOrBefore, NotesDocument, readGroup } from './notes-reader'

// The commands that a project defines for itself. The preview needs them to
// typeset the formulas, the text of a card to be readable, and the formula
// sheet to compile.

export type Macro = {
  /** Without the backslash; for an environment, its name */
  name: string
  type: 'command' | 'operator' | 'delimiter' | 'let' | 'environment'
  /** The definition as it is in the project */
  raw: string
  /** How many arguments it takes, the optional one included */
  args: number
  /** The default of the optional first argument */
  optional: string | null
  body: string
  /** Whether the raw definition fails when the command is not defined yet */
  renews: boolean
}

const DEFINITION =
  /\\(newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|DeclarePairedDelimiterX?|NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand|newenvironment|renewenvironment|def|gdef|let)(?![a-zA-Z@])\s*(\*?)/g

function commandName(code: string, from: number) {
  const group = readGroup(code, from)
  if (group) {
    const name = code.slice(group.start, group.end).trim()
    return /^\\(?:[a-zA-Z@]+|.)$/.test(name)
      ? { name: name.slice(1), next: group.next }
      : null
  }
  const token = /^\s*\\([a-zA-Z@]+|[^a-zA-Z\s])/.exec(
    code.slice(from, from + 200)
  )
  return token ? { name: token[1], next: from + token[0].length } : null
}

function readMacro(
  code: string,
  start: number,
  from: number,
  command: string,
  star: string
): Macro | null {
  const text = (group: { start: number; end: number }) =>
    code.slice(group.start, group.end)
  const macro = (
    name: string,
    end: number,
    rest: Partial<Macro> & { body: string }
  ): Macro => ({
    name,
    type: 'command',
    raw: code.slice(start, end).trim(),
    args: 0,
    optional: null,
    renews: /^renew/i.test(command),
    ...rest,
  })

  if (command.endsWith('environment')) {
    const name = readGroup(code, from)
    if (!name) return null
    let next = name.next
    for (let option = 0; option < 2; option++) {
      next = readGroup(code, next, '[', ']')?.next ?? next
    }
    const begin = readGroup(code, next)
    const end = begin && readGroup(code, begin.next)
    if (!begin || !end) return null
    return macro(text(name).trim(), end.next, {
      type: 'environment',
      body: `${text(begin)} ${text(end)}`,
    })
  }

  const found = commandName(code, from)
  if (!found) return null
  const { name, next } = found

  if (command === 'let') {
    const target = /^\s*=?\s*(\\(?:[a-zA-Z@]+|[^a-zA-Z\s])|\S)/.exec(
      code.slice(next, next + 100)
    )
    return target
      ? macro(name, next + target[0].length, { type: 'let', body: target[1] })
      : null
  }
  if (command === 'def' || command === 'gdef') {
    const parameters = /^\s*((?:#\d)*)\s*(?=\{)/.exec(
      code.slice(next, next + 100)
    )
    const body = parameters && readGroup(code, next + parameters[0].length)
    return body
      ? macro(name, body.next, {
          args: parameters[1].length / 2,
          body: text(body),
        })
      : null
  }
  if (command === 'DeclarePairedDelimiter') {
    const left = readGroup(code, next)
    const right = left && readGroup(code, left.next)
    return left && right
      ? macro(name, right.next, {
          type: 'delimiter',
          args: 2,
          optional: '',
          body: `#1${text(left)} #2 #1${text(right)}`,
        })
      : null
  }
  if (command === 'DeclarePairedDelimiterX') {
    const count = readGroup(code, next, '[', ']')
    const left = readGroup(code, count?.next ?? next)
    const right = left && readGroup(code, left.next)
    const body = right && readGroup(code, right.next)
    // the first argument is the size of the brackets
    const shifted = (group: { start: number; end: number }) =>
      text(group)
        .replace(/#(\d)/g, (_, n) => `#${Number(n) + 1}`)
        .replace(/\\delimsize(?![a-zA-Z])/g, '#1')
    return count && body
      ? macro(name, body.next, {
          type: 'delimiter',
          args: (parseInt(text(count), 10) || 0) + 1,
          optional: '',
          body: `#1${shifted(left)} ${shifted(body)} #1${shifted(right)}`,
        })
      : null
  }
  if (command === 'DeclareMathOperator') {
    const body = readGroup(code, next)
    return body
      ? macro(name, body.next, {
          type: 'operator',
          body: `\\operatorname${star}{${text(body)}}`,
        })
      : null
  }
  if (command.endsWith('DocumentCommand')) {
    const spec = readGroup(code, next)
    const body = spec && readGroup(code, spec.next)
    const simple = spec && /^\s*(?:O\{([^{}]*)\})?\s*([m\s]*)$/.exec(text(spec))
    if (!body || !simple) return null
    return macro(name, body.next, {
      args:
        simple[2].replace(/\s/g, '').length + (simple[1] === undefined ? 0 : 1),
      optional: simple[1] ?? null,
      body: text(body),
    })
  }
  const count = readGroup(code, next, '[', ']')
  const optional = count && readGroup(code, count.next, '[', ']')
  const body = readGroup(code, optional?.next ?? count?.next ?? next)
  return body
    ? macro(name, body.next, {
        args: count ? parseInt(text(count), 10) || 0 : 0,
        optional: optional ? text(optional) : null,
        body: text(body),
      })
    : null
}

/** The definitions in a text, in their order */
export function collectMacros(code: string): Macro[] {
  const macros: Macro[] = []
  let done = 0
  for (const match of code.matchAll(DEFINITION)) {
    // one inside another definition is not made until that one is used
    if (match.index < done) continue
    const from = match.index + match[0].length
    const macro = readMacro(code, match.index, from, match[1], match[2])
    if (!macro) continue
    macros.push(macro)
    done = match.index + macro.raw.length
  }
  return macros
}

/** The macros of a document: those of its preamble, then those of its text */
export function documentMacros(document: NotesDocument) {
  return collectMacros(
    `${document.preamble}\n${document.source.scan.slice(document.bodyStart, document.bodyEnd)}`
  )
}

/**
 * The macros that a text needs, with those that they need themselves, in the
 * order of the project
 */
export function neededMacros(tex: string, macros: Macro[]) {
  const names = (text: string) => [
    ...Array.from(text.matchAll(/\\([a-zA-Z@]+|[^a-zA-Z\s])/g), m => m[1]),
    ...Array.from(text.matchAll(/\\begin\s*\{([^{}]*)\}/g), m => m[1]),
  ]
  const byName = new Map<string, Macro[]>()
  for (const macro of macros) {
    byName.set(macro.name, [...(byName.get(macro.name) ?? []), macro])
  }
  const needed = new Set<Macro>()
  const queue = names(tex)
  const seen = new Set<string>()
  while (queue.length > 0) {
    const name = queue.pop()!
    if (seen.has(name)) continue
    seen.add(name)
    for (const macro of byName.get(name) ?? []) {
      needed.add(macro)
      queue.push(...names(`${macro.body} ${macro.optional ?? ''}`))
    }
  }
  return macros.filter(macro => needed.has(macro))
}

/** A macro as a \newcommand */
export function asCommand({ name, args, optional, body }: Macro) {
  const count = args ? `[${args}]` : ''
  const first = args && optional !== null ? `[${optional}]` : ''
  return `\\newcommand{\\${name}}${count}${first}{${body}}`
}

const MAX_FILLED_IN = 20_000
const COMMANDS = /\\(?:([a-zA-Z]+)|[^])/g

/**
 * A formula and the definitions it needs, as the preview can read them. The
 * preview keeps its definitions for the whole page, so a command that the
 * project renews gets a name of its own: \vec must stay what it was for
 * \let\oldvec\vec.
 */
export function forPreview(tex: string, macros: Macro[]) {
  const needed = neededMacros(tex, macros)
  const isInternal = ({ name }: Macro) => name.includes('@')
  // MathJax has no names with an @, so those are filled in where they are used
  const filledIn = (text: string) =>
    needed
      .filter(macro => isInternal(macro) && !macro.args)
      .reduceRight(
        (text, { name, body }) =>
          // definitions that use each other twice would grow without end
          text.length > MAX_FILLED_IN
            ? text
            : text.replace(
                new RegExp(`\\\\${name}(?![a-zA-Z@])`, 'g'),
                () => `{${body}}`
              ),
        text
      )
  const renewed = new Set(
    needed.filter(macro => macro.renews).map(({ name }) => name)
  )
  const rename = (text: string, names = renewed) =>
    text.replace(COMMANDS, (command, name) =>
      names.has(name) ? `\\Own${name}` : command
    )

  const soFar = new Set<string>()
  const definitions = needed
    .filter(macro => !isInternal(macro))
    .map(macro => {
      if (macro.renews) soFar.add(macro.name)
      if (macro.type === 'environment') return rename(macro.raw)
      if (macro.type === 'let') return rename(macro.raw, soFar)
      return rename(asCommand({ ...macro, body: filledIn(macro.body) }))
    })
  let formula = rename(filledIn(tex)).replace(
    /\\(begin|end)\s*\{(dcases\*?|multlined)\}/g,
    (_, tag, name) => `\\${tag}{${name === 'multlined' ? 'gathered' : 'cases'}}`
  )
  for (const { type, name } of needed) {
    // \abs*{x} is \abs{x} with brackets that grow
    if (type === 'delimiter') {
      formula = formula.replaceAll(`\\${name}*`, `\\${name}`)
    }
  }
  return { tex: formula, definitions }
}

/** The text with a macro's arguments filled in */
export function expandMacro(macro: Macro, args: string[]) {
  return macro.body.replace(/#(\d)/g, (_, n) => args[Number(n) - 1] ?? '')
}

const count = (text: string, pattern: RegExp) =>
  text.match(pattern)?.length ?? 0

/**
 * The document with macros such as \be for \begin{equation} written out, so
 * that environments can be found by their names
 */
export function writeOutShortcuts(
  document: NotesDocument,
  macros: Macro[]
): NotesDocument {
  const shortcuts = new Map(
    macros
      .filter(
        ({ type, args, body, name }) =>
          type === 'command' &&
          args === 0 &&
          /^[a-zA-Z]+$/.test(name) &&
          count(body, /\\begin\s*\{/g) !== count(body, /\\end\s*\{/g)
      )
      .map(macro => [macro.name, macro.body])
  )
  if (shortcuts.size === 0) return document

  const { source, bodyStart, bodyEnd } = document
  const pieces: { at: number; old: number }[] = [{ at: 0, old: 0 }]
  let code = source.code.slice(0, bodyStart)
  let scan = source.scan.slice(0, bodyStart)
  let done = bodyStart
  const commands = /\\(?:([a-zA-Z@]+)|[^])/g
  commands.lastIndex = bodyStart
  for (
    let match = commands.exec(source.scan);
    match && match.index < bodyEnd;
    match = commands.exec(source.scan)
  ) {
    const body = shortcuts.get(match[1])
    if (body === undefined) continue
    code += source.code.slice(done, match.index)
    scan += source.scan.slice(done, match.index)
    pieces.push({ at: code.length, old: match.index })
    // the space ends the command as in TeX
    code += `${body} `
    scan += `${body} `
    done = commands.lastIndex
    pieces.push({ at: code.length, old: done })
  }
  code += source.code.slice(done, bodyEnd)
  scan += source.scan.slice(done, bodyEnd)
  return {
    ...document,
    source: {
      code,
      scan,
      locate: position => {
        const { at, old } =
          pieces[lastAtOrBefore(pieces, position, piece => piece.at)]
        return source.locate(old + position - at)
      },
    },
    bodyEnd: code.length,
  }
}
