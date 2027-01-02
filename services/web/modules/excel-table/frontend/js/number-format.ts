// Shows a number the way its format in Excel does: decimals, thousands,
// percent, money, powers of ten, fractions, dates and times

export type Shown = { text: string; kind: 'number' | 'date' | 'text' }

/** The formats that Excel knows by number alone */
const KNOWN: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '"$"#,##0;-"$"#,##0',
  6: '"$"#,##0;-"$"#,##0',
  7: '"$"#,##0.00;-"$"#,##0.00',
  8: '"$"#,##0.00;-"$"#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'dd-mm-yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'dd-mm-yyyy h:mm',
  37: '#,##0;(#,##0)',
  38: '#,##0;(#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;(#,##0.00)',
  41: '#,##0;-#,##0;"-"',
  42: '"$"#,##0;-"$"#,##0;"$-"',
  43: '#,##0.00;-#,##0.00;"-"',
  44: '"$"#,##0.00;-"$"#,##0.00;"$-"',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@',
}
export const knownFormat = (id: number) => KNOWN[id] ?? 'General'

/** The dates whose order Excel takes from the settings of the computer */
export const isSystemDate = (id: number) => id === 14

type Token =
  | { type: 'text'; text: string }
  /** 0, # or ? */
  | { type: 'digit'; text: string }
  | { type: 'sign'; text: '.' | ',' | '%' | '/' | '@' }
  | { type: 'power'; text: string }
  /** Letters of a date, such as yyyy, or [h] */
  | { type: 'date'; text: string }
  | { type: 'general' }

type Section = {
  tokens: Token[]
  condition: ((value: number) => boolean) | null
}

function conditionOf(text: string) {
  const match = /^\[(<=|>=|<>|<|>|=)\s*(-?[\d.]+)\]$/.exec(text)
  if (!match) return null
  const limit = Number(match[2])
  return {
    '<': (value: number) => value < limit,
    '>': (value: number) => value > limit,
    '<=': (value: number) => value <= limit,
    '>=': (value: number) => value >= limit,
    '=': (value: number) => value === limit,
    '<>': (value: number) => value !== limit,
  }[match[1]]!
}

const PIECES =
  /"([^"]*)"?|\\([^])|_[^]|\*[^]|(\[[^\]]*\])|(General)|(AM\/PM|A\/P)|(E[+-])|([0#?])|([.,%/@])|(y+|m+|d+|h+|s+|e+)|(;)|([^])/gi

const read = new Map<string, Section[]>()

function sectionsOf(format: string): Section[] {
  const known = read.get(format)
  if (known) return known
  const sections: Section[] = [{ tokens: [], condition: null }]
  for (const match of format.matchAll(PIECES)) {
    const [whole, quoted, escaped, bracket, general, noon, power, digit] = match
    const [sign, letters, end, other] = match.slice(8)
    const section = sections[sections.length - 1]
    const add = (token: Token) => section.tokens.push(token)
    if (quoted !== undefined) add({ type: 'text', text: quoted })
    else if (escaped !== undefined) add({ type: 'text', text: escaped })
    else if (bracket) {
      const condition = conditionOf(bracket)
      const money = /^\[\$([^-\]]*)/.exec(bracket)
      if (condition) section.condition = condition
      else if (money) add({ type: 'text', text: money[1] })
      else if (/^\[(?:h+|m+|s+)\]$/i.test(bracket)) {
        add({ type: 'date', text: bracket.toLowerCase() })
      }
      // colours are left out
    } else if (general) add({ type: 'general' })
    else if (noon) add({ type: 'date', text: noon.toUpperCase() })
    else if (power) add({ type: 'power', text: power })
    else if (digit) add({ type: 'digit', text: digit })
    else if (sign) add({ type: 'sign', text: sign as '.' })
    else if (letters) add({ type: 'date', text: letters.toLowerCase() })
    else if (end) sections.push({ tokens: [], condition: null })
    else if (other) add({ type: 'text', text: other })
    // _x is a space as wide as x, and *x fills the cell
    else if (whole[0] === '_') add({ type: 'text', text: ' ' })
  }
  if (read.size > 500) read.clear()
  read.set(format, sections)
  return sections
}

const isDate = ({ tokens }: Section) =>
  tokens.some(({ type }) => type === 'date') &&
  !tokens.some(({ type }) => type === 'digit' && !hasSeconds(tokens))
const hasSeconds = (tokens: Token[]) =>
  tokens.some(token => token.type === 'date' && /s/.test(token.text))

/** The digits of a number, with the 15 that Excel keeps, rounded half up */
export function rounded(value: number, decimals: number) {
  const [digits, exponent] = Math.abs(value).toExponential(14).split('e')
  const all = digits.replace('.', '')
  const point = Number(exponent) + 1
  // how many of the digits stay
  const keep = point + decimals
  if (keep < 0 || value === 0) return (0).toFixed(decimals)
  let kept = all.slice(0, keep).padEnd(keep, '0')
  if (Number(all[keep] ?? 0) >= 5) {
    kept = (BigInt(kept || '0') + BigInt(1)).toString().padStart(keep, '0')
  }
  const padded = kept.padStart(decimals + 1, '0')
  const whole = padded.slice(0, padded.length - decimals) || '0'
  return (
    (whole.replace(/^0+(?=\d)/, '') || '0') +
    (decimals > 0 ? `.${padded.slice(padded.length - decimals)}` : '')
  )
}

/**
 * A number without a format. Excel rounds it to what fits into the column,
 * which is `width` characters wide.
 */
export function generalNumber(value: number, width = 11): string {
  if (!Number.isFinite(value)) return '#NUM!'
  const sign = value < 0 ? '-' : ''
  const size = Math.abs(value)
  if (size === 0) return '0'
  const room = Math.max(3, Math.min(11, Math.floor(width)) - sign.length)
  // 5.67e-8 as 0.000000057 would be another number
  const isTooLong = () => {
    const [digits, exponent] = size.toExponential(5).split('e')
    const count = digits.replace('.', '').replace(/0+$/, '').length
    return count - Number(exponent) + 1 > room
  }
  if (size >= 1e11 || (size < 1e-4 && isTooLong())) {
    const [digits, exponent] = size
      .toExponential(Math.min(5, Math.max(0, room - 6)))
      .split('e')
    const power = Number(exponent)
    return `${sign}${digits.replace(/\.?0+$/, '')}E${power < 0 ? '-' : '+'}${String(Math.abs(power)).padStart(2, '0')}`
  }
  const whole = rounded(size, 0).length
  const decimals = Math.max(
    0,
    Math.min(10, room - Math.max(1, Math.trunc(size).toString().length) - 1)
  )
  const text =
    Number.isInteger(size) || whole >= room
      ? rounded(size, 0)
      : rounded(size, decimals)
  return sign + (text.includes('.') ? text.replace(/\.?0+$/, '') : text)
}

/** Puts the digits of a whole number into the places of the format */
function fillWhole(digits: string, places: Token[], grouped: boolean) {
  const slots = places.filter(({ type }) => type === 'digit').length
  const own = digits === '0' ? '' : digits
  let rest = own
  let result = ''
  let count = 0
  let left = slots
  const put = (digit: string) => {
    if (grouped && count > 0 && count % 3 === 0) result = `,${result}`
    result = digit + result
    count++
  }
  for (let i = places.length - 1; i >= 0; i--) {
    const token = places[i]
    if (token.type === 'text') {
      // the signs between digits that are not there stay away
      const isBetween = left < slots && left > 0
      if (!isBetween || rest !== '' || needsZero(places.slice(0, i))) {
        result = token.text + result
      }
      continue
    }
    if (token.type !== 'digit') continue
    left--
    if (left === 0) {
      // the first place takes all digits that are left
      if (rest === '' && token.text === '0') put('0')
      while (rest !== '') {
        put(rest[rest.length - 1])
        rest = rest.slice(0, -1)
      }
    } else if (rest !== '') {
      put(rest[rest.length - 1])
      rest = rest.slice(0, -1)
    } else if (token.text === '0') put('0')
  }
  return result
}
const needsZero = (places: Token[]) =>
  places.some(token => token.type === 'digit' && token.text === '0')

function fraction(value: number, tokens: Token[]) {
  const slash = tokens.findIndex(
    token => token.type === 'sign' && token.text === '/'
  )
  const after = tokens.slice(slash + 1)
  const fixed = after
    .map(token => (token.type === 'text' ? token.text : ''))
    .join('')
    .trim()
  const before = tokens
    .slice(0, slash)
    .map(token => (token.type === 'digit' ? '#' : ' '))
    .join('')
    .trim()
  const hasWhole = /#\s+#/.test(before)
  const size = Math.abs(value)
  const whole = hasWhole ? Math.floor(size + 1e-12) : 0
  const rest = size - whole
  const most =
    10 ** Math.max(1, after.filter(({ type }) => type === 'digit').length) - 1
  let [top, bottom] = [0, 1]
  if (/^\d+$/.test(fixed)) {
    bottom = Number(fixed)
    top = Math.round(rest * bottom)
  } else {
    let best = Infinity
    for (let n = 1; n <= Math.min(most, 999); n++) {
      const near = Math.round(rest * n)
      const off = Math.abs(rest - near / n)
      if (off < best - 1e-12) {
        best = off
        ;[top, bottom] = [near, n]
      }
    }
  }
  if (top === bottom && hasWhole) return String(whole + 1)
  if (top === 0) return String(whole)
  return `${whole > 0 ? `${whole} ` : ''}${top}/${bottom}`
}

function numberIn(value: number, { tokens }: Section, width: number) {
  const general = tokens.findIndex(({ type }) => type === 'general')
  if (general !== -1) {
    return tokens
      .map(token =>
        token.type === 'general'
          ? generalNumber(Math.abs(value), width)
          : token.type === 'text'
            ? token.text
            : ''
      )
      .join('')
  }
  if (!tokens.some(({ type }) => type === 'digit')) {
    return tokens.map(token => ('text' in token ? token.text : '')).join('')
  }
  const isSign = (token: Token, text: string) =>
    token.type === 'sign' && token.text === text
  if (tokens.some(token => isSign(token, '/'))) {
    const first = tokens.findIndex(({ type }) => type === 'digit')
    const last = tokens.findLastIndex(({ type }) => type === 'digit')
    const text = (part: Token[]) =>
      part.map(token => (token.type === 'text' ? token.text : '')).join('')
    return (
      text(tokens.slice(0, first)) +
      fraction(value, tokens) +
      text(tokens.slice(last + 1)).replace(/^\d+/, '')
    )
  }

  let size = Math.abs(value)
  for (const token of tokens) if (isSign(token, '%')) size *= 100
  const firstDigit = tokens.findIndex(({ type }) => type === 'digit')
  const lastDigit = tokens.findLastIndex(({ type }) => type === 'digit')
  const point = tokens.findIndex(token => isSign(token, '.'))
  const power = tokens.findIndex(({ type }) => type === 'power')
  const wholeEnd = point !== -1 ? point : power !== -1 ? power : lastDigit + 1
  // a comma after the last digit divides by a thousand, one between groups
  let grouped = false
  for (const [i, token] of tokens.entries()) {
    if (!isSign(token, ',')) continue
    const isAfter = !tokens
      .slice(i + 1, wholeEnd)
      .some(({ type }) => type === 'digit')
    if (i > firstDigit && isAfter) size /= 1000
    else if (i > firstDigit && i < wholeEnd) grouped = true
  }
  const places = tokens.slice(firstDigit, wholeEnd)
  const decimalEnd = power !== -1 ? power : lastDigit + 1
  const decimalPlaces =
    point === -1
      ? []
      : tokens.slice(point + 1, decimalEnd).filter(t => t.type === 'digit')

  let exponentText = ''
  if (power !== -1) {
    const step = Math.max(
      1,
      places.filter(({ type }) => type === 'digit').length
    )
    let exponent =
      size === 0 ? 0 : Math.floor(Number(size.toExponential(14).split('e')[1]))
    exponent = Math.floor(exponent / step) * step
    let digits = size / 10 ** exponent
    if (Number(rounded(digits, decimalPlaces.length)) >= 10 ** step) {
      exponent += step
      digits = size / 10 ** exponent
    }
    size = digits
    const least = tokens
      .slice(power + 1)
      .filter(({ type }) => type === 'digit').length
    const sign =
      exponent < 0
        ? '-'
        : (tokens[power] as { text: string }).text.endsWith('+')
          ? '+'
          : ''
    exponentText = `E${sign}${String(Math.abs(exponent)).padStart(least, '0')}`
  }

  const [whole, decimals = ''] = rounded(size, decimalPlaces.length).split('.')
  let shown = decimals
  for (let i = decimalPlaces.length - 1; i >= 0; i--) {
    const { text } = decimalPlaces[i] as { text: string }
    if (text === '0' || shown[i] !== '0') break
    shown = shown.slice(0, i)
  }
  const middle =
    fillWhole(whole, places, grouped) +
    (point !== -1 &&
    (shown !== '' ||
      decimalPlaces.length === 0 ||
      decimalPlaces.some(t => 'text' in t && t.text === '0'))
      ? `.${shown}`
      : '') +
    exponentText
  const around = (part: Token[]) =>
    part
      .map(token =>
        token.type === 'text' || isSign(token, '%')
          ? (token as { text: string }).text
          : ''
      )
      .join('')
  return (
    around(tokens.slice(0, firstDigit)) +
    middle +
    around(tokens.slice(Math.max(lastDigit + 1, wholeEnd)))
  )
}

const MONTHS =
  'January February March April May June July August September October November December'.split(
    ' '
  )
const DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(
  ' '
)
const DAY = 86400

function dateIn(value: number, { tokens }: Section, from1904: boolean) {
  const decimals = Math.max(
    0,
    ...tokens.map((token, i) =>
      token.type === 'sign' && token.text === '.'
        ? tokens
            .slice(i + 1)
            .findIndex(next => next.type !== 'digit' || next.text !== '0') ===
          -1
          ? tokens.length - i - 1
          : tokens
              .slice(i + 1)
              .findIndex(next => next.type !== 'digit' || next.text !== '0')
        : 0
    )
  )
  const unit = 10 ** Math.min(3, decimals)
  const seconds = Math.round(value * DAY * unit) / unit
  const day = Math.floor(seconds / DAY)
  const time = seconds - day * DAY
  // Excel counts a 29 February 1900 that never was
  const isGhost = !from1904 && day === 60
  const date = new Date(
    Date.UTC(
      from1904 ? 1904 : 1899,
      from1904 ? 0 : 11,
      (from1904 ? 1 : day < 60 ? 31 : 30) + day
    )
  )
  const [year, month, dayOfMonth] = isGhost
    ? [1900, 1, 29]
    : [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()]
  const weekday = isGhost ? 3 : date.getUTCDay()
  const hour = Math.floor(time / 3600)
  const minute = Math.floor((time % 3600) / 60)
  const second = Math.floor((time % 60) + 1e-6)
  const isHalf = tokens.some(
    token => token.type === 'date' && token.text.includes('/')
  )
  const two = (number: number) => String(number).padStart(2, '0')

  const letters = tokens.flatMap((token, i) =>
    token.type === 'date' ? [{ i, text: token.text }] : []
  )
  const isMinute = (i: number) => {
    const at = letters.findIndex(letter => letter.i === i)
    return (
      /h/.test(letters[at - 1]?.text ?? '') ||
      /s/.test(letters[at + 1]?.text ?? '')
    )
  }
  let skip = 0
  return tokens
    .map((token, i) => {
      if (skip > 0) {
        skip--
        return ''
      }
      if (token.type === 'text') return token.text
      if (token.type === 'sign') {
        if (token.text === '.' && decimals > 0) {
          skip = decimals
          return `.${(time % 1).toFixed(Math.min(3, decimals)).slice(2)}`
        }
        return token.text === '@' ? '' : token.text
      }
      if (token.type !== 'date') return 'text' in token ? token.text : ''
      const { text } = token
      switch (text[0]) {
        case '[': {
          const least = text.length - 2
          const whole =
            text[1] === 'h'
              ? Math.floor(seconds / 3600)
              : text[1] === 'm'
                ? Math.floor(seconds / 60)
                : Math.floor(seconds)
          return String(whole).padStart(least, '0')
        }
        case 'y':
        case 'e':
          return text.length > 2 || text[0] === 'e'
            ? String(year).padStart(4, '0')
            : two(year % 100)
        case 'm':
          if (text.length <= 2 && isMinute(i)) {
            return text.length === 2 ? two(minute) : String(minute)
          }
          return text.length === 1
            ? String(month + 1)
            : text.length === 2
              ? two(month + 1)
              : text.length === 3
                ? MONTHS[month].slice(0, 3)
                : text.length === 5
                  ? MONTHS[month][0]
                  : MONTHS[month]
        case 'd':
          return text.length === 1
            ? String(dayOfMonth)
            : text.length === 2
              ? two(dayOfMonth)
              : text.length === 3
                ? DAYS[weekday].slice(0, 3)
                : DAYS[weekday]
        case 'h': {
          const shown = isHalf ? hour % 12 || 12 : hour
          return text.length === 1 ? String(shown) : two(shown)
        }
        case 's':
          return text.length === 1 ? String(second) : two(second)
        case 'A':
          return text === 'A/P'
            ? hour < 12
              ? 'A'
              : 'P'
            : hour < 12
              ? 'AM'
              : 'PM'
        default:
          return ''
      }
    })
    .join('')
}

/** A number as a cell with this format shows it */
export function formatNumber(
  value: number,
  format: string,
  { width = 11, from1904 = false } = {}
): Shown {
  if (!Number.isFinite(value)) return { text: '#NUM!', kind: 'text' }
  const sections = sectionsOf(format)
  const numeric = sections.slice(0, 3)
  const hasConditions = numeric.some(({ condition }) => condition)
  let section: Section
  let isSigned = value < 0
  if (hasConditions) {
    section =
      numeric.find(({ condition }) => condition?.(value)) ??
      numeric.findLast(({ condition }) => !condition) ??
      numeric[numeric.length - 1]
  } else {
    const at =
      value < 0 && numeric.length > 1
        ? 1
        : value === 0 && numeric.length > 2
          ? 2
          : 0
    section = numeric[at]
    // the part for numbers below zero brings its own sign
    if (at === 1) isSigned = false
  }
  if (section.tokens.length === 0) return { text: '', kind: 'number' }
  if (isDate(section)) {
    // no date lies before the first day
    if (value < 0 || value > 2958466) return { text: '########', kind: 'date' }
    return {
      text: dateIn(value, section, from1904).trim(),
      kind: 'date',
    }
  }
  if (
    section.tokens.some(token => token.type === 'sign' && token.text === '@')
  ) {
    return { text: generalNumber(value, width), kind: 'text' }
  }
  const text = numberIn(value, section, width).replace(/\s+/g, ' ').trim()
  return {
    // -0.00 is 0.00
    text: isSigned && /[1-9]/.test(text) ? `-${text}` : text,
    kind: 'number',
  }
}

/** A text as a cell with this format shows it */
export function formatText(text: string, format: string) {
  const sections = sectionsOf(format)
  const section =
    sections[3] ??
    sections.find(({ tokens }) =>
      tokens.some(token => token.type === 'sign' && token.text === '@')
    )
  if (!section) return text
  return section.tokens
    .map(token =>
      token.type === 'sign' && token.text === '@'
        ? text
        : token.type === 'text'
          ? token.text
          : ''
    )
    .join('')
    .trim()
}

export type DateOrder = 'day' | 'month' | 'year'
const ORDERS: Record<DateOrder, string> = {
  day: 'dd-mm-yyyy',
  month: 'm/d/yyyy',
  year: 'yyyy-mm-dd',
}

/** A date in the order that the student chose */
export const dateText = (value: number, order: DateOrder, from1904 = false) =>
  formatNumber(value, ORDERS[order], { from1904 }).text
