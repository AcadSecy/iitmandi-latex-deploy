import { endOfEnvironment, readGroup } from './notes-reader'
import { asCommand, Macro, neededMacros } from './macros'
import { headingFinder, Notes } from './cards'
import { DISPLAY_MATH, withoutOverlays } from './latex-text'

// Collects the displayed equations of the notes and writes the chosen ones as
// a compact sheet: a complete LaTeX file with the project's own commands.

export type Formula = {
  id: string
  /** What goes between $\displaystyle and $ */
  tex: string
  /** The nearest heading, in LaTeX */
  heading: string
  path: string
  line: number
  document: number
}

export type FontSize = 8 | 9 | 10 | 11 | 12

export type SheetOptions = {
  columns: 1 | 2 | 3
  fontSize: FontSize
  landscape: boolean
  headings: boolean
  /** Printed at the top; text, not LaTeX */
  title: string
}

export const FONT_SIZES: FontSize[] = [8, 9, 10, 11, 12]

/** Displays that a sheet of formulas has no use for */
const DRAWING =
  /\\begin\s*\{(?:tikz|circuitikz|pspicture|figure|axis|tabular|xy)|\\(?:includegraphics|xymatrix|tikz)\b/

const TOKENS = /\\begin\s*\{([^{}]*)\}|\\([[\]()])|\\(?:[a-zA-Z@]+|[^])|\$\$?/g

/** Drops what numbers or refers to equations */
function cleanMath(tex: string, macros: Macro[]) {
  const numbering = macros.filter(
    ({ type, args, body, name }) =>
      type === 'command' &&
      args === 0 &&
      /^[a-zA-Z]+$/.test(name) &&
      /\\(?:tag|label|addtocounter|stepcounter)(?![a-zA-Z])/.test(body)
  )
  let result = withoutOverlays(tex)
  for (const { name } of numbering) {
    result = result.replace(new RegExp(`\\\\${name}(?![a-zA-Z])`, 'g'), '')
  }
  return (
    result
      .replace(
        /\\(?:label|tag\*?|footnote|index|eqref|ref|cref)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g,
        ''
      )
      .replace(/\\(?:nonumber|notag|qedhere)(?![a-zA-Z])\s*/g, '')
      .replace(/\\displaybreak(?![a-zA-Z])(?:\s*\[\d\])?/g, '')
      // not allowed in aligned
      .replace(
        /\\(?:short)?intertext\s*(\{(?:[^{}]|\{[^{}]*\})*\})/g,
        '&\\text$1\\\\'
      )
      .split('\n')
      .map(line => line.trim().replace(/[ \t]{2,}/g, ' '))
      .filter(Boolean)
      .join('\n')
      .trim()
  )
}

/** Drops the comma or full stop that belongs to the sentence around */
function withoutPunctuation(tex: string) {
  const match =
    /^([^]*?)(?:\\[,;:!]|\\q?quad(?![a-zA-Z])|\\(?=\s)|~|\s)*([.,;])\s*$/.exec(
      tex
    )
  if (!match || !match[1]) return tex
  const [, rest, mark] = match
  if (
    /\\(?:left|right|[bB]igg?[lrm]?)?\s*$/.test(rest) &&
    !/\\\\\s*$/.test(rest)
  ) {
    return tex
  }
  return mark === '.' || mark === ',' || mark === ';' ? rest.trimEnd() : tex
}

/** The body of a display environment in a form that fits in $\displaystyle ..$ */
function inlineForm(environment: string, body: string) {
  const name = environment.replace(/\*$/, '')
  let stripped = body.trimEnd()
  while (stripped.endsWith('\\\\')) stripped = stripped.slice(0, -2).trimEnd()
  const text = withoutPunctuation(stripped)
  // equation* may hold a split
  const inner = text
    .replace(/\\(begin|end)\s*\{split\}/g, '\\$1{aligned}')
    .replace(/\\(begin|end)\s*\{multlined\}/g, '\\$1{gathered}')
  const wrap = (kind: string, options = '') =>
    `\\begin{${kind}}${options}\n${inner}\n\\end{${kind}}`
  switch (name) {
    case 'align':
    case 'flalign':
      return /\\\\|&/.test(inner) ? wrap('aligned') : inner
    case 'gather':
    case 'multline':
      return /\\\\/.test(inner) ? wrap('gathered') : inner
    case 'alignat':
    case 'xalignat': {
      const columns = /^\s*\{(\d+)\}\s*([^]*)$/.exec(inner)
      return columns
        ? `\\begin{alignedat}{${columns[1]}}\n${columns[2]}\n\\end{alignedat}`
        : wrap('aligned')
    }
    case 'eqnarray':
      return wrap('array', '{rcl}')
    default:
      return inner
  }
}

/** A displayed formula as the text has it, in the form of `inlineForm` */
export function displayForm(tex: string, macros: Macro[]) {
  const whole = /^\s*\\begin\s*\{([^{}]+)\}([^]*)\\end\s*\{\1\}\s*$/.exec(tex)
  return whole && DISPLAY_MATH.test(whole[1])
    ? inlineForm(whole[1], cleanMath(whole[2], macros))
    : inlineForm('displaymath', cleanMath(tex, macros))
}

const sameFormula = (tex: string) =>
  tex.replace(/\\[,;:! ]|\\q?quad(?![a-zA-Z])|\\displaystyle|\s|[{}]/g, '')

/** The displayed equations of the notes, each once */
export function collectFormulas({ documents, macros }: Notes): Formula[] {
  const formulas = new Map<string, Formula>()
  documents.forEach((document, index) => {
    const { source, bodyStart, bodyEnd } = document
    const { code, scan } = source
    const headingAt = headingFinder(document)
    const add = (at: number, environment: string, body: string) => {
      if (DRAWING.test(body)) return
      const tex = inlineForm(environment, cleanMath(body, macros[index]))
      const id = sameFormula(tex)
      if (!id || formulas.has(id)) return
      // one brace too many or too few would break the whole sheet
      if (readGroup(`{${tex}}`, 0)?.next !== tex.length + 2) return
      formulas.set(id, {
        id,
        tex,
        heading: headingAt(at).nearest,
        document: index,
        ...source.locate(at),
      })
    }

    const tokens = new RegExp(TOKENS)
    tokens.lastIndex = bodyStart
    for (
      let token = tokens.exec(scan);
      token && token.index < bodyEnd;
      token = tokens.exec(scan)
    ) {
      const from = tokens.lastIndex
      if (token[1] !== undefined) {
        const name = token[1].trim()
        if (/^(?:tikz|circuitikz)/.test(name)) {
          const end = endOfEnvironment(scan, token[1], from)
          if (end !== -1) tokens.lastIndex = end
        }
        if (!DISPLAY_MATH.test(name) || name === 'math') continue
        const end = endOfEnvironment(scan, token[1], from)
        if (end === -1) continue
        add(token.index, name, code.slice(from, end))
        tokens.lastIndex = end
      } else if (token[2] === '[' || token[0] === '$$') {
        const close = token[2] ? '\\]' : '$$'
        const end = scan.indexOf(close, from)
        if (end === -1) continue
        add(token.index, 'displaymath', code.slice(from, end))
        tokens.lastIndex = end + close.length
      } else if (token[0] === '$') {
        // past the inline formula, so that its end is not taken for a start
        for (let i = from; i < bodyEnd; i++) {
          if (scan[i] === '\\') i++
          // a dollar sign that nothing closes
          else if (
            scan[i] === '\n' &&
            /^\n[ \t]*\n/.test(scan.slice(i, i + 50))
          ) {
            break
          } else if (scan[i] === '$') {
            tokens.lastIndex = i + 1
            break
          }
        }
      }
    }
  })
  return [...formulas.values()]
}

type Package = { name: string; options: string }

const uses = (...commands: string[]) =>
  new RegExp(`\\\\(?:${commands.join('|')})(?![a-zA-Z])`)

const COLORS = uses('color', 'textcolor', 'colorbox', 'fcolorbox')

/**
 * Packages with commands for formulas. With a pattern, the sheet loads the
 * package only when a formula uses it; the others change how formulas look.
 */
const MATH_PACKAGES: Record<string, RegExp | null> = {
  mathtools: null,
  amssymb: null,
  amsfonts: null,
  mathrsfs: uses('mathscr'),
  eucal: null,
  euscript: uses('EuScript', 'mathscr'),
  dsfont: uses('mathds'),
  bbm: uses('mathbbm', 'mathbbmss', 'mathbbmtt'),
  bbold: null,
  stmaryrd: null,
  bm: uses('bm', 'hm', 'boldsymbol'),
  physics: null,
  braket: /\\(?:bra|ket|braket|set)(?![a-z])/i,
  siunitx: /\\(?:SI|si|num|unit|qty|ang)(?:range|list|product)?(?![a-zA-Z])/,
  units: uses('unit', 'unitfrac', 'nicefrac'),
  nicefrac: uses('nicefrac'),
  xfrac: uses('sfrac'),
  mhchem: uses('ce', 'pu', 'cee', 'cf'),
  chemformula: uses('ch'),
  cancel: uses('cancel', 'bcancel', 'xcancel', 'cancelto'),
  esint: /int/,
  esvect: uses('vv'),
  esdiff: /\\diffp?(?![a-zA-Z])/,
  commath: null,
  derivative: null,
  diffcoeff: null,
  tensor: uses('tensor', 'indices'),
  slashed: uses('slashed'),
  upgreek: /\\[Uu]p(?!arrow|downarrow|lus|harpoon|silon|shape)[a-z]/,
  accents: null,
  mathdots: null,
  mathabx: null,
  mathalfa: null,
  extarrows: /\\x[a-z]*(?:arrow|equal)/,
  empheq: null,
  cases: null,
  relsize: null,
  scalerel: null,
  stackengine: null,
  stackrel: null,
  centernot: uses('centernot'),
  mleftright: uses('mleft', 'mright'),
  nccmath: null,
  wasysym: null,
  gensymb: null,
  textcomp: null,
  xcolor: COLORS,
  color: COLORS,
  xspace: uses('xspace'),
  graphicx: uses('scalebox', 'resizebox', 'rotatebox', 'reflectbox'),
  newtxmath: null,
  newpxmath: null,
  mathpazo: null,
  mathptmx: null,
  fourier: null,
  kpfonts: null,
  libertinust1math: null,
  bigints: /\\bigo?int/,
  witharrows: null,
  systeme: /\\sys/,
  polynom: /\\poly/,
  etoolbox: null,
  ifthen: null,
  calc: null,
}

/** Math fonts that bring the symbols of amssymb and clash with it */
const OWN_SYMBOLS = ['newtxmath', 'newpxmath', 'mathabx', 'unicode-math']

const AMS_CLASS = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*(?:ams|beamer)/

/** The packages that a preamble loads, in its order */
export function loadedPackages(preamble: string): Package[] {
  return Array.from(
    preamble.matchAll(
      /\\(?:usepackage|RequirePackage)\s*(?:\[((?:[^[\]{}]|\{[^{}]*\})*)\]\s*)?\{([^{}]*)\}/g
    ),
    ([, options = '', names]) =>
      names.split(',').map(name => ({
        name: name.trim(),
        options: options.replace(/\s+/g, ' ').trim(),
      }))
  ).flat()
}

const escapeText = (text: string) =>
  text.replace(/[\\{}$&#^_%~]/g, char => {
    if (char === '\\') return '\\textbackslash{}'
    if (char === '^') return '\\textasciicircum{}'
    if (char === '~') return '\\textasciitilde{}'
    return `\\${char}`
  })

/** Letters that every compiler has in its first font */
const PRINTABLE = /^[\x20-\x7e\u00a0-\u017f–—‘’“”]*$/

const SIZE_COMMANDS: Partial<Record<FontSize, string>> = {
  8: '\\footnotesize',
  9: '\\small',
}

const indented = (tex: string) =>
  tex.includes('\n')
    ? `\n${tex
        .split('\n')
        .map(line => `  ${line}`)
        .join('\n')}\n`
    : tex

/** Color definitions that a text needs */
function neededColors(preamble: string, tex: string) {
  return Array.from(
    preamble.matchAll(
      /\\(?:definecolor|colorlet|providecolor)\s*\{([^{}]*)\}\s*(?:\{[^{}]*\}\s*){1,2}/g
    )
  )
    .filter(([, name]) =>
      new RegExp(`\\b${name.replace(/\W/g, '\\$&')}\\b`).test(tex)
    )
    .map(([definition]) => definition.trim())
}

/** What the sheet needs to print letters such as those of Hindi */
function scriptSetup(preamble: string) {
  return Array.from(
    preamble.matchAll(
      /\\usepackage\s*(?:\[[^\]]*\]\s*)?\{(?:fontenc|inputenc|fontspec|polyglossia|babel)\}|\\(?:set(?:main|default|other)languages?|set(?:main|sans|mono)font|newfontfamily|babelprovide|babelfont)(?![a-zA-Z])\s*(?:\\[a-zA-Z]+|\{\\[a-zA-Z]+\})?(?:\s*\[[^\]]*\]|[ \t]*\{[^{}]*\})*/g
    ),
    ([line]) => line.trim()
  )
}

/** The project's own units that a text uses */
function neededUnits(preamble: string, tex: string) {
  const units: string[] = []
  for (const unit of preamble.matchAll(
    /\\DeclareSIUnit\s*(?:\[[^\]]*\]\s*)?(?:\{\s*)?\\([a-zA-Z]+)(?:\s*\})?/g
  )) {
    const symbol = readGroup(preamble, unit.index + unit[0].length)
    if (symbol && uses(unit[1]).test(tex)) {
      units.push(preamble.slice(unit.index, symbol.next))
    }
  }
  return units
}

/**
 * What a file with parts of the notes needs in its preamble: the packages that
 * the parts use, fonts for their letters and the commands of the project.
 * `used` are the documents that the parts come from, `textOf` gives the LaTeX
 * that is taken from one of them.
 */
export function sheetSetup(
  notes: Notes,
  used: number[],
  textOf: (document: number) => string
) {
  const macros = new Map(
    used.map(index => [index, neededMacros(textOf(index), notes.macros[index])])
  )
  const preambles = used.map(index => notes.documents[index].preamble)
  const everything = [
    ...used.map(textOf),
    ...[...macros.values()].flat().map(macro => macro.raw),
  ].join('\n')

  const loaded = new Map<string, Package>()
  for (const item of preambles.flatMap(loadedPackages)) {
    if (!loaded.has(item.name)) loaded.set(item.name, item)
  }
  const amsClass = preambles.some(preamble => AMS_CLASS.test(preamble))
  const has = (...names: string[]) => names.some(name => loaded.has(name))
  const colors = preambles.flatMap(text => neededColors(text, everything))
  if (
    !has('xcolor', 'color') &&
    (colors.length > 0 || COLORS.test(everything))
  ) {
    loaded.set('xcolor', { name: 'xcolor', options: '' })
  }

  const packages = [
    '\\usepackage{amsmath}',
    ...(has('amssymb', ...OWN_SYMBOLS) ? [] : ['\\usepackage{amssymb}']),
  ]
  for (const { name, options: packageOptions } of loaded.values()) {
    if (!Object.hasOwn(MATH_PACKAGES, name)) continue
    const pattern = MATH_PACKAGES[name]
    if (pattern && !pattern.test(everything)) continue
    packages.push(
      `\\usepackage${packageOptions ? `[${packageOptions}]` : ''}{${name}}`
    )
  }
  if (has('unicode-math')) {
    packages.push(
      '\\usepackage{iftex}',
      '\\ifPDFTeX\\else\\usepackage{unicode-math}\\fi'
    )
  }
  const script = PRINTABLE.test(everything.replace(/\s/g, ' '))
    ? []
    : [...new Set(preambles.flatMap(scriptSetup))]
  packages.push(...script)

  // The project may give a command a name that a package has here but not there
  const everySymbolThere =
    amsClass ||
    (has('amssymb') && has('amsmath', 'mathtools', 'physics', 'empheq'))
  const current = new Map<string, string>()
  const define = (macro: Macro, inBody: boolean): string[] => {
    const { name, raw, type } = macro
    const before = current.get(name)
    current.set(name, raw)
    const isCommand = type !== 'environment'
    const definition =
      inBody && (type === 'operator' || type === 'delimiter')
        ? asCommand(macro)
        : raw
    if (!isCommand || type === 'let') return [definition]
    if (macro.renews) {
      return before === undefined
        ? [`\\providecommand{\\${name}}{}`, definition]
        : [definition]
    }
    return before !== undefined || !everySymbolThere
      ? [`\\let\\${name}\\relax`, definition]
      : [definition]
  }

  const first = macros.get(used[0]) ?? []
  const own = [
    ...new Set(colors),
    ...new Set(preambles.flatMap(text => neededUnits(text, everything))),
    ...first.flatMap(macro => define(macro, false)),
  ]
  const internal = own.some(line => /@/.test(line))
  const definitions =
    own.length > 0
      ? [
          '',
          '% Commands of the project',
          ...(internal ? ['\\makeatletter'] : []),
          ...own,
          ...(internal ? ['\\makeatother'] : []),
        ]
      : []

  return {
    packages,
    /** Whether the parts need a font for letters such as those of Hindi */
    hasScript: script.length > 0,
    definitions,
    /** Definitions that this document has and the ones before it had not */
    definitionsOf(document: number) {
      const latest = new Map(
        (macros.get(document) ?? []).map(macro => [macro.name, macro])
      )
      return [...latest.values()].flatMap(macro =>
        current.get(macro.name) === macro.raw ? [] : define(macro, true)
      )
    },
  }
}

/** The title at the top, when every compiler can print it */
export const printableTitle = (title: string) =>
  PRINTABLE.test(title) ? escapeText(title.trim()) : ''

/** The whole sheet as a LaTeX file */
export function formulaSheet(
  notes: Notes,
  formulas: Formula[],
  options: SheetOptions
): string {
  const used = [...new Set(formulas.map(({ document }) => document))].sort(
    (a, b) => a - b
  )
  const textOf = (index: number) =>
    formulas
      .filter(({ document }) => document === index)
      .map(({ tex, heading }) => (options.headings ? `${heading} ${tex}` : tex))
      .join('\n')
  const setup = sheetSetup(notes, used, textOf)

  const lines = [
    '% Formula sheet made from the equations of this project.',
    `\\documentclass[${[
      `${Math.max(10, options.fontSize)}pt`,
      'a4paper',
      ...(options.landscape ? ['landscape'] : []),
    ].join(',')}]{article}`,
    '\\usepackage[margin=1.2cm]{geometry}',
    ...setup.packages,
  ]
  if (options.columns > 1) lines.push('\\usepackage{multicol}')
  lines.push(
    '\\usepackage{adjustbox} % makes wide formulas fit',
    ...setup.definitions
  )

  lines.push(
    '',
    '\\newcommand{\\sheetformula}[1]{\\par\\smallskip',
    '  \\adjustbox{max width=\\linewidth}{$\\displaystyle #1$}\\par}'
  )
  if (options.headings) {
    lines.push(
      '\\newcommand{\\sheettopic}[1]{\\par\\medskip',
      '  {\\raggedright\\textbf{#1}\\par}\\nobreak}'
    )
  }
  lines.push(
    ...(options.columns > 1 ? ['\\raggedcolumns'] : []),
    '\\setlength{\\parindent}{0pt}',
    '\\setlength{\\lineskip}{4pt}',
    '\\pagestyle{empty}',
    '',
    '\\begin{document}'
  )
  const size = SIZE_COMMANDS[options.fontSize]
  if (size) lines.push(size)
  const title = printableTitle(options.title)
  if (title) {
    // a font for Hindi may have no Latin letters
    const font = setup.hasScript ? '\\fontfamily{lmr}\\selectfont' : ''
    lines.push(`\\begin{center}${font}\\textbf{\\large ${title}}\\end{center}`)
  }
  if (options.columns > 1) lines.push(`\\begin{multicols}{${options.columns}}`)

  let document = used[0]
  let heading: string | null = null
  for (const formula of formulas) {
    if (formula.document !== document) {
      document = formula.document
      lines.push(...setup.definitionsOf(document))
    }
    if (options.headings && formula.heading !== heading) {
      heading = formula.heading
      if (heading) lines.push('', `\\sheettopic{${heading}}`)
    }
    lines.push(`\\sheetformula{${indented(formula.tex)}}`)
  }
  if (options.columns > 1) lines.push('\\end{multicols}')
  lines.push('\\end{document}', '')
  return lines.join('\n')
}

/** What the text of a formula needs when only the formula is typeset */
export const formulaMacros = (notes: Notes, formula: Formula) =>
  neededMacros(formula.tex, notes.macros[formula.document])
