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
  ALL,
  'color definecolor colorlet pagecolor rowcolor rowcolors columncolor cellcolor arrayrulecolor sethlcolor'
)
add(COMMANDS, 1, 'textcolor colorbox')
add(COMMANDS, 2, 'fcolorbox')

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
   fontspec fontfamily fontseries fontshape fontsize usefont setCJKmainfont
   selectlanguage setdefaultlanguage setmainlanguage setotherlanguage
   setotherlanguages`
)
add(COMMANDS, 1, 'foreignlanguage')

// page styles, counters and lengths
add(
  COMMANDS,
  ALL,
  `pagestyle thispagestyle pagenumbering setcounter addtocounter stepcounter
   refstepcounter newcounter counterwithin counterwithout numberwithin arabic
   roman Roman alph Alph fnsymbol value newlength addtolength vspace hspace
   vskip hskip rule enlargethispage titlespacing`
)
add(COMMANDS, 0, 'fancyhead fancyfoot titleformat')
add(COMMANDS, 1, 'fancypagestyle settowidth settoheight settodepth')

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
  ALL,
  `gls Gls GLS glspl Glspl GLSpl glsentryshort glsentrylong glsentryname
   glsadd acrshort acrlong acrfull ac Ac acs acl acf acp acsp aclp acfp
   newglossaryentry ce num ang si unit SI qty SIrange qtyrange`
)
add(COMMANDS, 2, 'newacronym acro addcontentsline')
add(COMMANDS, 1, 'glslink bibitem hypertarget hyperlink')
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
add(ENVIRONMENTS, 1, 'multicols multicols* adjustbox')
add(
  ENVIRONMENTS,
  ALL,
  `minipage wrapfigure wraptable subfigure subtable column spacing
   otherlanguage otherlanguage* adjustwidth thebibliography tblr longtblr
   filecontents filecontents*`
)

// `[colback=red, title=Example]`, in the options of any command
const KEY_VALUE_REGEX = /(?:^|,)\s*[A-Za-z][\w ./-]*=/

// options whose value is shown to the reader
const PROSE_KEY = String.raw`(?:pdf)?title|subtitle|caption|description|pdfsubject|[xyz]label`
const PROSE_GROUP_REGEX = new RegExp(
  String.raw`(?:^|[^\w])(?:${PROSE_KEY})\s*=\s*$`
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

// `\hspace*{1cm}`: the parser ends the command at the star
const isStarredSettingsGroup = (state: EditorState, node: SyntaxNode) => {
  let index = 0
  let prev = node.prevSibling
  while (prev && isGroup(prev)) {
    index++
    prev = prev.prevSibling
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
    nodeRef.name !== 'ShortTextArgument'
  ) {
    return isGroup(nodeRef) && isStarredSettingsGroup(state, nodeRef.node)
  }

  const node = nodeRef.node
  const parent = node.parent
  if (!parent) return false

  let count: number | undefined
  if (parent.name === 'BeginEnv') {
    const envName = parent.getChild('EnvNameGroup')
    if (!envName) return false
    // without the braces
    count = ENVIRONMENTS.get(
      state.sliceDoc(envName.from + 1, envName.to - 1).trim()
    )
  } else {
    const name = commandName(state, parent)
    count = name === null ? undefined : COMMANDS.get(name)
  }

  if (optional) {
    return (
      count !== undefined ||
      KEY_VALUE_REGEX.test(
        state.sliceDoc(node.from + 1, Math.min(node.to, node.from + 200))
      )
    )
  }

  return count !== undefined && countBefore(node, isMandatoryArgument) < count
}

/**
 * The parts of a piece of text inside a settings argument that are shown to
 * the reader, like the value of `title`.
 */
export const findProseInSettings = (
  state: EditorState,
  nodeRef: SyntaxNodeRef
): { from: number; to: number }[] => {
  // the value is in braces: look at the key before the outermost ones
  for (let node = nodeRef.node.parent; node; node = node.parent) {
    if (isGroup(node)) {
      const before = state.sliceDoc(Math.max(0, node.from - 40), node.from)
      if (PROSE_GROUP_REGEX.test(before)) {
        return [{ from: nodeRef.from, to: nodeRef.to }]
      }
    } else if (isSettingsArgument(state, node)) {
      break
    }
  }

  const text = state.sliceDoc(nodeRef.from, nodeRef.to)
  return Array.from(text.matchAll(PROSE_VALUE_REGEX), match => {
    const to = nodeRef.from + match.index + match[0].length
    return { from: to - match[1].length, to }
  })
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
