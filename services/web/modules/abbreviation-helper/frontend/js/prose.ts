// The sentences of the document and its formulas, apart from each other. Every
// letter keeps its position, so that it leads back to its file and line.
import { groupEnd } from '../../../submit-check/frontend/js/document-text'

export type Formula = { tex: string; pos: number; isDisplayed: boolean }

const MATH =
  'equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|dmath|dgroup|darray|IEEEeqnarray|subequations|numcases|subnumcases|empheq'
const NO_PROSE =
  'thebibliography|tikzpicture|circuitikz|tikzcd|pgfpicture|axis|forest|ganttchart|algorithmic|algorithm2e|prooftree|filecontents'
const PART = new RegExp(
  String.raw`\\begin\s*\{((?:${MATH}|${NO_PROSE})\*?)\}|\\\[|\\\(|\$\$?|\\[^a-zA-Z]`,
  'g'
)
const IS_MATH = new RegExp(`^(?:${MATH})\\*?$`)

const blank = (text: string) => text.replace(/[^\n]/g, ' ')

// Commands whose arguments are not read as words
const NO_WORDS =
  /\\(?:begin|end|label|[a-zA-Z]*(?:ref|cite|Cite)[a-zA-Z]*|cites|citep|citet|includegraphics|includesvg|includepdf|graphicspath|input|include|bibliography|bibliographystyle|addbibresource|printbibliography|usepackage|RequirePackage|[a-z]?vspace|hspace|setlength|addtolength|setcounter|addtocounter|url|path|nolinkurl|pagestyle|thispagestyle|pagenumbering|ce|cf|schemestart|SI|si|qty|unit|num|ang|SIrange|qtyrange|numrange|index|color|pagecolor|definecolor|colorlet|hypersetup|geometry|todo|missingfigure|hyphenation|selectlanguage|foreignlanguage|fontsize|fontfamily|tikzset|pgfplotsset|newacronym|newglossaryentry|loadglsentries|[gG]ls[a-zA-Z]*|GLS[a-zA-Z]*|[aA]cr(?:short|long|full)[a-zA-Z]*|[aA]c[slfSLF]?[pP]?|[iI]ac|cellcolor|rowcolors?|columncolor|arrayrulecolor|usetikzlibrary|usepgfplotslibrary|pgfplotstable[a-z]+|lstinputlisting|inputminted|subfile|lstinline|mintinline|acrodef|DeclareAcronym|rule|hyperlink|hypertarget|lstset|setmainfont|newfontfamily|addcontentsline|markboth|markright|email|orcid)\*?(?![a-zA-Z@])/g
const FIRST_ONLY =
  /^\\(?:href|textcolor|colorbox|hyperlink|foreignlanguage|cellcolor)/

/** The document's words: no formulas, no commands and no keys */
export function readProse(plain: string, bodyStart: number) {
  const formulas: Formula[] = []
  const pieces = [blank(plain.slice(0, bodyStart))]
  let done = bodyStart
  const hide = (from: number, to: number) => {
    pieces.push(plain.slice(done, from), blank(plain.slice(from, to)))
    done = to
  }
  const part = new RegExp(PART)
  part.lastIndex = bodyStart
  for (let match; (match = part.exec(plain)); ) {
    const from = match.index
    const start = part.lastIndex
    const [found, env] = match
    let close: string
    if (env) close = `\\end{${env}}`
    else if (found === '\\[') close = '\\]'
    else if (found === '\\(') close = '\\)'
    else if (found[0] === '$') close = found
    else continue
    let end = plain.indexOf(close, start)
    // "\$" inside a formula does not end it, but "\\$" is a line break before $
    while (found === '$' && end > 0) {
      let backslashes = 0
      while (plain[end - 1 - backslashes] === '\\') backslashes++
      if (backslashes % 2 === 0) break
      end = plain.indexOf(close, end + 1)
    }
    if (end < 0) continue
    const tex = plain.slice(start, end)
    // A lone $ must not swallow the rest: no formula goes past a blank line
    if (!env && /\n[ \t]*\n/.test(tex)) continue
    if (!env || IS_MATH.test(env)) {
      formulas.push({
        tex,
        pos: start,
        isDisplayed: found !== '$' && found !== '\\(' && env !== 'math',
      })
    }
    hide(from, end + close.length)
    part.lastIndex = done
  }
  pieces.push(plain.slice(done))
  return { prose: withoutCommands(pieces.join('')), formulas }
}

/** Blanks out commands, and the arguments that are keys, names or sizes */
function withoutCommands(text: string) {
  const pieces: string[] = []
  let done = 0
  const command = new RegExp(NO_WORDS)
  const firstOnly = /\\(?:href|textcolor|colorbox)(?![a-zA-Z@])/g
  const starts = [
    ...Array.from(text.matchAll(command)),
    ...Array.from(text.matchAll(firstOnly)),
  ].sort((a, b) => a.index - b.index)
  for (const match of starts) {
    if (match.index < done) continue
    let at = match.index + match[0].length
    for (let groups = 0; groups < 6; ) {
      const next = /^[ \t]*(?:\n[ \t]*)?/.exec(text.slice(at, at + 40))![0]
      const open = text[at + next.length]
      if (open !== '[' && open !== '{') break
      const end =
        open === '{'
          ? groupEnd(text, at + next.length)
          : groupEnd(text, at + next.length, '[', ']')
      if (end < 0) break
      at = end
      groups++
      if (open === '{' && FIRST_ONLY.test(match[0])) break
      // \begin{figure}[t] has one name, and then text may begin
      if (open === '{' && /^\\(?:begin|end)/.test(match[0])) {
        const options = /^\s*\[[^\]\n]*\]/.exec(text.slice(at, at + 200))
        if (options) at += options[0].length
        if (
          /\{(?:tabular|longtable|minipage|tabularx|tblr)/.test(
            text.slice(match.index, at)
          )
        ) {
          for (let more = 0; more < 2 && text[at] === '{'; more++) {
            const end = groupEnd(text, at)
            if (end < 0) break
            at = end
          }
        }
        break
      }
    }
    pieces.push(
      text.slice(done, match.index),
      blank(text.slice(match.index, at))
    )
    done = at
  }
  pieces.push(text.slice(done))
  return pieces.join('').replace(/\\(?:[a-zA-Z@]+|[^&a-zA-Z])|[{}~]/g, blank)
}
