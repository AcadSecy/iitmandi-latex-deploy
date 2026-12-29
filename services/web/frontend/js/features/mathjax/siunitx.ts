// MathJax has no extension for the siunitx package. This writes its commands
// as plain TeX, with the default look of the package:
// \SI{5e3}{\metre\per\second} becomes 5\times10^{3}\,\mathrm{m\,s^{-1}}

const ARGUMENTS: Record<string, number> = {
  SI: 2,
  qty: 2,
  num: 1,
  si: 1,
  unit: 1,
  ang: 1,
  SIrange: 3,
  qtyrange: 3,
  numrange: 2,
  SIlist: 2,
  qtylist: 2,
  numlist: 1,
}

const PREFIXES: Record<string, string> = {
  femto: 'f',
  pico: 'p',
  nano: 'n',
  micro: 'µ',
  milli: 'm',
  centi: 'c',
  deci: 'd',
  hecto: 'h',
  kilo: 'k',
  mega: 'M',
  giga: 'G',
  tera: 'T',
  peta: 'P',
}

const UNITS: Record<string, string> = {
  metre: 'm',
  meter: 'm',
  gram: 'g',
  kilogram: 'kg',
  second: 's',
  ampere: 'A',
  kelvin: 'K',
  mole: 'mol',
  candela: 'cd',
  hertz: 'Hz',
  newton: 'N',
  pascal: 'Pa',
  joule: 'J',
  watt: 'W',
  coulomb: 'C',
  volt: 'V',
  farad: 'F',
  ohm: '\\Omega',
  siemens: 'S',
  weber: 'Wb',
  tesla: 'T',
  henry: 'H',
  lumen: 'lm',
  lux: 'lx',
  becquerel: 'Bq',
  gray: 'Gy',
  sievert: 'Sv',
  katal: 'kat',
  radian: 'rad',
  steradian: 'sr',
  minute: 'min',
  hour: 'h',
  day: 'd',
  litre: 'L',
  liter: 'L',
  tonne: 't',
  hectare: 'ha',
  dalton: 'Da',
  electronvolt: 'eV',
  bel: 'B',
  decibel: 'dB',
  neper: 'Np',
  percent: '\\%',
  degreeCelsius: '{^{\\circ}C}',
  celsius: '{^{\\circ}C}',
  degree: '{^{\\circ}}',
  arcminute: "{'}",
  arcsecond: "{''}",
}

// The short names, such as \km and \uA
const SHORT_NAME =
  /^(?:[fpnumkMGT]?(?:m|s|g|A|K|mol|Hz|N|Pa|J|W|V|F|C|H|T|eV|l|L)|[cd]m|dB|kWh)$/

const POWERS: Record<string, string> = {
  square: '2',
  squared: '2',
  cubic: '3',
  cubed: '3',
}

export const SIUNITX_COMMANDS = new Set(
  Object.keys(ARGUMENTS).map(name => `\\${name}`)
)

const COMMANDS = Object.keys(ARGUMENTS).join('|')
// Any other command is matched too, so that in "\\num" the line break is not
// taken for a command
const COMMAND = new RegExp(
  `\\\\(?:(${COMMANDS})(?![a-zA-Z])\\s*(?:\\[[^\\]]*\\]\\s*)?(?=\\{)|[^])`,
  'g'
)
const DEFINITION = new RegExp(
  `\\\\(?:(?:(?:re)?new|provide)command\\*?|def|let)\\s*(?:\\{\\s*)?\\\\(${COMMANDS})(?![a-zA-Z])`,
  'g'
)

/** The end of the group in braces that starts at `from`, or -1 */
function endOfGroup(tex: string, from: number) {
  let depth = 0
  for (let i = from; i < tex.length; i++) {
    if (tex[i] === '\\') i++
    else if (tex[i] === '{') depth++
    else if (tex[i] === '}' && --depth === 0) return i + 1
  }
  return -1
}

const formatNumber = (number: string) =>
  number
    .trim()
    .replace(/\+-/g, '\\pm ')
    .replace(/,/g, '.')
    .replace(/^[eE]([+-]?\d+)/, '10^{$1}')
    .replace(/([\d.)])\s*[eE]\s*([+-]?\d+)/g, '$1\\times10^{$2}')

function formatUnit(unit: string) {
  // written out, as in kg.m/s^2
  if (!/\\[a-zA-Z]/.test(unit)) return unit.trim().replace(/[.~]/g, '\\,')

  const parts: { symbol: string; power: string; sign: string }[] = []
  let next = { prefix: '', power: '', sign: '' }

  const add = (symbol: string) => {
    parts.push({ ...next, symbol: next.prefix + symbol })
    next = { prefix: '', power: '', sign: '' }
  }

  // The groups after a command are for one that is not of siunitx: \text{...}
  for (const [text, withArgument, argument, name] of unit.matchAll(
    /\\(tothe|raiseto|of)\s*\{([^{}]*)\}|\\([a-zA-Z]+)(?:\s*\{(?:[^{}]|\{[^{}]*\})*\})*|\\.|[^\\\s]+/g
  )) {
    const last = parts.at(-1)
    if (withArgument === 'raiseto') next.power = argument
    else if (withArgument && last) {
      if (withArgument === 'tothe') last.power = argument
      else last.symbol += `_{${argument}}`
    } else if (name === 'per') next.sign = '-'
    else if (name === 'square' || name === 'cubic') next.power = POWERS[name]
    else if (name in POWERS && last) last.power = POWERS[name]
    else if (name in PREFIXES) next.prefix = PREFIXES[name]
    else if (name in UNITS) add(UNITS[name])
    else if (SHORT_NAME.test(name)) add(name.replace(/^u/, 'µ'))
    // a unit of the document's own
    else add(text)
  }

  return parts
    .map(({ symbol, power, sign }) => {
      if (!sign && !power) return symbol
      const exponent = `${sign}${power || 1}`.replace('--', '')
      return `${symbol.includes('^') ? `{${symbol}}` : symbol}^{${exponent}}`
    })
    .join('\\,')
}

function formatQuantity(number: string, unit: string) {
  const symbol = formatUnit(unit)
  // no space before the signs of degrees, minutes and seconds
  const space = /^\{(?:\^\{\\circ\}|'+)\}$/.test(symbol) ? '' : '\\,'
  return `${formatNumber(number)}${space}\\mathrm{${symbol}}`
}

// 1, 2 and 3
function formatList(items: string[]) {
  const start = items.slice(0, -1).join('\\text{, }')
  return start ? `${start}\\text{ and }${items.at(-1)}` : items[0]
}

function format(command: string, [first, second, third]: string[]) {
  switch (command) {
    case 'num':
      return `{${formatNumber(first)}}`
    case 'ang': {
      const signs = ['^{\\circ}', "'", "''"]
      const parts = first
        .split(';')
        .map((part, i) =>
          part.trim() ? `{${formatNumber(part)}}${signs[i]}` : ''
        )
      return `{${parts.join('')}}`
    }
    case 'si':
    case 'unit':
      return `{\\mathrm{${formatUnit(first)}}}`
    case 'numrange':
      return `{${formatNumber(first)}\\text{ to }${formatNumber(second)}}`
    case 'SIrange':
    case 'qtyrange':
      return `{${formatQuantity(first, third)}\\text{ to }${formatQuantity(second, third)}}`
    case 'numlist':
      return `{${formatList(first.split(';').map(formatNumber))}}`
    case 'SIlist':
    case 'qtylist':
      return `{${formatList(first.split(';').map(number => formatQuantity(number, second)))}}`
    default:
      return `{${formatQuantity(first, second)}}`
  }
}

/**
 * The TeX with the commands of siunitx written out. A command that the
 * document defines itself, and \qty(...) of the physics package, stay as they
 * are.
 */
export function writeOutUnits(tex: string, definitions = '') {
  const own = new Set(Array.from(definitions.matchAll(DEFINITION), m => m[1]))
  let result = ''
  let done = 0
  for (const match of tex.matchAll(COMMAND)) {
    const command = match[1]
    if (!command || match.index < done || own.has(command)) continue
    const args: string[] = []
    let end = match.index + match[0].length
    while (args.length < ARGUMENTS[command]) {
      const start = end + tex.slice(end).search(/\S|$/)
      end = tex[start] === '{' ? endOfGroup(tex, start) : -1
      if (end === -1) break
      args.push(tex.slice(start + 1, end - 1))
    }
    if (end === -1) continue
    result += tex.slice(done, match.index) + format(command, args)
    done = end
  }
  return result + tex.slice(done)
}
