import { HALANT, plainNukta, VOWELS } from './letters'
import { hindiWords, TYPED_AS } from './words'

/**
 * Hindi written by its sound, as "vidyarthi", in Devanagari. Two sources give
 * the choices: rules, which know every word a little, and a list of common
 * words, which is compared with what was typed by sound.
 */

/** What makes up a word being typed: letters, and the signs ~ and ^ */
export const ROMAN_LETTER = /[A-Za-z]/
export const ROMAN_WORD = /[A-Za-z][A-Za-z~^]*/g

// The typed letters as one sound each. Vowels have the names of VOWELS,
// consonants are Devanagari letters.
type Sound = { sound: string; typed: string }

const SOUNDS: [RegExp, string[]][] = (
  [
    ['ksh|kSh|x', 'क ष'],
    ['gny|jny|gy|jn', 'ज ञ'],
    ['chh|Chh', 'छ'],
    ['ch|Ch|c(?=ch)', 'च'],
    ['Sh', 'ष'],
    ['sh', 'श'],
    ['kh|Kh', 'ख'],
    ['gh|Gh', 'घ'],
    ['jh|Jh', 'झ'],
    ['Th', 'ठ'],
    ['Dh', 'ढ'],
    ['Rh', 'ढ़'],
    ['th', 'थ'],
    ['dh', 'ध'],
    ['ph|Ph', 'फ'],
    ['bh|Bh', 'भ'],
    ['RRi|Ri', 'R'],
    ['aa|A', 'A'],
    ['ai|ei(?=[^n]|$)', 'E'],
    ['au|ou|ow(?=[^aeiou]|$)', 'O'],
    ['ee|ii|I', 'I'],
    ['oo|uu|U', 'U'],
    ['ein$', 'e न'],
    ['a', 'a'],
    ['i', 'i'],
    ['u', 'u'],
    ['e|E', 'e'],
    ['o|O', 'o'],
    ['k|K|c|C', 'क'],
    ['q|Q', 'क़'],
    ['g|G', 'ग'],
    ['j|J', 'ज'],
    ['z|Z', 'ज़'],
    ['T', 'ट'],
    ['D', 'ड'],
    ['N', 'ण'],
    ['R', 'ड़'],
    ['t', 'त'],
    ['d', 'द'],
    ['n', 'न'],
    ['p|P', 'प'],
    ['f|F', 'फ़'],
    ['b|B', 'ब'],
    ['M', 'ं'],
    ['m', 'म'],
    ['y|Y', 'य'],
    ['r', 'र'],
    ['l|L', 'ल'],
    ['v|V|w|W', 'व'],
    ['S', 'ष'],
    ['s', 'स'],
    ['H', 'ः'],
    ['h', 'ह'],
    ['~', 'ँ'],
    ['\\^', HALANT],
  ] as const
).map(([keys, sounds]) => [
  new RegExp(keys, 'y'),
  sounds.split(' ').map(plainNukta),
])

// The short a that Devanagari does not write, and one that is not said either
const SCHWA = 'ə'
const SILENT = '-'

const isVowel = (sound: string | undefined) =>
  sound !== undefined && sound in VOWELS
const isSign = (sound: string | undefined) =>
  sound !== undefined && 'ंःँ'.includes(sound)
const isConsonant = (sound: string | undefined) =>
  sound !== undefined &&
  !isVowel(sound) &&
  !isSign(sound) &&
  sound !== HALANT &&
  sound !== SCHWA &&
  sound !== SILENT

function readSounds(typed: string): Sound[] {
  const sounds: Sound[] = []
  let at = 0
  while (at < typed.length) {
    let length = 1
    for (const [keys, found] of SOUNDS) {
      keys.lastIndex = at
      const match = keys.exec(typed)
      if (!match) continue
      length = match[0].length
      for (const sound of found) sounds.push({ sound, typed: match[0] })
      break
    }
    at += length
  }
  // a sign that has no vowel to stand on is the letter itself
  return sounds.filter((item, i) => {
    const before = sounds[i - 1]?.sound
    if (item.sound === 'ं' && (i === 0 || isVowel(sounds[i + 1]?.sound))) {
      item.sound = 'म'
    } else if (item.sound === 'ः' && !isVowel(before)) {
      item.sound = 'ह'
    } else if (item.sound === 'ँ' && !isVowel(before)) {
      return false
    } else if (item.sound === HALANT && !isConsonant(before)) {
      return false
    }
    return true
  })
}

/** One of several spellings, with how unlikely it is */
type Option = [text: string, cost: number]

const OTHER_LETTERS: Record<string, Option[]> = {
  t: [['ट', 1.2]],
  th: [['ठ', 1.3]],
  dh: [['ढ', 1.5]],
  n: [['ण', 1.4]],
  s: [['श', 2]],
  sh: [['ष', 1.2]],
  ch: [['छ', 1.5]],
  ph: [['फ़', 1.3]],
  f: [['फ', 0.4]],
  z: [['ज', 0.6]],
  j: [['ज़', 1.5]],
  q: [['क', 0.3]],
}

const LABIALS = 'पफबभ'
const ENDS_VERB = /^(?:n|t)(?:a|aa|e|i|ee)$/
const ENDS_WORD =
  /^(?:k(?:a|e|i|ee|o|ar)|se|l(?:a|e|i|ee)|[wv](?:a|i|e|ala|ale|ali)|pan|pur|d(?:ar|an)|g(?:a|i|e)|giri|b(?:az|aaz)|nak|naak)$/

/** How likely two consonants in a row are joined, or have a short a between */
function joint(
  sounds: Sound[],
  i: number,
  hasVowelBefore: boolean
): { half: number; full: number } {
  const first = sounds[i].sound
  const second = sounds[i + 1].sound
  const rest = sounds
    .slice(i + 1)
    .map(item => item.typed)
    .join('')
  const joined = (full = 0.6) => ({ half: 0, full })
  const apart = (half = 0.5) => ({ half, full: 0 })
  if (!hasVowelBefore) return joined(1)
  if (first === 'क' && second === 'ष') return joined(9)
  if (first === second) return joined(1.5)
  if (/^(?:कख|गघ|चछ|जझ|टठ|डढ|तथ|दध|पफ|बभ)$/.test(first + second)) {
    return joined(1.5)
  }
  if (second === 'य') return joined()
  if (ENDS_VERB.test(rest) && !'सकपषशजग'.includes(first)) return apart()
  if (/^n(?:a|e|i|ee|aa)$/.test(rest) && 'सकपज'.includes(first)) return apart()
  if (ENDS_WORD.test(rest)) return apart()
  // nothing but consonants up to the end
  if (!sounds.slice(i + 1).some(item => isVowel(item.sound))) return joined()
  if ('रव'.includes(second)) return joined()
  if (first === 'र' || first === 'ष' || first === 'श') return joined()
  if (first === 'स' && 'तथकखपफमनटठव'.includes(second)) return joined(0.5)
  if (first === 'ल' && 'पकदट'.includes(second)) return joined(0.4)
  if (
    /^(?:कत|कथ|पत|बद|बध|दध|गध|दभ|दम|तम|नम|नह|मह|मन|हम|हन|तन|गन|तस|पस|कस|ङग|शन|षण|षट|षठ|षक|षम)$/.test(
      first + second
    )
  ) {
    return joined(0.5)
  }
  return apart()
}

/** The spellings of an n or m that has a consonant after it, and the joint */
function nasalBefore(
  sounds: Sound[],
  i: number,
  hasVowelBefore: boolean
): Option[] | null {
  const { sound, typed } = sounds[i]
  const next = sounds[i + 1].sound
  if (!hasVowelBefore || !'नमण'.includes(sound) || !isConsonant(next)) {
    return null
  }
  const rest = sounds
    .slice(i + 1)
    .map(item => item.typed)
    .join('')
  const half = sound + HALANT
  if (typed === 'N') {
    return 'टठडढ'.includes(next)
      ? [
          [half, 0],
          ['ं', 0.1],
        ]
      : null
  }
  if (sound === 'म') {
    return LABIALS.includes(next)
      ? [
          ['ं', 0],
          [half, 0.4],
          ['म', 0.8],
        ]
      : null
  }
  if ('नमयरलवह'.includes(next)) return null
  // बनता, उनका
  if (ENDS_VERB.test(rest) || /^k(?:a|e|i|ee|o|ar)$/.test(rest)) {
    return [
      ['न', 0],
      ['ं', 0.3],
      [half, 0.8],
    ]
  }
  return [
    ['ं', 0],
    [half, 0.4],
    ['न', 0.8],
  ]
}

/** The endings of plurals and verbs that are sung through the nose */
function lastNasal(vowel: string, long: boolean): [string, number][] {
  // [sign, extra cost] of the nasal; the plain न costs the rest
  if (vowel === 'o' || vowel === 'e') return long ? [['ं', 0]] : [['ं', 0.5]]
  if (vowel === 'E') return [['ं', 0]]
  if (vowel === 'U' || vowel === 'u') return [['ँ', long ? 0.2 : 0.3]]
  if (vowel === 'A' || vowel === 'a') return [['ँ', 0.7]]
  return [['ं', 0.7]]
}

/** The places of a word one after the other, each with its spellings */
function slotsOf(typed: string): Option[][] {
  const sounds = readSounds(typed)
  const slots: Option[][] = []
  let vowels = 0
  for (let i = 0; i < sounds.length; i++) {
    const { sound, typed: keys } = sounds[i]
    const before = sounds[i - 1]?.sound
    const next = sounds[i + 1]?.sound
    const isLast = i === sounds.length - 1

    if (sound === HALANT) {
      slots.push([[HALANT, 0]])
      continue
    }
    if (isSign(sound)) {
      slots.push([[sound, 0]])
      continue
    }

    if (isVowel(sound)) {
      const form = isConsonant(before) || before === HALANT ? 0 : 1
      const spell = (name: string) => VOWELS[name][form]
      const first = vowels === 0
      vowels++
      const beforeVowel = isVowel(next)
      if (sound === 'a') {
        const joinedEnd =
          i > 2 &&
          !first &&
          isConsonant(before) &&
          isConsonant(sounds[i - 2].sound) &&
          ('यरवमणन'.includes(before) ||
            (before === 'त' && sounds[i - 2].sound !== 'त')) &&
          sounds[i - 2].sound !== before &&
          !ENDS_VERB.test(sounds[i - 1].typed + 'a')
        if (beforeVowel) slots.push([[spell('A'), 0]])
        else if (form === 1)
          slots.push([
            ['अ', 0],
            ['आ', isLast ? 0.3 : 0.6],
          ])
        else if (!isLast)
          slots.push([
            ['', 0],
            ['ा', first ? 0.7 : 0.8],
          ])
        else if (first)
          slots.push([
            ['ा', 0],
            ['', 1.2],
          ])
        else if (joinedEnd || (before === 'य' && sounds[i - 2].sound === 'I'))
          slots.push([
            ['', 0],
            ['ा', 0.4],
          ])
        else
          slots.push([
            ['ा', 0],
            ['', 0.6],
          ])
      } else if (sound === 'i') {
        const afterJoined =
          isConsonant(before) &&
          isConsonant(sounds[i - 2]?.sound) &&
          'तटठथधभ'.includes(before)
        if (beforeVowel) {
          slots.push([
            [spell('i'), 0],
            [spell('I'), 1],
          ])
          // इंडिया, कीजिए, लड़कियों
          if (next === 'a' || next === 'A') slots.push([['य', 0]])
          else if (next === 'o') slots.push([['य', 0]])
          if (next !== 'e' && next !== 'i' && next !== 'I') {
            sounds.splice(i + 1, 0, { sound: 'य', typed: '' })
            i++
          }
        } else if (isLast && !first) {
          slots.push(
            afterJoined
              ? [
                  [spell('i'), 0],
                  [spell('I'), 0.4],
                ]
              : [
                  [spell('I'), 0],
                  [spell('i'), 0.5],
                ]
          )
        } else if (isLast && form === 0) {
          slots.push([
            [spell('I'), 0],
            [spell('i'), 0.6],
          ])
        } else
          slots.push([
            [spell('i'), 0],
            [spell('I'), 0.7],
          ])
      } else if (sound === 'u') {
        if (isLast && form === 1 && isVowel(before)) {
          slots.push([
            ['ऊ', 0],
            ['उ', 0.5],
          ])
        } else if (
          isLast &&
          i > 0 &&
          (!isConsonant(sounds[i - 2]?.sound) ||
            'नम'.includes(sounds[i - 2].sound))
        ) {
          slots.push([
            [spell('U'), 0],
            [spell('u'), 0.3],
          ])
        } else {
          slots.push([
            [spell('u'), 0],
            [spell('U'), 0.7],
          ])
        }
      } else if (sound === 'E') {
        const broken: Option = [form === 0 ? 'ाई' : 'आई', 0]
        if (isLast && !first) slots.push([broken, [spell('E'), 0.8]])
        else if (isLast)
          slots.push([
            [spell('E'), 0],
            [broken[0], 0.6],
          ])
        else
          slots.push([
            [spell('E'), 0],
            [form === 0 ? 'ाइ' : 'आइ', 1],
          ])
      } else if (sound === 'O') {
        slots.push([
          [spell('O'), 0],
          [form === 0 ? 'ाऊ' : 'आऊ', isLast ? 0.4 : 1],
        ])
      } else if (sound === 'o') {
        slots.push([
          [spell('o'), 0],
          [spell('0'), 1.3],
        ])
      } else if (sound === 'I' && isVowel(before)) {
        slots.push([['ई', 0]])
      } else {
        slots.push([[spell(sound), 0]])
      }

      // the n at the end: किताबों, जाऊँ
      if (
        sounds[i + 1]?.sound === 'न' &&
        sounds[i + 1].typed !== 'N' &&
        i + 2 === sounds.length
      ) {
        const long = !first
        const signs = lastNasal(sound, long)
        const sign = signs[0]
        const plain = sign[1] === 0 ? 0.5 : sign[1] >= 0.5 ? 0 : 0.4
        const girls = sound === 'A' && /iyaan$/.test(typed)
        slots.push([
          ['न', girls ? 0.4 : plain],
          [sign[0], girls ? 0 : sign[1]],
          ['ण', plain + 0.6],
        ])
        // यहाँ: an a that is sung through the nose is long
        if (sound === 'a') {
          const vowel = slots[slots.length - 2]
          const sung: Option[] = [
            ...vowel.map(([text, cost]): Option => [text + 'न', cost]),
            [
              form === 0 ? 'ाँ' : 'आँ',
              /iya$/.test(typed.slice(0, -1)) ? -0.2 : 1,
            ],
          ]
          slots.splice(-2, 2, sung)
        }
        i++
      }
      continue
    }

    // consonants
    const hasVowelBefore = vowels > 0
    if (i + 1 < sounds.length) {
      const nasal = nasalBefore(sounds, i, hasVowelBefore)
      if (nasal) {
        slots.push(nasal)
        continue
      }
    }
    const options: Option[] = [[sound, 0], ...(OTHER_LETTERS[keys] ?? [])]
    const afterVowel = isVowel(before)
    if (keys === 'd') {
      options.push(
        ...((afterVowel
          ? [
              ['ड़', 0.9],
              ['ड', 1.4],
            ]
          : [['ड', 1.2]]) as Option[])
      )
    } else if (keys === 'r' && afterVowel) {
      options.push(['ड़', 1.6])
    } else if (keys === 'D' && afterVowel) {
      options.push(['ड़', 0.3])
    } else if ((keys === 'Dh' || keys === 'dh') && afterVowel) {
      options.push(['ढ़', keys === 'Dh' ? 0.3 : 1.2])
    } else if (keys === 'R' && i === 0) {
      options.unshift(['र', -0.1])
    } else if (i === 0 && /^[TDNS]$/.test(keys)) {
      // a capital may only be the start of a name
      options.push([
        { T: 'त', D: 'द', N: 'न', S: 'स' }[keys] as string,
        keys === 'N' ? -0.1 : 0.5,
      ])
    }
    // राष्ट्र, कृष्ण
    if (keys === 'sh' && next !== undefined && 'तथटठनणक'.includes(next)) {
      const following = sounds[i + 1]
      if (next !== 'क') {
        options.unshift(['ष', -0.1])
        const pair = { त: 'ट', थ: 'ठ', न: 'ण' }[next]
        if (pair) following.sound = pair
      }
    }
    slots.push(options)

    if (!isConsonant(next)) continue

    if (sound === 'ज' && next === 'ञ') {
      slots.pop()
      slots.push([['ज्ञ', 0], keys === 'gy' ? ['ग्य', 0.5] : ['ज्न', 0.9]])
      sounds[i + 1].typed = ''
      i++
      if (isConsonant(sounds[i + 1]?.sound))
        slots.push([
          ['', 0],
          [HALANT, 0.3],
        ])
      continue
    }

    // the vowel of कृपा and the letters of क्रिया are both typed "ri"
    const afterR = sounds[i + 2]?.sound
    if (next === 'र' && sounds[i + 1].typed === 'r' && afterR === 'i') {
      const closed =
        isConsonant(sounds[i + 3]?.sound) && sounds[i + 3].sound !== 'य'
      const likely =
        closed && (/[कगमवदहधसथन]/.test(sound) || sounds[i + 3].sound === 'थ')
      slots.push([
        ['ृ', likely ? 0 : closed ? 0.5 : 0.7],
        ['्रि', likely ? 0.3 : i + 3 === sounds.length ? 0.1 : 0],
        ['्री', i + 3 === sounds.length ? 0 : 0.7],
      ])
      vowels++
      i += 2
      continue
    }
    const { half, full } = joint(sounds, i, hasVowelBefore)
    slots.push([
      [HALANT, half],
      ['', full],
    ])
  }
  return slots
}

// जाए, which many people type as jaye
const withoutGlide = (typed: string) =>
  typed.replace(/([aiou])ye(n?)$/, '$1e$2')
// पहले is said, and typed, as pehle
const withoutShade = (typed: string) =>
  typed.replace(/eh(?=[^aeiouAIUEO])/g, 'ah')

/** The spellings that the rules give, the likeliest first */
export function byRules(typed: string, most = 8): Option[] {
  if (typed.length > 80) return []
  typed = withoutShade(typed)
  const plain = withoutGlide(typed)
  const results = new Map<string, number>()
  const inputs: [string, number][] =
    plain === typed
      ? [[typed, 0]]
      : [
          [plain, 0],
          [typed, 0.4],
        ]
  for (const [input, extra] of inputs) {
    let beam: Option[] = [['', extra]]
    for (const slot of slotsOf(input)) {
      beam = beam
        .flatMap(([text, cost]) =>
          slot.map(([next, more]): Option => [text + next, cost + more])
        )
        .sort((a, b) => a[1] - b[1])
        .slice(0, 24)
    }
    for (const [text, cost] of beam) {
      const word = plainNukta(text)
      if (word && cost < (results.get(word) ?? Infinity))
        results.set(word, cost)
    }
  }
  return [...results].sort((a, b) => a[1] - b[1]).slice(0, most)
}

// ---- the list of words ----

type Word = { word: string; rare: number; sounds: string[] }

const SIGN_NAMES = new Map(
  Object.entries(VOWELS).flatMap(([name, [sign, letter]]) => [
    ...(sign ? [[sign, name] as const] : []),
    [letter, name] as const,
  ])
)

/** The sounds of a word in Devanagari, with the short a that is not written */
export function soundsOf(word: string) {
  const text = [...plainNukta(word)]
  const sounds: string[] = []
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    const name = SIGN_NAMES.get(char)
    if (name) {
      sounds.push(name)
    } else if (char === HALANT) {
      continue
    } else if (isSign(char)) {
      sounds.push(char)
    } else {
      let letter = char
      if (text[i + 1] === '\u093c') letter += text[++i]
      sounds.push(letter)
      const next = text[i + 1]
      const hasSign =
        next !== undefined &&
        SIGN_NAMES.get(next) &&
        VOWELS[SIGN_NAMES.get(next)!][0] === next
      if (next !== HALANT && !hasSign) sounds.push(SCHWA)
    }
  }
  // the last short a is silent, and so is one between two syllables
  const spoken = (sound?: string) => isVowel(sound) || sound === SCHWA
  const count = sounds.filter(spoken).length
  if (count > 1 && sounds.at(-1) === SCHWA) sounds[sounds.length - 1] = SILENT
  for (let i = sounds.length - 3; i > 1; i--) {
    if (
      sounds[i] === SCHWA &&
      isConsonant(sounds[i - 1]) &&
      (spoken(sounds[i - 2]) || isSign(sounds[i - 2])) &&
      isConsonant(sounds[i + 1]) &&
      spoken(sounds[i + 2])
    ) {
      sounds[i] = SILENT
    }
  }
  return sounds
}

// How far a typed sound is from a sound of a word, where they may differ
const NEAR: Record<string, number> = Object.fromEntries(
  `aA.35 Aa.6 iI.2 Ii.5 uU.2 Uu.5 eE.9 Ee.9 oO.9 Oo.9 o0.1 O0.3 A0.5 iR.6 तट.3 टत.9 दड.3 डद.9 दड़.3 डड़.1 रड़.5 ड़ड.2 थठ.3 ठथ.9 धढ.3
  धढ़.3 ढढ़.1 ढध.9 नण.2 णन.3 नं.05 मं.1 णं.1 नँ.1 मँ.3 शष.1 षश.1 सश.7 सष.9 फ़फ.05 फफ़.05 ज़ज.1 जज़.2 क़क.4 कक़.2 चछ.5 छच.6 जझ.9`
    .split(/\s+/)
    .map(entry => {
      const at = entry.indexOf('.')
      return [plainNukta(entry.slice(0, at)), Number(entry.slice(at))]
    })
)

const FAR = 3
/** Further away than this, a word is another word */
const LIMIT = 1.25

const change = (
  typed: string,
  sound: string,
  isEnd: boolean,
  isJoined: boolean
) => {
  if (typed === sound) return 0
  if (sound === SCHWA) return typed === 'a' ? 0 : typed === 'A' ? 0.7 : FAR
  if (sound === SILENT) {
    if (typed !== 'a') return FAR
    return isEnd && isJoined ? 0.1 : isEnd ? 0.7 : 0.3
  }
  if (isEnd && typed + sound === 'aA') return isJoined ? 0.1 : 0.05
  if (isEnd && (typed + sound === 'iI' || typed + sound === 'uU')) return 0.05
  return NEAR[typed + sound] ?? FAR
}

const extra = (typed: string, i: number, sounds: string[]) => {
  if (typed === 'a') return i === sounds.length - 1 ? 0.5 : 0.9
  if (typed === 'य' && isVowel(sounds[i - 1]) && isVowel(sounds[i + 1]))
    return 0.05
  if (typed === sounds[i - 1]) return 0.6
  return FAR
}

const missing = (sounds: string[], j: number) => {
  const sound = sounds[j]
  if (sound === SILENT) return 0
  if (sound === SCHWA) return 0.35
  if (sound === 'ँ' || sound === 'ं') return j >= sounds.length - 2 ? 0.25 : 0.7
  if (sound === 'ः') return 0.3
  if (sound === 'य' && isVowel(sounds[j - 1])) return 0.3
  const pair = sound + (sounds[j + 1] ?? '')
  if (sound === sounds[j + 1] || pair === 'चछ') return 0.4
  return FAR
}

/** How far what was typed is from a word, or Infinity when it is too far */
function distance(
  typed: string[],
  word: string[],
  row: number[],
  limit: number
) {
  const m = word.length
  row[0] = 0
  for (let j = 1; j <= m; j++) row[j] = row[j - 1] + missing(word, j - 1)
  for (let i = 1; i <= typed.length; i++) {
    let diagonal = row[0]
    const more = extra(typed[i - 1], i - 1, typed)
    row[0] += more
    let least = row[0]
    for (let j = 1; j <= m; j++) {
      const up = row[j]
      const isEnd = i === typed.length && j === m
      const value = Math.min(
        diagonal +
          change(
            typed[i - 1],
            word[j - 1],
            isEnd,
            isEnd &&
              (isConsonant(word[j - 3]) ||
                (word[j - 3] === 'I' && word[j - 2] === 'य'))
          ),
        up + more,
        row[j - 1] + missing(word, j - 1)
      )
      diagonal = up
      row[j] = value
      if (value < least) least = value
    }
    if (least > limit) return Infinity
  }
  return row[m] <= limit ? row[m] : Infinity
}

let known: Map<string, Word[]> | null = null

// The first sound in a few groups, so that only some words are compared
const GROUPS = [
  'aAि',
  'iIR',
  'uUoO0',
  'eEय',
  'तटथठ',
  'दडधढ',
  'नण',
  'शषस',
  'जझ',
  'कक़',
  'फपफ़',
  'चछ',
  'वब',
  'रR',
]
const groupOf = (sound: string | undefined) =>
  sound === undefined
    ? ''
    : String(GROUPS.findIndex(group => group.includes(sound[0]))) +
      (GROUPS.some(group => group.includes(sound[0])) ? '' : sound[0])

function wordsLike(first: string | undefined) {
  if (!known) {
    known = new Map()
    for (const [word, rare] of hindiWords()) {
      const sounds = soundsOf(word)
      const group = groupOf(sounds[0])
      const entry = { word: plainNukta(word), rare, sounds }
      const list = known.get(group)
      if (list) list.push(entry)
      else known.set(group, [entry])
    }
  }
  return known.get(groupOf(first)) ?? []
}

/** The typed sounds, and other sounds that the same letters may stand for */
function waysToHear(sounds: string[], typed: string) {
  const ways: [string[], number][] = [[sounds, 0]]
  const also = (
    cost: number,
    swap: (sounds: string[], i: number) => string[] | null,
    width: number
  ) => {
    for (const [way, more] of [...ways]) {
      const other: string[] = []
      for (let i = 0; i < way.length; i++) {
        const swapped = swap(way, i)
        if (!swapped) {
          other.push(way[i])
          continue
        }
        other.push(...swapped)
        i += width - 1
      }
      if (other.join() !== way.join()) ways.push([other, more + cost])
    }
  }
  // बहन is typed as behan
  also(
    0.05,
    (way, i) => (way[i] === 'e' && way[i + 1] === 'ह' && i > 0 ? ['a'] : null),
    1
  )
  // कृषि, ऋषि
  also(
    0.05,
    (way, i) =>
      way[i] === 'र' &&
      way[i + 1] === 'i' &&
      (i === 0 || isConsonant(way[i - 1]))
        ? ['R']
        : null,
    2
  )
  // योग्य, योजना
  if (/gy|jn/.test(typed)) {
    const two = typed.includes('gy') ? ['ग', 'य'] : ['ज', 'न']
    also(
      0.1,
      (way, i) => (way[i] === 'ज' && way[i + 1] === 'ञ' ? two : null),
      2
    )
  }
  // पढ़ाई is typed as padhai, जाऊँ as jaun
  const last = sounds.findLastIndex(sound => sound === 'E' || sound === 'O')
  if (last > 0) {
    const broken =
      sounds[last] === 'E'
        ? ['A', last === sounds.length - 1 ? 'I' : 'i']
        : ['A', 'U']
    const place = sounds.length - last
    also(0.1, (way, i) => (i === way.length - place ? broken : null), 1)
  }
  return ways
}

/** The common words that sound like what was typed, with their distance */
export function byWords(typed: string): Option[] {
  if (typed.length > 80) return []
  const sounds = readSounds(typed).map(item => item.sound)
  if (sounds.includes(HALANT)) return []
  const ways = waysToHear(sounds, typed)
  const row: number[] = []
  const found: Option[] = []
  // the more letters fit, the less a few others matter
  const weight = Math.min(1, 7 / sounds.length)
  for (const [way, more] of ways) {
    for (const { word, rare, sounds: other } of wordsLike(way[0])) {
      if (Math.abs(other.length - way.length) > 5) continue
      const cost = distance(way, other, row, LIMIT / weight) * weight
      if (cost !== Infinity) found.push([word, cost + more + rare * 0.25])
    }
  }
  return found.sort((a, b) => a[1] - b[1]).slice(0, 8)
}

export const MAX_CHOICES = 5
/** What the rules say counts less than a common word */
const RULES_LATER = 1.2

/**
 * The spellings of a typed word, the likeliest first. `chosen` is what this
 * person chose for it before.
 */
export function choicesFor(typed: string, chosen?: string): string[] {
  if (typed.length > 80) return []
  const costs = new Map<string, number>()
  const add = (word: string, cost: number) => {
    const clean = plainNukta(word)
    if (cost < (costs.get(clean) ?? Infinity)) costs.set(clean, cost)
  }
  if (chosen) add(chosen, -9)
  const usual = /[A-Z]/.test(typed.slice(1))
    ? undefined
    : Object.hasOwn(TYPED_AS, typed.toLowerCase())
      ? TYPED_AS[typed.toLowerCase()]
      : undefined
  // a single letter is most often the start of a word
  const start = typed.length === 1 ? RULES_LATER + 0.01 : -2
  usual?.forEach((word, i) => add(word, start + i * 0.1))
  for (const [word, cost] of byWords(typed)) add(word, cost)
  for (const [word, cost] of byRules(typed)) add(word, cost + RULES_LATER)
  return [...costs]
    .sort((a, b) => a[1] - b[1])
    .slice(0, MAX_CHOICES)
    .map(([word]) => word)
}
