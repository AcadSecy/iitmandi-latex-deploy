// Works out the lines that a document needs before it can print a language,
// for the compiler that it is made with.
import {
  lineChanges,
  narrowChanges,
  readPageSetup,
  type TextChange,
} from '../../../page-setup/frontend/js/preamble'
import { blockInsertion } from '../../../insert-plot/frontend/js/block-insertion'
import {
  compilerState,
  hindiSetupChanges,
  readHindiSetup,
} from '../../../hindi-typing/frontend/js/hindi-setup'
import {
  addAfter,
  addBefore,
  addToEnd,
  classOf,
  commandsOf,
  keyOf,
  loadOf,
  readable,
  setOptions,
  splitList,
  type Command,
} from './preamble-scan'
import {
  languageOf,
  type EastAsian,
  type European,
  type Indic,
  type Language,
  type LanguageId,
  type RightToLeft,
} from './languages'

export type Engine = 'pdflatex' | 'latex' | 'xelatex' | 'lualatex'

/** What stands around text in the language; empty where it needs nothing */
export type Wrap = { open: string; close: string }

export type Blocked =
  /** babel is loaded by the class or by another file */
  | 'babel-elsewhere'
  /** the options of babel have comments in them */
  | 'options-with-comments'
  /** polyglossia and LuaLaTeX write numbers in Arabic text backwards */
  | 'right-to-left'

export type Plan = {
  state: 'ready' | 'add' | 'blocked'
  blocked: Blocked | null
  /** The whole document would be in the language */
  whole: boolean
  /** Whether that can be chosen for this document */
  canBeWhole: boolean
  wrap: Wrap
  /** The changed document, and the lines that are new or different in it */
  text: string
  lines: string[]
  /** yes: the compiler is right; switches: the next compile changes it */
  compiler: 'yes' | 'switches' | 'named' | 'no'
}

export type Options = {
  compiler: string | undefined
  whole: boolean
  /** The preamble with the files it loads, where there are some */
  preamble?: string
}

const WITH_FONTSPEC = [
  'fontspec',
  'polyglossia',
  'unicode-math',
  'mathspec',
  'xeCJK',
  'ctex',
  'luatexja-fontspec',
]
const NONE: Wrap = { open: '', close: '' }
const command = (name: string): Wrap => ({ open: `\\${name}{`, close: '}' })

type Context = {
  doc: string
  /** The commands of the file itself */
  own: Command[]
  /** The commands of the file and of the files that it loads */
  all: Command[]
  code: string
  engine: Engine
  isSans: boolean
}

const has = (context: Context, pattern: string) =>
  new RegExp(pattern).test(context.code)

const definesFont = (context: Context, name: string) =>
  has(context, `\\\\(?:newfontfamily|newfontface)\\s*\\{?\\s*\\\\${name}\\b`)

const definesCommand = (context: Context, name: string) =>
  has(
    context,
    `\\\\(?:(?:re)?new|provide)(?:command|robustcmd)\\*?\\s*\\{?\\s*\\\\${name}\\b`
  )

function engineOf(compiler: string | undefined, doc: string, all: Command[]) {
  if (compiler === 'xelatex' || compiler === 'lualatex') return compiler
  if (compiler === 'latex') return 'latex'
  const named = doc
    .match(
      /^[ \t]*%[ \t]*![ \t]*TEX[ \t]+(?:TS-)?program[ \t]*=[ \t]*([a-z]+)/im
    )?.[1]
    .toLowerCase()
  if (named && /^(?:pdf|xe|lua)?latex$/.test(named)) return named as Engine
  if (loadOf(all, 'luatexja', 'luatexja-fontspec', 'luacode')) return 'lualatex'
  return loadOf(all, ...WITH_FONTSPEC) ||
    /^ctex/.test(classOf(all).name) ||
    all.some(({ name }) => name === 'babelfont')
    ? 'xelatex'
    : 'pdflatex'
}

function readContext(doc: string, { compiler, preamble }: Options): Context {
  const own = commandsOf(doc)
  const all = preamble ? [...own, ...commandsOf(preamble)] : own
  const code = readable(preamble ?? '') + '\n' + readable(doc)
  return {
    doc,
    own,
    all,
    code,
    engine: engineOf(compiler, doc, all),
    isSans:
      /^(?:beamer|tikzposter|sciposter)$/.test(classOf(own).name) ||
      /\\familydefault\}?\s*\{?\s*\\sfdefault/.test(code),
  }
}

/** After the last of some commands, or else with its package after the class */
function addLines(
  { doc, own, all }: Context,
  packages: string[],
  load: string,
  lines: string[],
  also: RegExp = /^$/
) {
  const loaded = loadOf(own, ...packages)
  // After newtxtext fontspec finds no font by its name, so go before it
  const times = loadOf(own, 'newtxtext', 'newtx')
  const isLate = times && loaded && !loaded.options && times.from < loaded.from
  if (loaded && !isLate) {
    const last = own.findLast(
      found =>
        found === loaded || (also.test(found.name) && found.to > loaded.to)
    )!
    return addAfter(doc, last, lines)
  }
  if (!isLate && loadOf(all, ...packages)) return addToEnd(doc, lines) ?? doc
  return addAfter(doc, classOf(own).command!, [load, ...lines])
}

type Result =
  | { ready: Wrap }
  | { text: string; wrap: Wrap }
  | { blocked: Blocked; wrap: Wrap }

// ------------------------------------------------------------ Indian scripts

const SETS_LANGUAGE = /^set(?:main|default|other)languages?$/

function polyglossiaHas({ all }: Context, names: string[]) {
  return all.some(
    ({ name, args }) =>
      SETS_LANGUAGE.test(name) &&
      splitList(args[0] ?? '').some(language => names.includes(language))
  )
}

function planHindi(context: Context): Result {
  const setup = readHindiSetup(context.code)
  if (setup) return { ready: setup.wrap ?? NONE }
  const changes = hindiSetupChanges(context.doc)
  const text = applyChanges(context.doc, changes)
  return { text, wrap: command('texthindi') }
}

function planIndic(language: Indic, context: Context): Result {
  const { id, font, script, serif, sans } = language
  const wrap = command(`text${id}`)
  if (definesCommand(context, `text${id}`)) return { ready: wrap }
  const hasBabel = loadOf(context.all, 'babel')
  const features =
    `Script=${script}` +
    (context.engine === 'lualatex' ? ',Renderer=HarfBuzz' : '')
  const fontLine = (name: string, family: string) =>
    definesFont(context, name)
      ? []
      : [`\\newfontfamily\\${name}[${features}]{${family}}`]
  if (language.polyglossia && !hasBabel) {
    if (polyglossiaHas(context, [id])) {
      const isMain = context.all.some(
        ({ name, args }) =>
          /^set(?:main|default)language$/.test(name) && args[0]?.trim() === id
      )
      return { ready: isMain ? NONE : wrap }
    }
    return {
      wrap,
      text: addLines(
        context,
        ['polyglossia'],
        '\\usepackage{polyglossia}',
        [
          `\\setotherlanguage{${id}}`,
          ...fontLine(`${font}font`, serif),
          ...(context.isSans ? fontLine(`${font}fontsf`, sans) : []),
        ],
        /^(?:set(?:main|default|other)languages?|newfontfamily)$/
      ),
    }
  }
  return {
    wrap,
    text: addLines(
      context,
      WITH_FONTSPEC,
      '\\usepackage{fontspec}',
      [
        ...fontLine(`${font}font`, context.isSans ? sans : serif),
        `\\newcommand{\\text${id}}[1]{{\\${font}font #1}}`,
      ],
      /^(?:newfontfamily|newcommand|set(?:main|sans|mono)font)$/
    ),
  }
}

// ------------------------------------------------------------- right to left

function planRightToLeft(language: RightToLeft, context: Context): Result {
  const { id, font, features } = language
  const own = command(`text${id}`)
  if (definesCommand(context, `text${id}`) || polyglossiaHas(context, [id])) {
    return { ready: own }
  }
  const foreign = command(`foreignlanguage{${id}}`)
  const babel = loadOf(context.own, 'babel')
  const provided = context.all.some(
    ({ name, args }) => name === 'babelprovide' && args[0]?.trim() === id
  )
  if (provided || babelLanguages(context).includes(id)) {
    return { ready: foreign }
  }
  if (context.engine !== 'lualatex') {
    return {
      wrap: own,
      text: addLines(
        context,
        WITH_FONTSPEC,
        '\\usepackage{fontspec}',
        [
          ...(definesFont(context, `${id}font`)
            ? []
            : [`\\newfontfamily\\${id}font[${features}]{${font}}`]),
          ...(has(context, '\\\\TeXXeTstate') ? [] : ['\\TeXXeTstate=1']),
          `\\newcommand{\\text${id}}[1]{{\\${id}font\\beginR #1\\endR}}`,
        ],
        /^(?:newfontfamily|newcommand|set(?:main|sans|mono)font)$/
      ),
    }
  }
  // LuaLaTeX: babel puts numbers and Latin words in the right order
  if (loadOf(context.all, 'polyglossia')) {
    return { blocked: 'right-to-left', wrap: own }
  }
  const provide = [`\\babelprovide[import]{${id}}`]
  const withFont = addLines(
    context,
    WITH_FONTSPEC,
    '\\usepackage{fontspec}',
    [
      ...(definesFont(context, `${id}font`)
        ? []
        : [
            `\\newfontfamily\\${id}font[${features},Renderer=HarfBuzz]{${font}}`,
          ]),
      `\\newcommand{\\text${id}}[1]{\\foreignlanguage{${id}}{\\${id}font #1}}`,
    ],
    /^(?:newfontfamily|newcommand|set(?:main|sans|mono)font)$/
  )
  const commands = commandsOf(withFont)
  const load = loadOf(commands, 'babel')
  if (!load) {
    if (babel || loadOf(context.all, 'babel')) {
      return { blocked: 'babel-elsewhere', wrap: own }
    }
    return {
      wrap: own,
      text: addAfter(withFont, classOf(commands).command!, [
        '\\usepackage[bidi=basic,english]{babel}',
        ...provide,
      ]),
    }
  }
  const text = addAfter(withFont, load, provide)
  const options = splitList(load.options?.text ?? '')
  if (options.some(option => keyOf(option) === 'bidi')) {
    return { wrap: own, text }
  }
  const changed = setOptions(text, load, ['bidi=basic', ...options])
  return changed === null
    ? { blocked: 'options-with-comments', wrap: own }
    : { wrap: own, text: changed }
}

// ------------------------------------------------------------------- Europe

const isLanguageOption = (option: string) =>
  /^[a-z]+$/i.test(option) &&
  !/^(?:safe|math|config|headfoot|noconfigs|showlanguages|silent|hyphenmap|provide|base|KeepShorthandsActive|activeacute|activegrave|strings|nocase)$/i.test(
    option
  )

/** What LaTeX calls the fonts of these packages */
const FAMILIES: Record<string, string> = {
  lmodern: 'lmr',
  times: 'ptm',
  mathptmx: 'ptm',
  tgtermes: 'qtm',
  newtxtext: 'ntxtlf',
  mathpazo: 'ppl',
  palatino: 'ppl',
}

/** Options of the class that babel takes for languages as well */
const CLASS_LANGUAGES =
  /^(?:english|american|british|UKenglish|USenglish|hindi|french|francais|n?german|n?austrian|spanish|russian|greek|italian|portuguese|brazil(?:ian)?|dutch|polish)$/

/** The languages of babel, the one of the document last */
function babelLanguages({ all }: Context): string[] {
  const languages: string[] = []
  let main: string | undefined
  for (const found of all) {
    if (!loadOf([found], 'babel')) continue
    for (const option of splitList(found.options?.text ?? '')) {
      if (keyOf(option) === 'main') main = option.split('=')[1].trim()
      else if (isLanguageOption(option)) languages.push(option)
    }
  }
  if (loadOf(all, 'babel')) {
    languages.unshift(
      ...classOf(all).options.filter(option => CLASS_LANGUAGES.test(option))
    )
  }
  return [
    ...languages.filter(language => language !== main),
    ...(main ? [main] : []),
  ]
}

function planEuropean(
  language: European,
  context: Context,
  whole: boolean
): Result {
  const { id, babel: names, letters, more = [] } = language
  const { doc, own, all, engine, isSans } = context
  const isUnicode = engine === 'xelatex' || engine === 'lualatex'

  if (loadOf(all, 'polyglossia')) {
    const wrap = whole ? NONE : command(`text${id}`)
    if (polyglossiaHas(context, [id])) {
      return { ready: command(`text${id}`) }
    }
    return {
      wrap,
      text: addLines(
        context,
        ['polyglossia'],
        '\\usepackage{polyglossia}',
        [
          `\\set${whole ? 'main' : 'other'}language{${id}}`,
          ...(letters && !definesFont(context, `${id}font`)
            ? [
                `\\newfontfamily\\${id}font[Script=${letters.script}]{${letters.serif}}`,
                ...(isSans
                  ? [
                      `\\newfontfamily\\${id}fontsf[Script=${letters.script}]{${letters.sans}}`,
                    ]
                  : []),
              ]
            : []),
        ],
        /^(?:set(?:main|default|other)languages?|newfontfamily)$/
      ),
    }
  }

  const languages = babelLanguages(context)
  const known = languages.find(name => names.includes(name))
  const provided = all.find(
    ({ name, args }) =>
      name === 'babelprovide' && names.includes(args[0]?.trim())
  )
  const isMain = names.includes(languages.at(-1) ?? '')
  const name = known ?? provided?.args[0].trim() ?? names[0]
  const foreign = command(`foreignlanguage{${name}}`)
  if (isMain) return { ready: NONE }
  if ((known || provided) && !whole) return { ready: foreign }

  const wrap = whole ? NONE : foreign
  const load = loadOf(own, 'babel')
  if (!load && loadOf(all, 'babel')) {
    return { blocked: 'babel-elsewhere', wrap }
  }

  // Fonts and encodings with the letters
  const before: string[] = []
  const after: string[] = []
  if (isUnicode && letters) {
    const hasMainFont =
      /\\(?:setmainfont|setromanfont|babelfont\s*\{rm\})/.test(context.code)
    const option = whole && !hasMainFont ? '' : `[${name}]`
    // Files and not names: babel looks for the font after newtxtext, which
    // makes fontspec look for files only
    after.push(`\\babelfont${option}{rm}${letters.serifFiles}`)
    if (isSans) after.push(`\\babelfont${option}{sf}${letters.sansFiles}`)
  } else if (!isUnicode) {
    const encodings = all
      .filter(found => loadOf([found], 'fontenc'))
      .flatMap(found => splitList(found.options?.text ?? ''))
    const missing = letters && !encodings.includes(letters.encoding)
    if (missing) before.push(`\\usepackage[${letters.encoding},T1]{fontenc}`)
    else if (encodings.length === 0) {
      before.push('\\usepackage[T1]{fontenc}')
    }
    const substitute = (family: string, instead: string) =>
      after.push(
        `\\DeclareFontFamilySubstitution{${letters!.encoding}}{${family}}{${instead}}`
      )
    const family = Object.keys(FAMILIES).findLast(name => loadOf(all, name))
    if (letters && missing && family) {
      // These fonts have none of the letters. Without this line LaTeX takes
      // another one that has no bold.
      substitute(FAMILIES[family], 'cmr')
    }
    if (letters && missing && isSans) substitute('lmss', 'cmss')
    if (id === 'greek' && missing && loadOf(all, 'newtxtext', 'newtx')) {
      // newtxtext takes the name of the letter nu for a command of its own
      after.push('\\AtBeginDocument{\\DeclareTextSymbol{\\textnu}{LGR}{110}}')
    }
    if (
      !letters &&
      encodings.length === 0 &&
      !family &&
      readPageSetup(doc)?.setup.font === null
    ) {
      before.push('\\usepackage{lmodern}')
    }
  }

  if (!load) {
    const options = whole ? ['english', name] : [name, 'english']
    return {
      wrap,
      text: addAfter(doc, classOf(own).command!, [
        ...before,
        `\\usepackage[${[...more, ...options].join(',')}]{babel}`,
        ...after,
      ]),
    }
  }
  const options = splitList(load.options?.text ?? '')
  const missing = more.filter(option => !options.includes(option))
  let next: string[]
  if (whole) {
    next = [
      ...missing,
      ...options.flatMap(option =>
        keyOf(option) === 'main'
          ? [option.split('=')[1].trim()]
          : names.includes(option)
            ? []
            : [option]
      ),
      name,
    ]
  } else {
    // babel takes the last one for the language of the document
    const hasMain = options.some(
      option => keyOf(option) === 'main' || isLanguageOption(option)
    )
    next = [
      ...missing,
      name,
      ...options,
      ...(hasMain ? [] : [`main=${languages.at(-1) ?? 'english'}`]),
    ]
  }
  // from the back to the front, so that the places stay right
  let text: string | null = addAfter(doc, load, after)
  text = setOptions(text, load, next)
  if (text === null) return { blocked: 'options-with-comments', wrap }
  if (before.length > 0) text = addBefore(text, load, before)
  return { wrap, text }
}

// ---------------------------------------------------------------- East Asia

function planEastAsian(language: EastAsian, context: Context): Result {
  const { id, regular, bold, italic, sansRegular, known } = language
  const { code, engine, isSans, all } = context
  const isLua = engine === 'lualatex'
  const isUnicode = isLua || engine === 'xelatex'
  const ownFont = `${id}font`
  const family = { open: `{\\${ownFont} `, close: '}' }
  const hasCtex = loadOf(all, 'ctex') || /^ctex/.test(classOf(all).name)

  if (!isUnicode && loadOf(all, 'CJKutf8', 'CJK')) {
    return {
      ready: {
        open: `\\begin{CJK*}{UTF8}{${language.cjkutf8}}`,
        close: '\\end{CJK*}',
      },
    }
  }
  if (
    new RegExp(`\\\\new(?:CJK|j)fontfamily\\s*\\{?\\\\${ownFont}\\b`).test(code)
  ) {
    return { ready: family }
  }
  const mains = [
    ...code.matchAll(
      /\\set(?:CJKmainfont|mainjfont|CJKromanfont)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/g
    ),
  ].map(match => match[1])
  if (
    mains.length > 0 ? known.test(mains.at(-1)!) : hasCtex && id === 'chinese'
  ) {
    return { ready: NONE }
  }

  const features = [
    `BoldFont=${bold}`,
    ...(italic ? [`ItalicFont=${italic}`] : []),
  ]
  const packages = isLua ? ['luatexja-fontspec'] : ['xeCJK', 'ctex']
  const load = isLua ? '\\usepackage{luatexja-fontspec}' : '\\usepackage{xeCJK}'
  const also =
    /^(?:set(?:CJK)?(?:main|sans|mono)j?font|new(?:CJK|j)?fontfamily|ltjsetparameter)$/
  if (mains.length > 0 || hasCtex) {
    const define = isLua ? 'newjfontfamily' : 'newCJKfontfamily'
    return {
      wrap: family,
      text: addLines(
        context,
        packages,
        load,
        [`\\${define}\\${ownFont}[BoldFont=${bold}]{${regular}}`],
        also
      ),
    }
  }
  const main = isLua ? 'setmainjfont' : 'setCJKmainfont'
  const sans = isLua ? 'setsansjfont' : 'setCJKsansfont'
  return {
    wrap: NONE,
    text: addLines(
      context,
      packages,
      load,
      [
        `\\${main}[${features.join(',')}]{${regular}}`,
        // Greek letters and signs of maths stay in the font of the text
        ...(isLua ? ['\\ltjsetparameter{jacharrange={-2,-3}}'] : []),
        ...(isSans ? [`\\${sans}{${sansRegular}}`] : []),
      ],
      also
    ),
  }
}

// --------------------------------------------------------------------------

const applyChanges = (text: string, changes: TextChange[]) =>
  [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce(
      (now, { from, to, insert }) =>
        now.slice(0, from) + insert + now.slice(to),
      text
    )

const planFor = (language: Language, context: Context, whole: boolean) => {
  if (language.id === 'hindi') return planHindi(context)
  switch (language.kind) {
    case 'indic':
      return planIndic(language, context)
    case 'rtl':
      return planRightToLeft(language, context)
    case 'european':
      return planEuropean(language, context, whole)
    case 'cjk':
      return planEastAsian(language, context)
  }
}

/** Null when the text is not a main file (no \documentclass) */
export function planLanguage(
  doc: string,
  id: LanguageId,
  options: Options
): Plan | null {
  if (readPageSetup(doc) === null) return null
  const language = languageOf(id)
  const context = readContext(doc, options)
  const hasMainLanguage = context.all.some(({ name }) =>
    /^set(?:main|default)language$/.test(name)
  )
  const canBeWhole = language.kind === 'european' && !hasMainLanguage
  const whole = options.whole && canBeWhole
  const result = planFor(language, context, whole)
  const state: Plan['compiler'] =
    language.kind === 'european' || 'ready' in result
      ? usable(language, context, options.compiler)
      : compilerState(options.compiler, doc)
  const common = { whole, canBeWhole, compiler: state }
  if ('ready' in result) {
    return {
      ...common,
      state: 'ready',
      blocked: null,
      wrap: result.ready,
      text: doc,
      lines: [],
    }
  }
  if ('blocked' in result) {
    return {
      ...common,
      state: 'blocked',
      blocked: result.blocked,
      wrap: result.wrap,
      text: doc,
      lines: [],
    }
  }
  return {
    ...common,
    state: 'add',
    blocked: null,
    wrap: result.wrap,
    text: result.text,
    lines: lineChanges(doc, result.text).flatMap(({ insert }) =>
      insert.split('\n').filter(line => line.trim() !== '')
    ),
  }
}

/** The compiler for a language whose lines are there, or need no other one */
function usable(
  language: Language,
  { engine, all }: Context,
  compiler: string | undefined
): Plan['compiler'] {
  if (language.kind === 'european') return 'yes'
  if (engine === 'xelatex' || engine === 'lualatex') {
    return compiler === 'pdflatex' ? 'switches' : 'yes'
  }
  if (loadOf(all, 'CJKutf8', 'CJK')) return 'yes'
  return engine === 'latex' ? 'no' : 'named'
}

/** The sample line as it is written in the document */
export const sampleCode = (id: LanguageId, { wrap }: Pick<Plan, 'wrap'>) =>
  `${wrap.open}${languageOf(id).sample}${wrap.close}`

/** All changes of the plan, with the sample line at the cursor if wanted */
export function languageChanges(
  doc: string,
  id: LanguageId,
  plan: Pick<Plan, 'text' | 'wrap'>,
  sampleAt: number | null
): { changes: TextChange[]; cursor: number | null } {
  const changes = narrowChanges(doc, lineChanges(doc, plan.text))
  if (sampleAt === null) return { changes, cursor: null }
  return blockInsertion(doc, sampleAt, sampleCode(id, plan), changes, true)
}
