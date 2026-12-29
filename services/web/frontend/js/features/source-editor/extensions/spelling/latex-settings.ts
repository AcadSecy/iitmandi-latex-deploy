import { EditorState } from '@codemirror/state'
import { SyntaxNode, SyntaxNodeRef } from '@lezer/common'

/*
 * Parts of LaTeX source that are read by a package or by TeX itself, not by a
 * person: colour names, keys, options, counters and lengths. They look like
 * text to the parser, so without this they are sent to the dictionary.
 */

const ALL = Infinity

// How many of the mandatory arguments, from the first, are settings. The
// optional arguments of these commands are settings too.
const COMMANDS = new Map<string, number>()
const ENVIRONMENTS = new Map<string, number>()

const add = (target: Map<string, number>, count: number, names: string) => {
  for (const name of names.trim().split(/\s+/)) {
    target.set(name, count)
  }
}

// colours
add(
  COMMANDS,
  1,
  'color pagecolor rowcolor columncolor cellcolor arrayrulecolor sethlcolor textcolor colorbox'
)
add(COMMANDS, 2, 'colorlet fcolorbox')
add(COMMANDS, 3, 'definecolor rowcolors')

// package set-up
add(
  COMMANDS,
  ALL,
  `hypersetup geometry newgeometry captionsetup setlist newlist sisetup
   lstset lstdefinestyle lstdefinelanguage lstinputlisting setminted
   usemintedstyle inputminted tikzset tikzstyle usetikzlibrary pgfplotsset
   usepgfplotslibrary tcbset tcbuselibrary newtcolorbox mdfsetup
   mdfdefinestyle setcitestyle citestyle ExecuteBibliographyOptions
   RequirePackage PassOptionsToPackage PassOptionsToClass floatstyle
   restylefloat newfloat newcolumntype hyphenation includeonly graphicspath
   DeclareGraphicsExtensions includepdf includesvg includestandalone import
   subimport`
)

// beamer
add(
  COMMANDS,
  ALL,
  `usetheme usecolortheme usefonttheme useinnertheme useoutertheme
   setbeamercolor setbeamerfont setbeamersize setbeamercovered setbeameroption
   usebeamercolor usebeamerfont usebeamertemplate`
)
add(COMMANDS, 1, 'setbeamertemplate addtobeamertemplate')

// fonts and languages
add(
  COMMANDS,
  ALL,
  `setmainfont setsansfont setmonofont setmathfont newfontfamily newfontface
   fontspec fontfamily fontseries fontshape fontsize usefont setCJKmainfont`
)
add(
  COMMANDS,
  1,
  `selectlanguage setdefaultlanguage setmainlanguage setotherlanguage
   setotherlanguages foreignlanguage`
)

// page styles, counters and lengths
add(
  COMMANDS,
  1,
  `pagestyle thispagestyle pagenumbering stepcounter refstepcounter newcounter
   arabic roman Roman alph Alph fnsymbol value newlength vspace hspace vskip
   hskip enlargethispage fancypagestyle settowidth settoheight settodepth`
)
add(
  COMMANDS,
  2,
  `setcounter addtocounter counterwithin counterwithout numberwithin addtolength
   rule`
)
add(COMMANDS, 4, 'titlespacing')
add(COMMANDS, 0, 'fancyhead fancyfoot titleformat')

// definitions
add(
  COMMANDS,
  ALL,
  'theoremstyle DeclareMathOperator DeclarePairedDelimiter newboolean setboolean'
)
add(
  COMMANDS,
  1,
  'newtheorem newtheoremstyle newtcbtheorem DeclareFieldFormat crefname Crefname'
)
add(
  COMMANDS,
  0,
  'newcommand renewcommand providecommand newenvironment renewenvironment'
)

// keys, chemical formulas, numbers and units
add(
  COMMANDS,
  1,
  `gls Gls GLS glspl Glspl GLSpl glsentryshort glsentrylong glsentryname
   glsadd glsunset glsreset acrshort acrlong acrfull ac Ac acs acl acf acp
   acsp aclp acfp acused ce num ang si unit glslink bibitem bibentry
   addbibresource cpageref Cpageref hypertarget hyperlink`
)
add(
  COMMANDS,
  2,
  `newglossaryentry SI qty newacronym acro addcontentsline mintinline
   crefrange Crefrange cpagerefrange Cpagerefrange`
)
add(COMMANDS, 3, 'SIrange qtyrange')
add(COMMANDS, 0, 'hyperref')

// boxes, tables and drawings
add(
  COMMANDS,
  1,
  'scalebox rotatebox raisebox parbox adjustbox foreach pgfmathsetmacro'
)
add(COMMANDS, 2, 'resizebox multicolumn multirow')
add(
  COMMANDS,
  0,
  'makebox framebox todo node draw path fill filldraw coordinate addplot'
)

add(
  ENVIRONMENTS,
  0,
  `table table* sidewaystable sidewaysfigure algorithm algorithm2e algorithmic
   frame columns tikzpicture scope axis semilogxaxis semilogyaxis loglogaxis
   tikzcd forest tcolorbox mdframed`
)
add(
  ENVIRONMENTS,
  1,
  `multicols multicols* adjustbox minipage subfigure subtable column spacing
   otherlanguage otherlanguage* thebibliography tblr longtblr filecontents
   filecontents*`
)
add(ENVIRONMENTS, 2, 'wrapfigure wraptable adjustwidth')

// commands and environments whose optional argument is prose, not key=value
const PROSE_OPTIONAL_PARENTS = new Set([
  'Caption',
  'SectioningCommand',
  'Title',
  'Author',
  'Item',
  'Cite',
  'Ref',
])
const PROSE_OPTIONAL_ENVIRONMENTS = new Set([
  'theorem',
  'lemma',
  'proposition',
  'corollary',
  'definition',
  'remark',
  'example',
  'proof',
  'claim',
  'conjecture',
  'assumption',
  'axiom',
  'observation',
  'exercise',
  'problem',
  'solution',
  'fact',
])

// `[colback=red, title=Example]`, in the options of any command
const KEY_VALUE_REGEX = /(?:^|,)\s*[A-Za-z][\w ./-]*=/

// options whose value is shown to the reader
const PROSE_KEY = String.raw`(?:pdf)?title|subtitle|caption|description|pdfsubject|[xyz]label`
const PROSE_GROUP_REGEX = new RegExp(
  String.raw`(?:^|[^\w])(?:${PROSE_KEY})\s*=\s*$`
)
const PROSE_UNBRACED_KEY_REGEX = new RegExp(
  String.raw`^\s*(?:${PROSE_KEY})\s*=`
)
const PROSE_VALUE_REGEX = new RegExp(
  String.raw`(?<![^\s,])(?:${PROSE_KEY})\s*=([^,]*)`,
  'g'
)

const LENGTH_UNITS = 'pt|mm|cm|in|ex|em|mu|sp|bp|dd|pc|cc|px|fil{1,3}'
const OTHER_UNITS =
  '[kMGTmµμnp]?(?:Hz|eV|Pa|mol|bps|[gmsVAWJNKLlBbFH])|dB|kWh|min|hr?|deg|rpm|fps|dpi'

// a number written together with its unit, or with a space before a length
const NUMBER_WITH_UNIT_REGEX = new RegExp(
  String.raw`(?<![\w.])(?:\d+(?:\.\d*)?|\.\d+)(?: ?(?:${LENGTH_UNITS})|(?:${OTHER_UNITS}))(?![\w])`,
  'g'
)

// the trimming of a rule in a table: `\cmidrule(lr){2-3}`
const RULE_TRIM_REGEX = /\\cmidrule(?:\[[^\]]*\])?\([^)]*\)(?:\{[^}]*\})?/g

// text in braces that isn't the argument of a command
const isGroup = (node: SyntaxNode | SyntaxNodeRef | null) =>
  node?.name === 'Group' || node?.name === 'NonEmptyGroup'

const isMandatoryArgument = (node: SyntaxNode) =>
  node.name.endsWith('Argument') && node.name !== 'OptionalArgument'

const countBefore = (
  node: SyntaxNode,
  matches: (sibling: SyntaxNode) => boolean
) => {
  let count = 0
  for (let prev = node.prevSibling; prev; prev = prev.prevSibling) {
    if (matches(prev)) count++
  }
  return count
}

const textOf = (state: EditorState, node: SyntaxNode) =>
  state.sliceDoc(node.from, node.to)

const commandName = (state: EditorState, node: SyntaxNode | null) => {
  const ctrlSeq = node?.firstChild
  return ctrlSeq?.name.endsWith('CtrlSeq')
    ? textOf(state, ctrlSeq).slice(1)
    : null
}

// `\hspace*{1cm}`: the parser ends the command at the star;
// `\crefrange{a}{b}`: the parser keeps only the first argument inside `Ref`
const isStarredSettingsGroup = (state: EditorState, node: SyntaxNode) => {
  let index = 0
  let prev = node.prevSibling
  while (prev && isGroup(prev)) {
    index++
    prev = prev.prevSibling
  }
  const ref = prev?.name === 'Command' ? prev.firstChild?.firstChild : null
  if (ref?.name === 'Ref') {
    const name = commandName(state, ref)
    return name !== null && index + 1 < (COMMANDS.get(name) ?? 0)
  }
  if (prev?.name !== 'Normal' || textOf(state, prev) !== '*') return false
  const command = prev.prevSibling
  if (command?.name !== 'Command' || command.to !== prev.from) return false
  const name = commandName(state, command.firstChild)
  return name !== null && index < (COMMANDS.get(name) ?? 0)
}

export const isSettingsArgument = (
  state: EditorState,
  nodeRef: SyntaxNodeRef
): boolean => {
  const optional = nodeRef.name === 'OptionalArgument'
  if (
    !optional &&
    nodeRef.name !== 'TextArgument' &&
    nodeRef.name !== 'ShortTextArgument' &&
    nodeRef.name !== 'SpanArgument' &&
    nodeRef.name !== 'ColumnArgument'
  ) {
    return isGroup(nodeRef) && isStarredSettingsGroup(state, nodeRef.node)
  }

  const node = nodeRef.node
  const parent = node.parent
  if (!parent) return false

  let count: number | undefined
  let envName: string | null = null
  let cmdName: string | null = null
  if (parent.name === 'BeginEnv') {
    const envNameNode = parent.getChild('EnvNameGroup')
    if (!envNameNode) return false
    // without the braces (a closing brace may be missing while typing)
    envName = state
      .sliceDoc(envNameNode.from + 1, envNameNode.to)
      .replace(/\}$/, '')
      .trim()
    count = ENVIRONMENTS.get(envName)
  } else {
    cmdName = commandName(state, parent)
    count = cmdName === null ? undefined : COMMANDS.get(cmdName)
  }

  if (optional) {
    if (count !== undefined) return true
    if (
      PROSE_OPTIONAL_PARENTS.has(parent.name) ||
      (envName !== null &&
        PROSE_OPTIONAL_ENVIRONMENTS.has(envName.replace(/\*$/, '')))
    ) {
      return false
    }
    return KEY_VALUE_REGEX.test(
      state.sliceDoc(node.from + 1, Math.min(node.to, node.from + 200))
    )
  }

  // \newtcbtheorem[init]{name}{display name}{options}{prefix}
  if (cmdName === 'newtcbtheorem') {
    return countBefore(node, isMandatoryArgument) !== 1
  }

  return count !== undefined && countBefore(node, isMandatoryArgument) < count
}

const isInUnbracedProseValue = (
  state: EditorState,
  topChild: SyntaxNode
): boolean => {
  let steps = 0
  for (
    let prev = topChild.prevSibling;
    prev && steps < 64;
    prev = prev.prevSibling
  ) {
    steps++
    if (prev.name !== 'Normal') continue
    const prevText = state.sliceDoc(prev.from, prev.to)
    const commaIdx = prevText.lastIndexOf(',')
    const tail = commaIdx === -1 ? prevText : prevText.slice(commaIdx + 1)
    if (tail.includes('=')) return PROSE_UNBRACED_KEY_REGEX.test(tail)
    if (commaIdx !== -1) return false
  }
  return false
}

const matchProseValues = (
  text: string,
  offset: number
): { from: number; to: number }[] =>
  Array.from(text.matchAll(PROSE_VALUE_REGEX), match => {
    const to = offset + match.index + match[0].length
    return { from: to - match[1].length, to }
  })

/**
 * The parts of a piece of text inside a settings argument that are shown to
 * the reader, like the value of `title`.
 */
export const findProseInSettings = (
  state: EditorState,
  nodeRef: SyntaxNodeRef
): { from: number; to: number }[] => {
  // the value is in braces: look at the key before the outermost ones;
  // also track the direct child of the settings argument for unbraced values
  let grandChild: SyntaxNode = nodeRef.node
  let child: SyntaxNode = nodeRef.node
  let foundSettings = false
  for (let node = nodeRef.node.parent; node; node = node.parent) {
    if (isGroup(node)) {
      const before = state.sliceDoc(Math.max(0, node.from - 40), node.from)
      if (PROSE_GROUP_REGEX.test(before)) {
        return [{ from: nodeRef.from, to: nodeRef.to }]
      }
    } else if (isSettingsArgument(state, node)) {
      foundSettings = true
      break
    }
    grandChild = child
    child = node
  }

  const text = state.sliceDoc(nodeRef.from, nodeRef.to)
  if (foundSettings && isInUnbracedProseValue(state, grandChild)) {
    if (grandChild === nodeRef.node) {
      const comma = text.indexOf(',')
      if (comma === -1) return [{ from: nodeRef.from, to: nodeRef.to }]
      const ranges =
        comma > 0 ? [{ from: nodeRef.from, to: nodeRef.from + comma }] : []
      return ranges.concat(
        matchProseValues(text.slice(comma), nodeRef.from + comma)
      )
    }
    return [{ from: nodeRef.from, to: nodeRef.to }]
  }

  return matchProseValues(text, nodeRef.from)
}

/** Lengths and other numbers with a unit in a line, as offsets into it. */
export const findLengths = (text: string): { from: number; to: number }[] => {
  const ranges = []
  for (const regex of [NUMBER_WITH_UNIT_REGEX, RULE_TRIM_REGEX]) {
    for (const match of text.matchAll(regex)) {
      ranges.push({ from: match.index, to: match.index + match[0].length })
    }
  }
  return ranges
}
