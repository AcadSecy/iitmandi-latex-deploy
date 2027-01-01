/** A piece of LaTeX as the preview shows it; only an impression */
export type Piece =
  | { type: 'text'; text: string; look?: 'bold' | 'italic' }
  | { type: 'math'; tex: string; isDisplay: boolean }
  | { type: 'paragraph' }
  | { type: 'item' }

const MATH =
  /\$\$([^$]+)\$\$|\$([^$]+)\$|\\\(([^]*?)\\\)|\\\[([^]*?)\\\]|(\\begin\{((?:equation|align|gather|multline)\*?)\}[^]*?\\end\{\6\})/g

const LONGEST = 4000

const plain = (text: string) =>
  text
    .replace(/\\(?:label|ref|eqref|cite|index|vspace|hspace)\*?\{[^{}]*\}/g, '')
    .replace(/\\(?:begin|end)\{[^{}]*\}(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\(?:includegraphics|rule)(?:\[[^\]]*\])?\{[^{}]*\}/g, ' ')
    .replace(/\\\\(?:\[[^\]]*\])?/g, ' ')
    .replace(/\\(?:ldots|dots)(?:\{\})?/g, '…')
    .replace(/\\([%&$#_{}])/g, '\u0000$1')
    .replace(/\\[a-zA-Z]+\*?(?:\[[^\]]*\])?\s*/g, '')
    .replace(/\\[^]/g, ' ')
    .replace(/(^|[^\u0000])[{}]/g, '$1')
    .replace(/(^|[^\u0000])[{}]/g, '$1')
    .replaceAll('\u0000', '')
    .replaceAll('~', '\u00a0')
    .replaceAll('---', '—')
    .replaceAll('--', '–')
    .replace(/``/g, '“')
    .replace(/''/g, '”')
    .replace(/\s+/g, ' ')

function textPieces(text: string): Piece[] {
  const pieces: Piece[] = []
  for (const [i, paragraph] of text.split(/\n[^\S\n]*\n\s*/).entries()) {
    if (i > 0) pieces.push({ type: 'paragraph' })
    for (const part of paragraph.split(
      /(\\item(?![a-zA-Z])(?:\s*\[[^\]]*\])?|\\(?:textbf|emph|textit)\{[^{}]*\})/
    )) {
      if (part.startsWith('\\item')) {
        pieces.push({ type: 'item' })
        continue
      }
      const styled = /^\\(textbf|emph|textit)\{([^{}]*)\}$/.exec(part)
      const words = plain(styled ? styled[2] : part)
      if (words === '') continue
      pieces.push({
        type: 'text',
        text: words,
        ...(styled && { look: styled[1] === 'textbf' ? 'bold' : 'italic' }),
      })
    }
  }
  return pieces
}

export function previewPieces(latex: string): Piece[] {
  const text = latex
    .slice(0, LONGEST)
    .replace(/(^|[^\\])%[^\n]*(?:\n[^\S\n]*)?/g, '$1')
    .trim()
  const pieces: Piece[] = []
  let at = 0
  for (const match of text.matchAll(MATH)) {
    pieces.push(...textPieces(text.slice(at, match.index)))
    const tex = match.slice(1, 6).find(part => part !== undefined) ?? ''
    pieces.push({
      type: 'math',
      tex: tex.replace(/\\label\s*\{[^{}]*\}/g, '').trim(),
      isDisplay: match[2] === undefined && match[3] === undefined,
    })
    at = match.index! + match[0].length
  }
  return [...pieces, ...textPieces(text.slice(at))]
}
