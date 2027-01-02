import {
  groupAt,
  optionAt,
  tokens,
} from '../../../table-fit/frontend/js/latex-tokens'

const RULES: Record<string, number> = {
  hline: 0,
  toprule: 0,
  midrule: 0,
  bottomrule: 0,
  addlinespace: 0,
  hdashline: 0,
  firsthline: 0,
  lasthline: 0,
  cline: 1,
  cmidrule: 1,
  cdashline: 1,
  hhline: 1,
  Xhline: 1,
  specialrule: 3,
  arrayrulecolor: 1,
  rowcolor: 1,
  rowcolors: 3,
  columncolor: 1,
}

/**
 * Everything in a table that is not its look: the texts of the cells and the
 * caption, the comments, and where each cell starts. The same before and after
 * a change of the look.
 */
export function contentsOf(text: string) {
  const parts: string[] = []
  const moved: string[] = []
  let skipTo = 0
  for (const token of tokens(text)) {
    if (token.from < skipTo) continue
    const { type, name, from, to } = token
    const code = text.slice(from, to)
    if (type === 'space' || type === 'open' || type === 'close') continue
    if (type === 'comment') {
      if (code.trim() !== '%') moved.push(code.trim())
      continue
    }
    if (type === 'command') {
      let at = to
      const group = () => {
        at = groupAt(text, at)?.end ?? at
      }
      const option = () => {
        at = optionAt(text, at)?.end ?? at
      }
      if (name in RULES) {
        if (!/^(?:hline|cline|firsthline|lasthline)$/.test(name)) option()
        const trim = /^\s*\([^()]*\)/.exec(text.slice(at, at + 60))
        if (name === 'cmidrule' && trim) at += trim[0].length
        for (let i = 0; i < RULES[name]; i++) group()
        if (/color$/.test(name)) {
          option()
          option()
        }
        skipTo = at
        continue
      }
      if (name === 'renewcommand') {
        const code = /^\s*\{?\\arraystretch\}?\s*\{[^{}]*\}/.exec(
          text.slice(at)
        )
        if (code) {
          skipTo = at + code[0].length
          continue
        }
      }
      if (name === 'textcolor') {
        const white = /^\s*\{white\}/.exec(text.slice(at))
        if (white) {
          skipTo = at + white[0].length
          continue
        }
      }
      if (name === 'caption' || name === 'label') {
        if (text[at] === '*') at++
        option()
        group()
        moved.push(text.slice(from, at))
        skipTo = at
        continue
      }
      if (name === 'multicolumn') {
        const many = groupAt(text, at)
        const columns = many && groupAt(text, many.end)
        if (many && columns) {
          parts.push(
            `${name}${text.slice(many.start, many.end)}${text
              .slice(columns.start, columns.end)
              .replace(/[|:\s]/g, '')}`
          )
          skipTo = columns.end
          continue
        }
      }
      if (name === 'begin') {
        const tabular =
          /^\s*\{(?:tabular[xy]?\*?)\}(?:\s*\[[^\]]*\])?(?:\s*\{\\[a-z]+\})?/.exec(
            text.slice(at)
          )
        if (tabular) {
          at += tabular[0].length
          // the columns, with what stands between them
          const columns = groupAt(text, at)
          if (columns) {
            const code = text.slice(columns.inside.from, columns.inside.to)
            const comments = code.match(/(?<!\\)%[^\n]*/g) ?? []
            moved.push(...comments.map(comment => comment.trim()))
            skipTo = columns.end
          }
          parts.push('tabular')
          continue
        }
      }
    }
    parts.push(type === 'row' ? code.replace(/\s/g, '') : code)
  }
  // the last row does not need its \\
  const joined = parts.join(' ').replace(/ ?\\\\(?= \\end )/g, '')
  return `${joined}\n${moved.sort().join('\n')}`
}
