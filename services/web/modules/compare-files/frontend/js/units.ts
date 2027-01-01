import { splitSentences } from '../../../slides-maker/frontend/js/sentences'

/** A line, or a sentence that may go over several lines */
export type Unit = {
  /** As it is shown */
  text: string
  /** What is compared */
  key: string
  /** Where it starts, from 1 */
  line: number
}

export type Mode = 'lines' | 'sentences'

/** Longer texts are data, and nobody reads them side by side */
export const MAX_LENGTH = 6_000_000

const clean = (text: string) =>
  text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
const withoutSpaces = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Every line, and whether spaces at its ends and inside of it count */
export function lineUnits(text: string, ignoreSpaces: boolean): Unit[] {
  const lines = clean(text).split('\n')
  // the end of the last line is not a line
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  return lines.map((text, i) => ({
    text,
    key: ignoreSpaces ? withoutSpaces(text) : text,
    line: i + 1,
  }))
}

const LITERAL =
  /\\begin\s*\{((?:verbatim|lstlisting|minted|Verbatim|comment|tabular|tabularx|tabulary|longtable|array|align|alignat|gather|equation|multline|tikzpicture|axis|matrix|pmatrix|bmatrix|cases|algorithmic|filecontents)\*?)\}/
/** A line that stands by itself, and is not part of a paragraph */
const ALONE =
  /^\s*(?:%|\\(?:begin|end|part|chapter|section|subsection|subsubsection|paragraph|documentclass|usepackage|input|include|includegraphics|label|caption|title|author|date|maketitle|newcommand|renewcommand|providecommand|def|let|bibliography|printbibliography|centering|toprule|midrule|bottomrule|hline|newpage|clearpage|tableofcontents|\[|\])(?![a-zA-Z])|@\w+\s*\{|\$\$)/

/**
 * The sentences of every paragraph, each in one line, so that it does not
 * matter where the lines of the file end. Commands on lines of their own,
 * tables, formulas and code stay line by line.
 */
export function sentenceUnits(text: string): Unit[] {
  const units: Unit[] = []
  const lines = clean(text).split('\n')
  let paragraph: { text: string; line: number }[] = []
  let literal: string | null = null
  const add = (text: string, line: number) =>
    units.push({ text, key: withoutSpaces(text), line })
  const flush = () => {
    if (paragraph.length === 0) return
    const starts: { at: number; line: number }[] = []
    let joined = ''
    for (const { text, line } of paragraph) {
      if (joined) joined += ' '
      starts.push({ at: joined.length, line })
      joined += withoutSpaces(text)
    }
    let at = 0
    let next = 0
    for (const sentence of splitSentences(joined)) {
      at = Math.max(at, joined.indexOf(sentence, at))
      while (next + 1 < starts.length && starts[next + 1].at <= at) next++
      add(sentence, starts[next].line)
      at += sentence.length
    }
    paragraph = []
  }
  lines.forEach((text, i) => {
    const line = i + 1
    if (literal !== null) {
      add(text, line)
      if (text.includes(`\\end{${literal}}`)) literal = null
      return
    }
    if (!text.trim()) {
      flush()
      // one empty line says as much as three
      if (units.length > 0 && units.at(-1)!.key !== '') add('', line)
      return
    }
    const opens = LITERAL.exec(text)
    if (opens || ALONE.test(text)) {
      flush()
      add(text, line)
      if (opens && !text.includes(`\\end{${opens[1]}}`)) literal = opens[1]
      return
    }
    if (/^\s*\\(?:item|bibitem)(?![a-zA-Z])/.test(text)) flush()
    paragraph.push({ text, line })
    // what follows a comment begins on a line of its own
    if (/(?:^|[^\\])(?:\\\\)*%/.test(text)) flush()
  })
  flush()
  while (units.length > 1 && units.at(-1)!.key === '') units.pop()
  return units
}

export const unitsOf = (text: string, mode: Mode, ignoreSpaces: boolean) =>
  mode === 'sentences' ? sentenceUnits(text) : lineUnits(text, ignoreSpaces)
