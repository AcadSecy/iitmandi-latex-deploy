export type Piece = { text: string; kind: 'word' | 'string' | 'comment' | null }

const PARTS =
  /(#.*)|("""[^]*?(?:"""|$)|'''[^]*?(?:'''|$)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|\b(False|None|True|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|function|global|if|import|in|is|lambda|library|nonlocal|not|or|pass|raise|return|try|while|with|yield)\b/g

/** Colours for the preview of some code in Python or a language like it */
export function colours(code: string): Piece[] {
  const pieces: Piece[] = []
  let from = 0
  for (const match of code.matchAll(PARTS)) {
    if (match.index > from) {
      pieces.push({ text: code.slice(from, match.index), kind: null })
    }
    pieces.push({
      text: match[0],
      kind: match[1] ? 'comment' : match[2] ? 'string' : 'word',
    })
    from = match.index + match[0].length
  }
  if (from < code.length) pieces.push({ text: code.slice(from), kind: null })
  return pieces
}
