// Writes the chosen slides as a beamer file that compiles by itself: with the
// packages, colours and commands of the report that they use, and no others.
import { loadedPackages } from '../../../revision-cards/frontend/js/formulas'
import { Macro, neededMacros } from '../../../revision-cards/frontend/js/macros'
import { readGroup } from '../../../revision-cards/frontend/js/notes-reader'
import { escapeEntry, Point } from './latex-clean'
import { wrap } from './sentences'
import { chosenSlides, citedPapers, Deck, Slide } from './deck'
import type { Equation, Figure, Report, Table } from './report'

export type Theme = 'simple' | 'madrid' | 'frankfurt' | 'metropolis'
export const THEMES: Theme[] = ['simple', 'madrid', 'frankfurt', 'metropolis']
export type Shape = '169' | '43'

export type DeckOptions = {
  theme: Theme
  shape: Shape
  /** The compiler of the project, such as pdflatex */
  compiler?: string
}

const uses = (...commands: string[]) =>
  new RegExp(`\\\\(?:${commands.join('|')})(?![a-zA-Z])`)
const begins = (...names: string[]) =>
  new RegExp(`\\\\begin\\s*\\{(?:${names.join('|')})`)

/**
 * Packages that slides may need, and how to tell. `own` ones have commands
 * that no other package has, so they are loaded even if the class of the
 * report loads them; the others only when the report names them.
 */
const PACKAGES: { name: string; when: RegExp; own?: boolean }[] = [
  {
    name: 'booktabs',
    when: uses(
      'toprule',
      'midrule',
      'bottomrule',
      'cmidrule',
      'addlinespace',
      'specialrule'
    ),
    own: true,
  },
  { name: 'hhline', when: uses('hhline'), own: true },
  {
    name: 'arydshln',
    when: uses('hdashline', 'cdashline', 'firsthdashline', 'lasthdashline'),
    own: true,
  },
  { name: 'multirow', when: uses('multirow'), own: true },
  { name: 'makecell', when: uses('makecell', 'thead', 'Xhline'), own: true },
  {
    name: 'array',
    when: /\\newcolumntype|\\begin\{tabular[*x]?\}.*(?:[><]\{|\bm\{)|\\arraybackslash/,
    own: true,
  },
  { name: 'tabularx', when: begins('tabularx'), own: true },
  { name: 'tabulary', when: begins('tabulary'), own: true },
  { name: 'dcolumn', when: /\bD\{/ },
  { name: 'diagbox', when: uses('diagbox'), own: true },
  {
    name: 'siunitx',
    when: /\\(?:SI|si|num|unit|qty|ang|tablenum)(?:range|list|product)?(?![a-zA-Z])|\\begin\{tabular\*?\}\{.*S/,
  },
  {
    name: 'mathtools',
    when: /\\(?:coloneqq|eqqcolon|mathclap|mathllap|mathrlap|prescript|DeclarePairedDelimiterX?|splitfrac|vcentcolon|underbracket|overbracket|smashoperator|adjustlimits|MoveEqLeft|shortintertext)(?![a-zA-Z])|\{(?:dcases|rcases|multlined|[pbvBV]?matrix\*|smallmatrix\*)/,
    own: true,
  },
  { name: 'unicode-math', when: /\$|\\begin\{(?:eq|al|ga|mu|fl)/ },
  { name: 'bm', when: uses('bm'), own: true },
  { name: 'mathrsfs', when: uses('mathscr'), own: true },
  { name: 'dsfont', when: uses('mathds'), own: true },
  { name: 'bbm', when: uses('mathbbm'), own: true },
  { name: 'stmaryrd', when: /\$|\\begin\{/ },
  { name: 'esint', when: /int/ },
  { name: 'esvect', when: uses('vv') },
  { name: 'physics', when: /\$|\\begin\{(?:eq|al|ga|mu)/ },
  { name: 'braket', when: /\\(?:bra|ket|braket|set)(?![a-z])/i },
  { name: 'units', when: uses('unit', 'unitfrac', 'nicefrac') },
  { name: 'nicefrac', when: uses('nicefrac'), own: true },
  { name: 'xfrac', when: uses('sfrac'), own: true },
  { name: 'mhchem', when: uses('ce', 'pu') },
  { name: 'chemformula', when: uses('ch') },
  { name: 'chemfig', when: uses('chemfig'), own: true },
  {
    name: 'cancel',
    when: uses('cancel', 'bcancel', 'xcancel', 'cancelto'),
    own: true,
  },
  { name: 'esdiff', when: /\\diffp?(?![a-zA-Z])/ },
  { name: 'commath', when: /\$|\\begin\{/ },
  { name: 'derivative', when: uses('odv', 'pdv', 'odif', 'pdif') },
  { name: 'diffcoeff', when: uses('diff', 'diffp', 'difs', 'Diff') },
  { name: 'tensor', when: uses('tensor', 'indices') },
  { name: 'slashed', when: uses('slashed'), own: true },
  {
    name: 'upgreek',
    when: /\\[Uu]p(?!arrow|downarrow|lus|harpoon|silon|shape)[a-z]/,
  },
  { name: 'extarrows', when: /\\x[a-z]*(?:arrow|equal)/ },
  { name: 'empheq', when: begins('empheq') },
  { name: 'centernot', when: uses('centernot'), own: true },
  { name: 'mleftright', when: uses('mleft', 'mright'), own: true },
  { name: 'nccmath', when: uses('medmath', 'mfrac', 'mmatrix') },
  { name: 'accents', when: uses('accentset', 'underaccent', 'ring') },
  {
    name: 'gensymb',
    when: uses('degree', 'celsius', 'ohm', 'micro', 'perthousand'),
  },
  {
    name: 'wasysym',
    when: uses(
      'male',
      'female',
      'smiley',
      'frownie',
      'checked',
      'diameter',
      'astrosun',
      'permil'
    ),
  },
  { name: 'IEEEtrantools', when: /IEEEeqnarray/, own: true },
  {
    name: 'tikz',
    when: /\\begin\s*\{tikzpicture\}|\\tikz(?![a-zA-Z])/,
    own: true,
  },
  {
    name: 'pgfplots',
    when: /\\begin\s*\{(?:axis|semilog|loglog|groupplot|polaraxis)|\\pgfplots/,
    own: true,
  },
  { name: 'pgfplotstable', when: /\\pgfplotstable/, own: true },
  { name: 'circuitikz', when: begins('circuitikz'), own: true },
  { name: 'tikz-cd', when: begins('tikzcd'), own: true },
  { name: 'forest', when: begins('forest'), own: true },
  { name: 'pgfgantt', when: begins('ganttchart'), own: true },
  { name: 'adjustbox', when: begins('adjustbox'), own: true },
  { name: 'csquotes', when: uses('enquote'), own: true },
  { name: 'ulem', when: uses('uline', 'sout', 'uwave', 'xout') },
  { name: 'soul', when: uses('hl', 'ul', 'st', 'so') },
  { name: 'xspace', when: uses('xspace'), own: true },
  { name: 'hologo', when: uses('hologo'), own: true },
  { name: 'pifont', when: uses('ding'), own: true },
  { name: 'fontawesome5', when: /\\fa[A-Z]/ },
  { name: 'fontawesome', when: /\\fa[A-Z]/ },
  { name: 'eurosym', when: uses('euro', 'EUR') },
  {
    name: 'metalogo',
    when: uses('XeLaTeX', 'LuaLaTeX', 'XeTeX', 'LuaTeX'),
    own: true,
  },
  {
    name: 'etoolbox',
    when: uses(
      'ifdefempty',
      'ifstrempty',
      'ifblank',
      'ifdefstring',
      'ifstrequal'
    ),
    own: true,
  },
  { name: 'ifthen', when: uses('ifthenelse', 'equal'), own: true },
]

/** Commands that mean something else in beamer */
const BEAMER_COMMANDS = new Set(
  'alert structure pause only uncover visible invisible onslide alt temporal action note frame block column institute logo subtitle frametitle framesubtitle titlepage insertframenumber usebeamercolor example keywords subject mode'.split(
    ' '
  )
)
// Names of amssymb, which beamer loads and a report may give to its own
const SYMBOLS =
  /^(?:square|blacksquare|Box|Diamond|checkmark|therefore|because|complement|hslash|hbar|eth|beth|gimel|daleth|Bbbk|lhd|rhd|Join|leadsto|angle|Re|Im|varnothing|nexists|mho|bigstar|lozenge|digamma|backepsilon|Finv|Game)$/

const indent = (text: string, by: string) =>
  text
    .split('\n')
    .map(line => (line.trim() ? by + line : ''))
    .join('\n')

// [ and < after \item would be an option of it
const item = ({ tex }: Point) =>
  `\\item ${/^[[<]/.test(tex) ? '{}' : ''}${wrap(tex, '      ')}`

function lineList(lines: Point[], numbered: boolean) {
  const env = numbered ? 'enumerate' : 'itemize'
  return [
    `\\begin{${env}}`,
    ...lines.map(line => `  ${item(line)}`),
    `\\end{${env}}`,
  ].join('\n')
}

const captionLine = (caption: string) =>
  caption ? [`  \\caption{${wrap(caption, '    ')}}`] : []

function figureCode({ pictures, drawing, caption }: Figure) {
  const long = caption.length > 130
  if (drawing) {
    return [
      '\\begin{figure}',
      '  \\centering',
      `  \\begin{adjustbox}{max width=\\textwidth, max height=${long ? '0.6' : '0.66'}\\textheight}`,
      indent(drawing, '    '),
      '  \\end{adjustbox}',
      ...captionLine(caption),
      '\\end{figure}',
    ].join('\n')
  }
  const include = (
    { path, options }: Figure['pictures'][number],
    width: string,
    height: string
  ) =>
    `\\includegraphics[width=${width}, height=${height}\\textheight, keepaspectratio${options ? `, ${options}` : ''}]{${path}}`
  if (pictures.length === 1) {
    return [
      '\\begin{figure}',
      '  \\centering',
      `  ${include(pictures[0], '0.9\\textwidth', long ? '0.56' : '0.64')}`,
      ...captionLine(caption),
      '\\end{figure}',
    ].join('\n')
  }
  const perRow = pictures.length === 2 || pictures.length === 4 ? 2 : 3
  const rows = Math.ceil(pictures.length / perRow)
  const height = rows === 1 ? '0.5' : '0.24'
  const width = perRow === 2 ? '0.48' : '0.31'
  const lines = ['\\begin{figure}', '  \\centering']
  pictures.forEach((picture, index) => {
    lines.push(
      `  \\begin{minipage}[t]{${width}\\textwidth}`,
      '    \\centering',
      `    ${include(picture, '\\linewidth', height)}`,
      ...(picture.caption
        ? [`    \\\\ {\\footnotesize ${wrap(picture.caption, '    ')}}`]
        : []),
      `  \\end{minipage}${(index + 1) % perRow === 0 || index === pictures.length - 1 ? '' : '\\hfill'}`
    )
    if ((index + 1) % perRow === 0 && index < pictures.length - 1) {
      lines.push('', '  \\medskip')
    }
  })
  return [...lines, ...captionLine(caption), '\\end{figure}'].join('\n')
}

function tableCode({ code, rows, width, caption }: Table) {
  const size =
    rows.length > 9 || width > 85
      ? '\\footnotesize'
      : rows.length > 7 || width > 62
        ? '\\small'
        : ''
  return [
    '\\begin{table}',
    '  \\centering',
    ...captionLine(caption),
    ...(size ? [`  ${size}`] : []),
    ...(width > 56
      ? [
          '  \\begin{adjustbox}{max width=\\textwidth}',
          indent(code, '    '),
          '  \\end{adjustbox}',
        ]
      : [indent(code, '  ')]),
    '\\end{table}',
  ].join('\n')
}

/** About how wide the widest line of a formula is, in letters */
export function formulaWidth(tex: string) {
  const lines = tex.split(/\\\\(?:\[[^\]]*\])?/)
  return Math.max(
    ...lines.map(
      line =>
        line
          .replace(
            /\\(?:frac|dfrac|tfrac)\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
            (_, a, b) => (a.length > b.length ? a : b)
          )
          .replace(
            /\\(?:left|right|displaystyle|mathrm|mathbf|text|bm|label\{[^{}]*\})(?![a-zA-Z])/g,
            ''
          )
          .replace(/\\[a-zA-Z]+/g, 'x')
          .replace(/[\s{}&_^]|\\./g, '').length
    )
  )
}

function equationCode({ env, args, tex, lead, after }: Equation) {
  const name = `${env.replace(/\*$/, '')}*`
  const rows = tex.split(/\\\\/).length
  const width = formulaWidth(tex)
  const size =
    rows > 7 || width > 88
      ? '\\footnotesize'
      : rows > 5 || width > 68
        ? '\\small'
        : ''
  const body = `\\begin{${name}}${args}\n${indent(
    tex
      .split('\n')
      .map(line => line.trim())
      .join('\n'),
    '  '
  )}\n\\end{${name}}`
  return [
    ...(lead ? [wrap(lead.tex, '')] : []),
    ...(size ? [`{${size}`, body, '}'] : [body]),
    ...(after ? [wrap(after.tex, '')] : []),
  ].join('\n')
}

/** What stands between \begin{frame}{...} and \end{frame} */
export function slideBody(slide: Slide, report: Report, cited: string[]) {
  switch (slide.kind) {
    case 'outline':
      return '\\tableofcontents'
    case 'points':
      return lineList(
        slide.lines.filter(({ on }) => on),
        false
      )
    case 'list': {
      const lines = lineList(
        slide.lines.filter(({ on }) => on),
        slide.numbered
      )
      return slide.lead ? `${wrap(slide.lead.tex, '')}\n${lines}` : lines
    }
    case 'figure':
      return figureCode(slide.figure)
    case 'table':
      return tableCode(slide.table)
    case 'equation':
      return equationCode(slide.equation)
    case 'statement':
      return [
        `\\begin{block}{${slide.statement.title}}`,
        `  ${wrap(slide.statement.tex, '  ')}`,
        '\\end{block}',
      ].join('\n')
    case 'references':
      return [
        ...(cited.length > 5 ? ['\\footnotesize'] : ['\\small']),
        '\\begin{itemize}',
        ...cited.map(key => {
          const { authors, year, title, entry } = report.papers.get(key)!
          if (entry) return `  \\item ${wrap(escapeEntry(entry), '      ')}`
          const name = escapeEntry(authors)
          const parts = [
            year ? `${name} (${year})`.trim() : name,
            title ? `\\emph{${escapeEntry(title)}}` : '',
          ].filter(Boolean)
          return `  \\item ${wrap(`${parts.join(', ')}.`, '      ')}`
        }),
        '\\end{itemize}',
      ].join('\n')
    default:
      return ''
  }
}

function frame(slide: Slide, report: Report, cited: string[]) {
  if (slide.kind === 'title') {
    return '\\begin{frame}[plain]\n  \\titlepage\n\\end{frame}'
  }
  if (slide.kind === 'end') {
    return [
      '\\begin{frame}[plain]',
      '  \\centering',
      '  \\vfill',
      `  {\\Large\\bfseries ${slide.title}\\par}`,
      '  \\vfill',
      '\\end{frame}',
    ].join('\n')
  }
  const body = slideBody(slide, report, cited)
  // & in a drawing is read before beamer sees the frame
  const fragile =
    slide.kind === 'figure' && slide.figure.drawing
      ? '[fragile]'
      : slide.kind === 'references' && cited.length > 8
        ? '[allowframebreaks]'
        : ''
  return `\\begin{frame}${fragile}{${wrap(slide.title, '  ')}}\n${indent(body, '  ')}\n\\end{frame}`
}

const definitionsOf = (preamble: string, pattern: RegExp) =>
  Array.from(preamble.matchAll(pattern), ([definition]) => definition.trim())

/** Commands with one argument in braces that may hold others */
function wholeCommands(preamble: string, name: RegExp) {
  const found: string[] = []
  for (const match of preamble.matchAll(
    new RegExp(
      `\\\\(?:${name.source})(?![a-zA-Z])\\s*(?:\\[[^\\]]*\\]\\s*)?`,
      'g'
    )
  )) {
    const group = readGroup(preamble, match.index + match[0].length)
    const inner = group && preamble.slice(group.start, group.end)
    // one in the definition of a command says nothing by itself
    if (
      group &&
      inner &&
      (!/#\d/.test(inner) || /\/\.(?:style|code|pic)/.test(inner))
    ) {
      found.push(preamble.slice(match.index, group.next).trim())
    }
  }
  return found
}

const SCRIPT_SETUP =
  /\\usepackage\s*(?:\[[^\]]*\]\s*)?\{(?:fontspec|polyglossia|babel)\}|\\(?:set(?:main|default|other)languages?|set(?:main|sans|mono)font|newfontfamily|babelprovide|babelfont)(?![a-zA-Z])\s*(?:\\[a-zA-Z]+|\{\\[a-zA-Z]+\})?(?:\s*\[[^\]]*\]|[ \t]*\{[^{}]*\})*/g

/** Letters that the first font of every compiler has */
const LATIN = /^[\x00-\x7f\u00a0-\u024f\u2010-\u2026€™]*$/

const ENGLISH =
  /^(?:english|british|american|UKenglish|USenglish|australian|canadian|main|provide|shorthands)/

function preamble(
  content: string,
  report: Report,
  options: DeckOptions,
  slides: Slide[]
) {
  const source = report.preamble
  const loaded = new Map(
    loadedPackages(source).map(({ name, options }) => [name, options])
  )
  const figures = slides.flatMap(slide =>
    slide.kind === 'figure' ? [slide.figure] : []
  )
  const drawings = figures.some(({ drawing }) => drawing)
  const tables = slides.some(({ kind }) => kind === 'table')

  const setup: string[] = []
  if (drawings) {
    setup.push(
      ...wholeCommands(source, /tikzset|ctikzset|pgfplotsset/),
      // the old way, which many flowcharts on the web still have
      ...definitionsOf(
        source,
        /\\tikzstyle\s*(?:\{[^{}]*\}|[a-zA-Z ]+)\s*\+?=\s*\[(?:[^[\]{}]|\{[^{}]*\})*\]/g
      )
    )
  }
  const columnTypes = tables
    ? Array.from(
        source.matchAll(
          /\\newcolumntype\s*\{?\s*([a-zA-Z])\s*\}?\s*(?:\[\d\])?\s*(?=\{)/g
        )
      ).flatMap(match => {
        const body = readGroup(source, match.index + match[0].length)
        const used = new RegExp(
          `\\\\begin\\{tabular[*x]?\\}.*${match[1]}`
        ).test(content)
        return body && used ? [source.slice(match.index, body.next)] : []
      })
    : []
  setup.push(...columnTypes)

  const macros = neededMacros([content, ...setup].join('\n'), report.macros)
  const everything = [content, ...setup, ...macros.map(({ raw }) => raw)].join(
    '\n'
  )

  const units = wholeUnits(source, everything)
  const colors = definitionsOf(
    source,
    /\\(?:definecolor|colorlet|providecolor)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}\s*(?:\{[^{}]*\}\s*){1,2}/g
  ).filter(definition => {
    const name = /\{([^{}]*)\}/.exec(definition)![1]
    return new RegExp(`\\b${name.replace(/\W/g, '\\$&')}\\b`).test(everything)
  })

  const colorOptions = (loaded.get('xcolor') ?? '')
    .split(',')
    .map(option => option.trim())
    .filter(option =>
      /^(?:table|dvipsnames|svgnames|x11names)\*?$/.test(option)
    )
  if (
    /\\(?:rowcolor|cellcolor|columncolor|rowcolors|arrayrulecolor)(?![a-zA-Z])/.test(
      everything
    ) &&
    !colorOptions.includes('table')
  ) {
    colorOptions.push('table')
  }
  const classOptions = [
    ...(options.shape === '169' ? ['aspectratio=169'] : []),
    '11pt',
    ...(colorOptions.length > 0 ? [`xcolor={${colorOptions.join(',')}}`] : []),
  ]

  const lines = [
    `\\documentclass[${classOptions.join(',')}]{beamer}`,
    ...THEME_CODE[options.theme],
    '',
  ]

  const latin = LATIN.test(everything)
  const language = loaded.get('babel')
  const otherLanguage =
    language !== undefined &&
    language.split(',').some(one => one.trim() && !ENGLISH.test(one.trim()))
  if (!latin || otherLanguage) {
    const script = [...new Set(definitionsOf(source, SCRIPT_SETUP))]
    lines.push(
      ...script,
      // the fonts that a report sets up are those with serifs
      ...(latin ? [] : ['\\usefonttheme{serif}'])
    )
  }
  if (latin && !/^(?:xe|lua)/.test(options.compiler ?? 'pdflatex')) {
    lines.push('\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}')
  }
  for (const { name, when, own } of PACKAGES) {
    if (!(own || loaded.has(name)) || !when.test(everything)) continue
    const packageOptions = loaded.get(name)
    lines.push(
      `\\usepackage${packageOptions ? `[${packageOptions}]` : ''}{${name}}`
    )
  }
  if (!loaded.has('siunitx') && /\\(?:SI|qty|si)\s*\{/.test(content)) {
    if (!macros.some(({ name }) => /^(?:SI|qty|si)$/.test(name))) {
      lines.push('\\usepackage{siunitx}')
    }
  }
  if (lines.some(line => line.endsWith('{unicode-math}'))) {
    lines.push(
      '\\usefonttheme{professionalfonts}',
      ...wholeCommands(source, /setmathfont/)
    )
  }
  if (loaded.has('siunitx') && lines.some(line => line.endsWith('{siunitx}'))) {
    lines.push(...wholeCommands(source, /sisetup/))
  }
  if (drawings) {
    const libraries = (command: string) => [
      ...new Set(
        Array.from(
          source.matchAll(
            new RegExp(`\\\\${command}\\s*[{[]([^}\\]]*)[}\\]]`, 'g')
          )
        ).flatMap(([, names]) =>
          names
            .split(',')
            .map(name => name.trim())
            .filter(Boolean)
        )
      ),
    ]
    const tikz = libraries('usetikzlibrary')
    const plots = libraries('usepgfplotslibrary')
    if (tikz.length > 0) lines.push(`\\usetikzlibrary{${tikz.join(', ')}}`)
    if (plots.length > 0 && lines.some(line => line.includes('{pgfplots}'))) {
      lines.push(`\\usepgfplotslibrary{${plots.join(', ')}}`)
    }
  }
  if (figures.some(({ pictures }) => pictures.length > 0)) {
    const paths = /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/.exec(source)
    if (paths) lines.push(paths[0])
  }

  const own = [
    ...new Set(colors),
    ...units,
    ...define(macros, loaded),
    ...setup,
  ]
  if (own.length > 0) {
    const internal = own.some(line => line.includes('@'))
    lines.push(
      '',
      '% Commands of the report',
      ...(internal ? ['\\makeatletter'] : []),
      ...own,
      ...(internal ? ['\\makeatother'] : [])
    )
  }
  return { lines, renamed: macros.filter(isBeamerName).map(({ name }) => name) }
}

const isBeamerName = ({ name, type }: Macro) =>
  type !== 'environment' && BEAMER_COMMANDS.has(name)

function wholeUnits(source: string, tex: string) {
  const units: string[] = []
  for (const unit of source.matchAll(
    /\\DeclareSIUnit\s*(?:\[[^\]]*\]\s*)?(?:\{\s*)?\\([a-zA-Z]+)(?:\s*\})?/g
  )) {
    const symbol = readGroup(source, unit.index + unit[0].length)
    if (symbol && uses(unit[1]).test(tex)) {
      units.push(source.slice(unit.index, symbol.next))
    }
  }
  return units
}

function define(macros: Macro[], loaded: Map<string, string>) {
  const symbols = ['amssymb', 'newtxmath', 'newpxmath', 'amsfonts']
  const defined = new Set<string>()
  return macros.flatMap(macro => {
    const { name, raw, type, renews } = macro
    const before = defined.has(name)
    defined.add(name)
    if (type === 'let' || type === 'environment' || before) return [raw]
    if (renews) return [`\\providecommand{\\${name}}{}`, raw]
    return SYMBOLS.test(name) && !symbols.some(one => loaded.has(one))
      ? [`\\let\\${name}\\relax`, raw]
      : [raw]
  })
}

const THEME_CODE: Record<Theme, string[]> = {
  simple: [
    '\\usecolortheme{dove}',
    '\\setbeamercolor{structure}{fg=blue!55!black}',
    '\\setbeamercolor{frametitle}{fg=blue!55!black}',
    '\\setbeamerfont{frametitle}{series=\\bfseries}',
    '\\setbeamertemplate{navigation symbols}{}',
    '\\setbeamertemplate{footline}[frame number]',
  ],
  madrid: ['\\usetheme{Madrid}', '\\setbeamertemplate{navigation symbols}{}'],
  frankfurt: [
    '\\usetheme{Frankfurt}',
    '\\setbeamertemplate{navigation symbols}{}',
  ],
  metropolis: ['\\usetheme{metropolis}'],
}

/** A short form without line breaks, for the foot of each slide */
function shortForm(tex: string, most: number) {
  const short = tex
    .replace(/\\\\\s*/g, ', ')
    .replace(/\s*\\and\s*/g, ', ')
    .replace(/\s+/g, ' ')
  if (short === tex && tex.length <= most) return ''
  if (short.length <= most) return `[${short}]`
  // "First Student et al.", or the first words of a long title
  const first = short.split(', ')[0]
  return /[,]/.test(short) && first.length <= most && !/[\\${}[\]]/.test(first)
    ? `[${first} et~al.]`
    : ''
}

/** The first words of a long title, which the foot of a slide has room for */
function shortTitle(tex: string) {
  if (tex.length <= 36) return ''
  const words = tex.slice(0, 32).replace(/\s\S*$/, '')
  return /^(?:[^\\{}$[\]]|\\[&%#_])+$/.test(words) ? `[${words} \\dots]` : ''
}

/** The whole file */
export function slidesFile(deck: Deck, report: Report, options: DeckOptions) {
  const slides = chosenSlides(deck)
  const cited = citedPapers(deck)
  const { title, author, institute, date } = deck.details
  const firstSlide = slides.find(({ kind }) => kind === 'title')
  const shown = firstSlide?.title ?? title

  const parts: string[] = []
  const sections = new Set<number>()
  const hasOutline = slides.some(({ kind }) => kind === 'outline')
  for (const slide of slides) {
    if (slide.group !== -1 && !sections.has(slide.group)) {
      sections.add(slide.group)
      parts.push(`\\section{${deck.groups[slide.group]}}`)
    }
    parts.push(frame(slide, report, cited))
  }
  const details = [
    `\\title${shortTitle(shown)}{${wrap(shown, '  ')}}`,
    ...(author ? [`\\author${shortForm(author, 40)}{${author}}`] : []),
    ...(institute
      ? [
          // a long name would run out of the line at the foot of a slide
          `\\institute${institute.length > 24 ? '[]' : ''}{${institute}}`,
        ]
      : []),
    ...(date ? [`\\date{${date}}`] : []),
  ]
  const content = [...details, ...parts].join('\n\n')
  const { lines, renamed } = preamble(content, report, options, slides)

  let text = [
    `% Slides made from ${report.path.replace(/[\r\n]/g, ' ')}. Change anything you like: the report stays as it is.`,
    ...lines,
    ...(hasOutline && sections.size > 9
      ? ['\\setbeamerfont{section in toc}{size=\\small}']
      : []),
    '',
    ...details,
    '',
    '\\begin{document}',
    '',
    parts.join('\n\n'),
    '',
    '\\end{document}',
    '',
  ].join('\n')
  for (const name of renamed) {
    text = text.replace(
      new RegExp(`\\\\${name}(?![a-zA-Z@])`, 'g'),
      `\\report${name}`
    )
  }
  return text
}
