// Colours that people with any kind of colour vision can tell apart, and that
// become different greys when the page is printed without colour

export const COLOURS = {
  chartblue: [27, 79, 140],
  chartorange: [230, 159, 0],
  chartgreen: [18, 144, 122],
  chartyellow: [242, 220, 93],
  chartred: [196, 68, 28],
  chartsky: [109, 182, 232],
  chartpurple: [142, 74, 134],
  chartgrey: [184, 184, 184],
  black: [0, 0, 0],
} as const
export type Colour = keyof typeof COLOURS

/** For lines, the ones that are dark enough on white */
export const LINE_COLOURS: Colour[] = [
  'chartblue',
  'chartred',
  'chartgreen',
  'chartorange',
  'chartpurple',
  'black',
]

export type Palette = 'colours' | 'blues' | 'greys'
export const PALETTES: Palette[] = ['colours', 'blues', 'greys']

/** The patterns of TikZ, in an order in which neighbours differ much */
export const PATTERNS = [
  'north east lines',
  'dots',
  'horizontal lines',
  'crosshatch',
  'north west lines',
  'grid',
  'vertical lines',
  'crosshatch dots',
] as const
export type Pattern = (typeof PATTERNS)[number]

export type Fill = {
  colour: Colour
  /** How strong the colour is on white, in percent */
  strength: number
  pattern: Pattern | null
}

export const MAX_FILLS = 8

const FILLS: Record<Palette, [Colour, number][]> = {
  colours: [
    ['chartblue', 100],
    ['chartorange', 100],
    ['chartgreen', 100],
    ['chartyellow', 100],
    ['chartred', 100],
    ['chartsky', 100],
    ['chartpurple', 100],
    ['chartgrey', 100],
  ],
  blues: [100, 45, 75, 20, 90, 32, 60, 10].map(strength => [
    'chartblue',
    strength,
  ]),
  greys: [75, 25, 50, 10, 65, 35, 85, 18].map(strength => ['black', strength]),
}

/**
 * The look of the bars, slices or boxes of one kind. Light ones leave text on
 * them readable.
 */
export function fillOf(
  at: number,
  palette: Palette,
  hasPatterns: boolean,
  isLight: boolean
): Fill {
  const [colour, strength] = FILLS[palette][at % MAX_FILLS]
  if (hasPatterns) {
    return {
      // the lines of a pattern need a dark colour
      colour: palette === 'colours' ? colour : FILLS[palette][0][0],
      strength: 20,
      pattern: PATTERNS[at % PATTERNS.length],
    }
  }
  return {
    colour,
    strength: isLight ? Math.round(strength * 0.6) : strength,
    pattern: null,
  }
}

const hex = (parts: readonly number[]) =>
  `#${parts.map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`

export const cssColour = (colour: Colour, strength = 100) =>
  hex(COLOURS[colour].map(part => 255 - ((255 - part) * strength) / 100))

/** The colour as it stands in the code, such as chartblue!60 */
export const colourCode = (colour: Colour, strength = 100) =>
  strength === 100 ? colour : `${colour}!${strength}`

export const fillCode = ({ colour, strength, pattern }: Fill) =>
  `fill=${colourCode(colour, strength)}` +
  (pattern ? `, postaction={pattern=${pattern}, pattern color=${colour}}` : '')
