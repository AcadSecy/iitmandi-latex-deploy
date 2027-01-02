import localStorage from '@/infrastructure/local-storage'

export type Size = 'small' | 'medium' | 'large'

/** The height of the letters, in pixels */
export const SIZES: Record<Size, number> = { small: 32, medium: 64, large: 128 }

export type Choice = {
  size: Size
  /** As #rrggbb */
  colour: string
  isTransparent: boolean
}

const KEY = 'equation-picture'
export const DEFAULT_CHOICE: Choice = {
  size: 'medium',
  colour: '#000000',
  isTransparent: true,
}

/** What was chosen the last time in this browser */
export function rememberedChoice(): Choice {
  const stored = localStorage.getItem(KEY)
  return {
    size:
      typeof stored?.size === 'string' && Object.hasOwn(SIZES, stored.size)
        ? (stored.size as Size)
        : DEFAULT_CHOICE.size,
    colour:
      typeof stored?.colour === 'string' && /^#[\da-f]{6}$/i.test(stored.colour)
        ? stored.colour
        : DEFAULT_CHOICE.colour,
    isTransparent: stored?.isTransparent !== false,
  }
}

export function rememberChoice(choice: Choice) {
  localStorage.setItem(KEY, choice)
}

/** How light a colour looks, from 0 to 1 */
export function lightness(colour: string) {
  const [r, g, b] = [1, 3, 5].map(
    i => (parseInt(colour.slice(i, i + 2), 16) / 255) ** 2.2
  )
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
