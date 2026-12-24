// MathLive reads and writes LaTeX with commands of its own, and writes some
// commands in a form that LaTeX does not accept. The functions here stand
// between it and the document.

/**
 * What MathLive writes that needs a package or does not exist in LaTeX, as
 * typed with its shortcuts ('' deg := :: ?=) and its keyboard, and what
 * stands for it with amsmath alone
 */
const REPLACEMENTS: Record<string, string> = {
  '\\doubleprime': '\\prime\\prime',
  '\\coloneq': '\\mathrel{:=}',
  '\\coloneqq': '\\mathrel{:=}',
  '\\Colon': '\\mathrel{::}',
  '\\questeq': '\\overset{?}{=}',
  '\\nsubset': '\\not\\subset',
  '\\nsupset': '\\not\\supset',
  '\\biconditional': '\\leftrightarrow',
  '\\roundimplies': '\\Rightarrow',
  '\\omicron': 'o',
  '\\euro': '\\text{\\texteuro}',
  '\\bm': '\\boldsymbol',
}

const LENGTH =
  /(-?(?:\d+\.?\d*|\.\d+)\s*(?:pt|pc|in|bp|cm|mm|dd|cc|sp|ex|em|mu))/
const SPACE = new RegExp(`(\\\\hspace\\*?|\\\\mspace)\\s*${LENGTH.source}`, 'g')

// MathLive has no slash as a delimiter and drops it, in \left/ and \big/. This
// delimiter, which documents do not use, keeps its place.
const SLASH = '\\mvert '
const SLASH_DELIMITER = /(\\(?:left|middle|right|[bB]igg?[lrm]?))\s*\//g

/** The LaTeX of the document, for MathLive to load */
export const toMathLive = (latex: string) =>
  latex.replace(SLASH_DELIMITER, (_, command: string) => command + SLASH)

/**
 * MathLive's LaTeX, for the document. A command that the document had before
 * (`original`) stays, as the packages for it are there.
 */
export function fromMathLive(latex: string, original = '') {
  const commands = new Set(original.match(/\\[a-zA-Z]+/g))
  return (
    latex
      .replace(/\\mvert(?![a-zA-Z]) ?/g, '/')
      .replace(SPACE, '$1{$2}')
      .replace(/\\middle\{([^{}]*)\}/g, (_, delimiter: string) =>
        /[a-zA-Z]$/.test(delimiter)
          ? `\\middle${delimiter} `
          : `\\middle${delimiter}`
      )
      // a degree sign is raised by itself, also after another exponent
      .replace(/\^(?:\\degree(?![a-zA-Z])|\{\\degree\})/g, '^{\\circ}')
      .replace(/\\degree(?![a-zA-Z])/g, '{}^{\\circ}')
      // the empty slots of a fraction, root, etc. are \placeholder{}: drop
      // them; after ^ or _ an empty group keeps the LaTeX valid
      .replace(
        /\\\\|([\^_]?)\\placeholder\{\}/g,
        (match, script: string | undefined) =>
          match === '\\\\' ? match : script ? `${script}{}` : ''
      )
      // pairs of backslashes (line breaks) are matched to skip them
      .replace(/\\\\|\\[a-zA-Z]+/g, command =>
        commands.has(command) ? command : (REPLACEMENTS[command] ?? command)
      )
  )
}

/**
 * Keep \bm and \boldsymbol as they are: MathLive would write \mathbf for
 * letters, which makes them upright.
 */
export const DOCUMENT_MACROS = Object.fromEntries(
  ['bm', 'boldsymbol'].map(name => [
    name,
    { def: '\\bold{#1}', args: 1, expand: false },
  ])
)
