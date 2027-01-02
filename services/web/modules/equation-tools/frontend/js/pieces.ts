import {
  CONNECTS,
  isBinaryAt,
  isTrivia,
  Placed,
  relationAt,
  trimTokens,
} from './math-tokens'

export type Piece = {
  tokens: Placed[]
  /** What the piece starts with */
  starts: 'start' | 'relation' | 'connection' | 'sign' | 'item'
  /** Whether it is a step of a calculation, such as the third part of a = b = c */
  step: boolean
  /** How bad a new line is before it */
  cost: number
}

// Words between two statements, not the name of a quantity
const CONDITION =
  /^\\(?:text|textrm|mbox)\s*\{(?:\s|(?:if|for|and|or|where|when|with|so|since|as|but|then|otherwise)\b)/

/** The LaTeX of a piece by itself, for measuring it */
export function pieceLatex({ tokens, starts }: Piece) {
  const text = tokens
    .filter(
      ({ type, name }) =>
        type !== 'comment' &&
        !(type === 'atom' && /^(?:label|tag|intertext|footnote)$/.test(name))
    )
    .map(({ text }) => text)
    .join('')
    .trim()
  return starts === 'start' || starts === 'item' ? text : `{}${text}`
}

/** Cuts one row at every place where a new line could start */
export function cutPieces(row: Placed[]): Piece[] {
  const tokens = trimTokens(row)
  const pieces: Piece[] = []
  let current: Piece = { tokens: [], starts: 'start', step: false, cost: 0 }
  // a comma, a wide space or a word since the last relation
  let apart = false
  let seen = false
  let bars = 0
  const start = (piece: Omit<Piece, 'tokens'>) => {
    // what comes before the first sign may be nothing but a comment
    if (current.tokens.every(isTrivia)) {
      current = { ...current, ...piece, cost: 0, step: false }
      return
    }
    pieces.push(current)
    current = { tokens: [], ...piece }
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.depth === 0 && !isTrivia(token)) {
      const inside = token.brackets * 50 + (bars % 2) * 60
      const relation = relationAt(tokens, i)
      if (relation) {
        const connection = CONNECTS.test(token.name) && inside === 0
        start({
          starts: connection ? 'connection' : 'relation',
          step: inside === 0 && relation.step && seen && !apart && !connection,
          cost: inside + (apart ? 20 : relation.step || connection ? 0 : 15),
        })
        if (inside === 0) {
          seen = !connection
          apart = false
        }
        current.tokens.push(...tokens.slice(i, relation.to))
        i = relation.to - 1
        continue
      }
      // a line must not start with a star, which belongs to the \\ before it
      if (token.text !== '*' && isBinaryAt(tokens, i)) {
        // a product is broken only when nothing else is left
        const product = !/^(?:[+-]|\\[mp][pm])$/.test(token.text)
        start({
          starts: 'sign',
          step: false,
          cost: inside + (product ? 45 : 10),
        })
      } else if (token.brackets === 0) {
        const last = [...current.tokens].reverse().find(t => !isTrivia(t))
        if (
          last?.depth === 0 &&
          last.brackets === 0 &&
          (/^[,;]$/.test(last.text) || /^q?quad$/.test(last.name)) &&
          // 1,000 is one number
          !(/^\d$/.test(token.text) && tokens[i - 1] === last) &&
          !/^(?:q?quad|[,;:! ])$/.test(token.name)
        ) {
          start({ starts: 'item', step: false, cost: 25 })
        }
      }
      if (
        token.brackets === 0 &&
        (/^[,;]$/.test(token.text) ||
          /^q?quad$/.test(token.name) ||
          (token.type === 'atom' && CONDITION.test(token.text)))
      ) {
        apart = true
      }
      if (token.text === '|') bars++
    }
    current.tokens.push(token)
  }
  pieces.push(current)
  return pieces
}

export type Row = { pieces: Piece[]; width: number }

/**
 * Puts pieces on lines so that each fits, with as few lines as possible and
 * the best places to break. `room` is how wide a line may be that starts with
 * a piece. Returns where the lines start, and whether all of them fit.
 */
export function breakLines(
  pieces: Piece[],
  widths: number[],
  room: (piece: Piece, line: number) => number,
  least = 1
): { starts: number[]; fits: boolean } {
  const count = pieces.length
  const sums = [0]
  for (const width of widths) sums.push(sums[sums.length - 1] + width)
  type Way = { cost: number; starts: number[]; fits: boolean }
  // the best way to set the pieces before `end` on `lines` lines
  let ways: (Way | null)[] = Array.from({ length: count + 1 }, () => null)
  ways[0] = { cost: 0, starts: [], fits: true }
  let best: Way | null = null
  for (let line = 0; line < Math.min(count, 40); line++) {
    const next: (Way | null)[] = Array.from({ length: count + 1 }, () => null)
    for (let from = 0; from < count; from++) {
      const way = ways[from]
      if (!way) continue
      for (let to = from + 1; to <= count; to++) {
        const width = sums[to] - sums[from]
        const space = room(pieces[from], line)
        const over = width > space + 0.5
        if (over && to > from + 1) break
        // a last line with nearly nothing on it does not look good either
        const slack = ((space - width) / space) ** 2 * (to === count ? 0.7 : 1)
        const cost =
          way.cost +
          (from === 0 ? 0 : pieces[from].cost) +
          slack * 20 +
          (over ? 1000 + (width - space) * 10 : 0)
        const old = next[to]
        if (!old || cost < old.cost) {
          next[to] = {
            cost,
            starts: [...way.starts, from],
            fits: way.fits && !over,
          }
        }
      }
    }
    ways = next
    const end = ways[count]
    // one line more has to make it clearly better
    if (end && line + 1 >= least && (!best || end.cost < best.cost - 60)) {
      best = end
    }
  }
  return best ?? { starts: [0], fits: false }
}
