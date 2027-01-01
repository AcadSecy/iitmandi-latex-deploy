export const COLOURS = [
  'blue',
  'teal',
  'green',
  'orange',
  'red',
  'violet',
  'gray',
] as const
export type Colour = (typeof COLOURS)[number]

type Rgb = [number, number, number]
/** What xcolor calls a colour, and what that is */
const BASE: Record<Colour, { name: string; rgb: Rgb }> = {
  blue: { name: 'blue!60!cyan', rgb: [0, 0.4, 1] },
  teal: { name: 'teal', rgb: [0, 0.5, 0.5] },
  green: { name: 'green!50!black', rgb: [0, 0.5, 0] },
  orange: { name: 'orange', rgb: [1, 0.5, 0] },
  red: { name: 'red!80!black', rgb: [0.8, 0, 0] },
  violet: { name: 'violet', rgb: [0.5, 0, 0.5] },
  gray: { name: 'gray', rgb: [0.5, 0.5, 0.5] },
}
/** How much of a colour is left; light ones so that the text stays easy to read */
const SHARES = { head: 18, stripe: 9, dark: 65 } as const
export type Shade = keyof typeof SHARES

/** A colour for LaTeX, such as teal!18 */
export const latexColour = (colour: Colour, shade: Shade) =>
  `${BASE[colour].name}!${SHARES[shade]}${shade === 'dark' ? '!black' : ''}`

/** The same colour for the picture on the screen */
export function screenColour(colour: Colour, shade: Shade) {
  const share = SHARES[shade] / 100
  const other = shade === 'dark' ? 0 : 1
  const parts = BASE[colour].rgb.map(part =>
    Math.round((part * share + other * (1 - share)) * 255)
  )
  return `rgb(${parts.join(', ')})`
}
