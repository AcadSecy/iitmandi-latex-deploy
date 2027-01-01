const ONE = /^\\begin\s*\{((?:equation|displaymath)\*?)\}([^]*)\\end\s*\{\1\}$/
const ROWS =
  /^\\begin\s*\{((?:align|flalign|eqnarray|gather|multline)\*?)\}([^]*)\\end\s*\{\1\}$/
const INNERMOST =
  /\\begin\s*\{([^{}]*)\}(?:(?!\\begin\s*\{)[^])*?\\end\s*\{\1\}/g
const COLUMN = /(?:^|[^\\])&/

const rowsIn = (name: string, rows: string) =>
  `\\begin{${name}}\n${rows.trim()}\n\\end{${name}}`

/** An equation as it goes between \[ and \], whatever stood around it */
export function equationTex(typed: string) {
  let tex = typed
    .trim()
    .replace(/^(?:\$\$?|\\\[)|(?:\$\$?|\\\])$/g, '')
    .replace(/\\label\s*\{[^{}]*\}|\\(?:nonumber|notag)(?![a-zA-Z])/g, '')
    .trim()
  tex = ONE.exec(tex)?.[2].trim() ?? tex
  const rows = ROWS.exec(tex)
  if (rows) {
    return rowsIn(/^[gm]/.test(rows[1]) ? 'gathered' : 'aligned', rows[2])
  }
  // rows that stand in no environment need one
  let outside = tex
  for (let before = ''; before !== outside; ) {
    before = outside
    outside = outside.replace(INNERMOST, '')
  }
  if (outside.includes('\\begin')) return tex
  if (COLUMN.test(outside)) return rowsIn('aligned', tex)
  return outside.includes('\\\\') ? rowsIn('gathered', tex) : tex
}
