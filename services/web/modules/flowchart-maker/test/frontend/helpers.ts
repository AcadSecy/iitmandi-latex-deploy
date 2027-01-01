import { Arrow, Chart, Shape } from '../../frontend/js/chart'
import en from '../../../../locales/en.json'

/** Texts as people see them, without setting up the translations */
export const english = (key: string) => (en as Record<string, string>)[key]

export const shape = (id: string, change: Partial<Shape> = {}): Shape => ({
  id,
  kind: 'process',
  x: 0,
  y: 0,
  label: id,
  colour: 'blue',
  width: 'normal',
  ...change,
})

export const arrow = (
  from: string,
  to: string,
  change: Partial<Arrow> = {}
): Arrow => ({
  id: `${from}>${to}`,
  from,
  to,
  label: '',
  straight: false,
  dashed: false,
  fromSide: null,
  toSide: null,
  ...change,
})

export const chart = (shapes: Shape[], arrows: Arrow[] = []): Chart => ({
  shapes,
  arrows,
})

export const PAGE = { width: 12, height: 17.5, share: 0.9 }
