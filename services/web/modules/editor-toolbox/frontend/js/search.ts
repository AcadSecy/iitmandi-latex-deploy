type Searchable = { id: string; name: string; text?: string; words: string }

// Words that say nothing about what somebody is looking for
const FILLERS = new Set(
  'a an the to in on of my is it do i how can we me for with and or into from add insert make put create set change want need using use latex'.split(
    ' '
  )
)

export function tokens(text: string) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^\p{L}\p{M}\p{N}.]+/u)
    .map(word => word.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean)
}

// Plurals and the two spellings of colour and centre count as the same word
function stem(word: string) {
  const single =
    word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word
  return single.replace(/^colour/, 'color').replace(/^centre/, 'center')
}

/** Whether one letter is wrong, missing, too many or swapped with the next */
export function oneSlip(a: string, b: string) {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  ) {
    end++
  }
  const restA = a.slice(start, a.length - end)
  const restB = b.slice(start, b.length - end)
  return (
    (restA.length <= 1 && restB.length <= 1) ||
    (restA.length === 2 && restB === restA[1] + restA[0])
  )
}

function wordScore(query: string, words: string[]) {
  let best = 0
  for (const word of words) {
    if (word === query) return 10
    if (word.startsWith(query)) {
      best = Math.max(best, query.length > 1 ? 7 : 3)
    } else if (query.length >= 4 && word.includes(query)) {
      best = Math.max(best, 4)
    } else if (query.length >= 5 && oneSlip(query, word)) {
      best = Math.max(best, 3)
    }
  }
  return best
}

const stems = (text: string) => tokens(text).map(stem)

function score(item: Searchable, query: string[]) {
  const name = stems(item.name)
  const phrases = item.words.split(',').map(stems)
  const words = phrases.flat()
  const text = item.text ? stems(item.text) : []
  let total = 0
  let found = 0
  for (const word of query) {
    const best = Math.max(
      wordScore(word, name) * 1.5,
      wordScore(word, words),
      wordScore(word, text) * 0.4
    )
    if (best > 0) found++
    total += best
  }
  const whole = query.join(' ')
  const asPhrase = [name, ...phrases].map(phrase => phrase.join(' '))
  if (asPhrase.includes(whole)) {
    total += 12 * query.length
  } else if (asPhrase.some(phrase => ` ${phrase} `.includes(` ${whole} `))) {
    total += 5 * query.length
  }
  return { total, found }
}

/**
 * The items that match what somebody typed, best first. Items that match every
 * word come alone; when there are none, those that match most of the words.
 */
export function search<T extends Searchable>(items: T[], input: string): T[] {
  const all = stems(input)
  const useful = all.filter(word => !FILLERS.has(word))
  const query = useful.length > 0 ? useful : all
  if (query.length === 0) return []
  const matches = items
    .map((item, order) => ({ item, order, ...score(item, query) }))
    .filter(({ found }) => found > 0)
  const most = Math.max(0, ...matches.map(({ found }) => found))
  return matches
    .filter(({ found }) => found === most)
    .sort((a, b) => b.total - a.total || a.order - b.order)
    .map(({ item }) => item)
}
