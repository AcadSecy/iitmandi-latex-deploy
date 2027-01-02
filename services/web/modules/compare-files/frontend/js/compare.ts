import { diffArrays } from 'diff'
import type { Unit } from './units'

/** Two places beside each other; one is null where nothing stands there */
export type Row = { a: number | null; b: number | null }
export type Part = { isSame: boolean; rows: Row[] }
export type Comparison = {
  parts: Part[]
  added: number
  removed: number
  changed: number
}

export type Pause = () => Promise<void>

/** So many steps in one piece of work; more is a text that has little in common */
const MOST_EDITS = 1200
const MOST_PAIRS = 1600

/** Pairs of equal places, in order. Keys are numbers, equal for equal texts. */
async function matches(
  a: Int32Array,
  b: Int32Array,
  pause: Pause
): Promise<[number, number][]> {
  const result: [number, number][] = []
  // pieces that are still to do, the first on top
  const stack = [{ a0: 0, a1: a.length, b0: 0, b1: b.length }]
  while (stack.length > 0) {
    await pause()
    let { a0, a1, b0, b1 } = stack.pop()!
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) result.push([a0++, b0++])
    const end: [number, number][] = []
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) {
      end.push([--a1, --b1])
    }
    end.reverse()
    // the end comes after everything in between
    if (end.length > 0 && a0 < a1 && b0 < b1) {
      stack.push({
        a0: a1,
        a1: a1 + end.length,
        b0: b1,
        b1: b1 + end.length,
      })
    } else {
      for (const pair of end) result.push(pair)
      if (a0 === a1 || b0 === b1) continue
    }
    const anchors = uniqueMatches(a, b, a0, a1, b0, b1)
    if (anchors.length > 0) {
      let nextA = a1
      let nextB = b1
      for (let i = anchors.length - 1; i >= 0; i--) {
        const [x, y] = anchors[i]
        // each piece begins with its anchor
        stack.push({ a0: x, a1: nextA, b0: y, b1: nextB })
        nextA = x
        nextB = y
      }
      if (nextA > a0 && nextB > b0) {
        stack.push({ a0, a1: nextA, b0, b1: nextB })
      }
      continue
    }
    const changes = diffArrays(
      Array.from(a.subarray(a0, a1)),
      Array.from(b.subarray(b0, b1)),
      { maxEditLength: MOST_EDITS } as object
    ) as ReturnType<typeof diffArrays> | undefined
    if (!changes) continue
    let x = a0
    let y = b0
    for (const { added, removed, count = 0 } of changes) {
      if (added) y += count
      else if (removed) x += count
      else for (let i = 0; i < count; i++) result.push([x++, y++])
    }
  }
  return result
}

/** Texts that stand once on each side, as many as keep their order */
function uniqueMatches(
  a: Int32Array,
  b: Int32Array,
  a0: number,
  a1: number,
  b0: number,
  b1: number
): [number, number][] {
  // small pieces get the exact way
  if ((a1 - a0) * (b1 - b0) < 10_000) return []
  const seen = new Map<number, { a: number; b: number; x: number; y: number }>()
  for (let i = a0; i < a1; i++) {
    const entry = seen.get(a[i])
    if (entry) entry.a++
    else seen.set(a[i], { a: 1, b: 0, x: i, y: -1 })
  }
  for (let i = b0; i < b1; i++) {
    const entry = seen.get(b[i])
    if (!entry) continue
    entry.b++
    entry.y = i
  }
  const pairs = [...seen.values()].filter(({ a, b }) => a === 1 && b === 1)
  // the longest run of places that grow on both sides
  const tails: number[] = []
  const before = new Int32Array(pairs.length).fill(-1)
  pairs.forEach(({ y }, i) => {
    let low = 0
    let high = tails.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (pairs[tails[middle]].y < y) low = middle + 1
      else high = middle
    }
    if (low > 0) before[i] = tails[low - 1]
    tails[low] = i
  })
  const chain: [number, number][] = []
  for (let i = tails.at(-1) ?? -1; i !== -1; i = before[i]) {
    chain.push([pairs[i].x, pairs[i].y])
  }
  return chain.reverse()
}

const WORD = /[\p{L}\p{M}\p{N}]+/gu

/** How much two texts have in common, from 0 to 1 */
export function likeness(a: string[], b: string[]) {
  if (a.length === 0 || b.length === 0) return 0
  const count = new Map<string, number>()
  for (const word of a) count.set(word, (count.get(word) ?? 0) + 1)
  let common = 0
  for (const word of b) {
    const left = count.get(word) ?? 0
    if (left > 0) {
      common++
      count.set(word, left - 1)
    }
  }
  return (2 * common) / (a.length + b.length)
}

const wordsOf = (text: string) => text.slice(0, 2000).match(WORD) ?? []

/** Which of the removed and added texts of one place belong together */
function pair(a: Unit[], b: Unit[], rows: Row[]): Row[] {
  const left = rows.flatMap(({ a }) => (a === null ? [] : [a]))
  const right = rows.flatMap(({ b }) => (b === null ? [] : [b]))
  const n = left.length
  const m = right.length
  if (n === 0 || m === 0) return rows
  const result: Row[] = []
  if (n * m > MOST_PAIRS) {
    for (let i = 0; i < Math.max(n, m); i++) {
      result.push({ a: left[i] ?? null, b: right[i] ?? null })
    }
    return result
  }
  const wordsA = left.map(i => wordsOf(a[i].key))
  const wordsB = right.map(i => wordsOf(b[i].key))
  // the best way to go through both, with the sum of the likeness
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  const score = Array.from({ length: n }, () => new Float64Array(m))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const isOnly = n === 1 && m === 1
      const common = likeness(wordsA[i], wordsB[j])
      score[i][j] = common >= (isOnly ? 0.2 : 0.35) ? common : 0
      best[i][j] = Math.max(
        best[i + 1][j],
        best[i][j + 1],
        score[i][j] ? best[i + 1][j + 1] + score[i][j] : 0
      )
    }
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (
      i < n &&
      j < m &&
      score[i][j] &&
      best[i][j] === best[i + 1][j + 1] + score[i][j]
    ) {
      result.push({ a: left[i++], b: right[j++] })
    } else if (i < n && (j === m || best[i][j] === best[i + 1][j])) {
      result.push({ a: left[i++], b: null })
    } else {
      result.push({ a: null, b: right[j++] })
    }
  }
  return result
}

export async function compare(
  a: Unit[],
  b: Unit[],
  pause: Pause = async () => {}
): Promise<Comparison> {
  const numbers = new Map<string, number>()
  const numberOf = ({ key }: Unit) => {
    let number = numbers.get(key)
    if (number === undefined) {
      number = numbers.size
      numbers.set(key, number)
    }
    return number
  }
  const same = await matches(
    Int32Array.from(a, numberOf),
    Int32Array.from(b, numberOf),
    pause
  )
  const parts: Part[] = []
  const put = (isSame: boolean, row: Row) => {
    const last = parts.at(-1)
    if (last?.isSame === isSame) last.rows.push(row)
    else parts.push({ isSame, rows: [row] })
  }
  let x = 0
  let y = 0
  for (const [i, j] of [...same, [a.length, b.length]]) {
    while (x < i) put(false, { a: x++, b: null })
    while (y < j) put(false, { a: null, b: y++ })
    if (i < a.length && j < b.length) put(true, { a: x++, b: y++ })
  }
  const result: Comparison = { parts, added: 0, removed: 0, changed: 0 }
  for (const part of parts) {
    if (part.isSame) continue
    part.rows = pair(a, b, part.rows)
    for (const row of part.rows) {
      if (row.a === null) result.added++
      else if (row.b === null) result.removed++
      else result.changed++
    }
    await pause()
  }
  return result
}

export type Piece = { text: string; isChanged: boolean }

const TOKENS = /\\[a-zA-Z]+\*?|\\[^]|[\p{L}\p{M}\p{N}]+|\s+|[^]/gu
/** In lines that are longer than this the words are not compared */
const LONG_LINE = 6000

/** The words of a changed line, and which of them are not the same */
export function changedWords(
  a: string,
  b: string,
  ignoreSpaces: boolean
): { a: Piece[]; b: Piece[] } {
  const whole = {
    a: [{ text: a, isChanged: true }],
    b: [{ text: b, isChanged: true }],
  }
  if (a.length > LONG_LINE || b.length > LONG_LINE) return whole
  const tokensA: string[] = a.match(TOKENS) ?? []
  const tokensB: string[] = b.match(TOKENS) ?? []
  const changes = diffArrays(tokensA, tokensB, {
    maxEditLength: 1500,
    ...(ignoreSpaces
      ? {
          comparator: (left: string, right: string) =>
            left === right || (!left.trim() && !right.trim()),
        }
      : {}),
  } as object) as { count?: number; added?: boolean; removed?: boolean }[]
  if (!changes) return whole
  const left: Piece[] = []
  const right: Piece[] = []
  const add = (pieces: Piece[], text: string, isChanged: boolean) => {
    if (!text) return
    const last = pieces.at(-1)
    if (last?.isChanged === isChanged) last.text += text
    else pieces.push({ text, isChanged })
  }
  let x = 0
  let y = 0
  for (const { count = 0, added, removed } of changes) {
    // each side keeps its own spaces
    if (!added) {
      const text = tokensA.slice(x, (x += count)).join('')
      add(left, text, Boolean(removed) && !(ignoreSpaces && !text.trim()))
    }
    if (!removed) {
      const text = tokensB.slice(y, (y += count)).join('')
      add(right, text, Boolean(added) && !(ignoreSpaces && !text.trim()))
    }
  }
  return { a: joinNear(left), b: joinNear(right) }
}

/** One space between two changed words is part of the change */
function joinNear(pieces: Piece[]): Piece[] {
  const result: Piece[] = []
  pieces.forEach((piece, i) => {
    const isGap =
      !piece.isChanged &&
      !piece.text.trim() &&
      pieces[i - 1]?.isChanged &&
      pieces[i + 1]?.isChanged
    const isChanged = piece.isChanged || Boolean(isGap)
    const last = result.at(-1)
    if (last?.isChanged === isChanged) last.text += piece.text
    else result.push({ text: piece.text, isChanged })
  })
  return result
}
