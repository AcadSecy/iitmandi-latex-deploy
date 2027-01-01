export type KindId =
  | 'theorem'
  | 'lemma'
  | 'corollary'
  | 'proposition'
  | 'definition'
  | 'example'
  | 'remark'
  | 'proof'
  | 'definition-box'
  | 'warning-box'
  | 'tip-box'
  | 'result-box'
  | 'question-box'

/** Printed with a number in the style of a mathematics book */
export type Statement = {
  id: KindId
  family: 'statement'
  /** The word that is printed */
  word: string
  /** The environment that is made when the project has none */
  env: string
  /** Other names that people give to it */
  aliases: RegExp
  style: 'plain' | 'definition' | 'remark' | 'proof'
  label: string
}

/** A coloured box of tcolorbox */
export type ColourBox = {
  id: KindId
  family: 'colour'
  word: string
  env: string
  /** The colour of the frame and the one behind the text, for xcolor */
  frame: string
  back: string
  /** The same for the picture, as [red, green, blue] */
  frameRgb: [number, number, number]
  backRgb: [number, number, number]
  /** The block of beamer that is used on slides */
  block: 'block' | 'alertblock' | 'exampleblock'
}

export type BoxKind = Statement | ColourBox

export const STATEMENTS: Statement[] = [
  {
    id: 'theorem',
    family: 'statement',
    word: 'Theorem',
    env: 'theorem',
    aliases: /^(?:thm|theo|theorem|satz)$/i,
    style: 'plain',
    label: 'thm',
  },
  {
    id: 'lemma',
    family: 'statement',
    word: 'Lemma',
    env: 'lemma',
    aliases: /^(?:lem|lemma|lemm)$/i,
    style: 'plain',
    label: 'lem',
  },
  {
    id: 'corollary',
    family: 'statement',
    word: 'Corollary',
    env: 'corollary',
    aliases: /^(?:cor|coro|corol|corollary)$/i,
    style: 'plain',
    label: 'cor',
  },
  {
    id: 'proposition',
    family: 'statement',
    word: 'Proposition',
    env: 'proposition',
    aliases: /^(?:prop|propo|proposition)$/i,
    style: 'plain',
    label: 'prop',
  },
  {
    id: 'definition',
    family: 'statement',
    word: 'Definition',
    env: 'definition',
    aliases: /^(?:def|defn|defi|dfn|definition)$/i,
    style: 'definition',
    label: 'def',
  },
  {
    id: 'example',
    family: 'statement',
    word: 'Example',
    env: 'example',
    aliases: /^(?:ex|exa|exm|exmp|eg|example)$/i,
    style: 'definition',
    label: 'ex',
  },
  {
    id: 'remark',
    family: 'statement',
    word: 'Remark',
    env: 'remark',
    aliases: /^(?:rem|rmk|remark)$/i,
    style: 'remark',
    label: 'rem',
  },
  {
    id: 'proof',
    family: 'statement',
    word: 'Proof',
    env: 'proof',
    aliases: /^proof$/i,
    style: 'proof',
    label: '',
  },
]

const mix = (
  [r, g, b]: [number, number, number],
  share: number,
  other: number
): [number, number, number] => [
  Math.round(r * share + other * (1 - share)),
  Math.round(g * share + other * (1 - share)),
  Math.round(b * share + other * (1 - share)),
]

const colour = (
  id: KindId,
  word: string,
  env: string,
  name: string,
  rgb: [number, number, number],
  dark: number,
  block: ColourBox['block']
): ColourBox => ({
  id,
  family: 'colour',
  word,
  env,
  frame: `${name}!${dark}!black`,
  back: `${name}!5`,
  frameRgb: mix(rgb, dark / 100, 0),
  backRgb: mix(rgb, 0.05, 255),
  block,
})

// The values of the colours in xcolor
export const COLOUR_BOXES: ColourBox[] = [
  colour(
    'definition-box',
    'Definition',
    'definitionbox',
    'blue',
    [0, 0, 255],
    60,
    'block'
  ),
  colour(
    'warning-box',
    'Warning',
    'warningbox',
    'red',
    [255, 0, 0],
    70,
    'alertblock'
  ),
  colour('tip-box', 'Tip', 'tipbox', 'green', [0, 255, 0], 45, 'exampleblock'),
  colour(
    'result-box',
    'Key result',
    'resultbox',
    'orange',
    [255, 128, 0],
    80,
    'alertblock'
  ),
  colour(
    'question-box',
    'Question',
    'questionbox',
    'violet',
    [128, 0, 128],
    85,
    'block'
  ),
]

export const KINDS: BoxKind[] = [...STATEMENTS, ...COLOUR_BOXES]

export const kindOf = (id: KindId) => KINDS.find(kind => kind.id === id)!
