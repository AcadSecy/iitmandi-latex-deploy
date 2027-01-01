// What happens to the colours of a picture

export type Light = {
  /** From -100 to 100 */
  brightness: number
  contrast: number
  grey: boolean
  /** Whitens the paper of a photographed page */
  page: boolean
}

export const NO_LIGHT: Light = {
  brightness: 0,
  contrast: 0,
  grey: false,
  page: false,
}

export const changesLight = ({ brightness, contrast, grey, page }: Light) =>
  brightness !== 0 || contrast !== 0 || grey || page

/** What each of the 256 steps of a colour becomes */
export function lightTable({
  brightness,
  contrast,
}: Pick<Light, 'brightness' | 'contrast'>) {
  const table = new Uint8ClampedArray(256)
  // a curve that keeps black black and white white
  const power = Math.pow(2, -brightness / 60)
  const slope =
    contrast >= 0 ? 1 + (contrast / 100) * 2 : 1 + (contrast / 100) * 0.85
  for (let i = 0; i < 256; i++) {
    const value = Math.pow(i / 255, power)
    table[i] = Math.round(((value - 0.5) * slope + 0.5) * 255)
  }
  return table
}

/** How many pixels a field is wide in which the paper counts as even */
export const fieldSize = (longest: number) =>
  Math.max(8, Math.round(longest / 48))

/**
 * How bright the paper is in each field of a page: nearly the lightest pixels
 * there, because ink is darker. Fields without paper, such as a dark drawing,
 * take it from those around them.
 */
export function paperLight(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  field: number
) {
  const columns = Math.ceil(width / field)
  const rows = Math.ceil(height / field)
  const count = columns * rows
  let paper = new Float32Array(count * 3)
  const step = Math.max(1, Math.floor(field / 12))
  const histogram = new Uint16Array(256)
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      for (let channel = 0; channel < 3; channel++) {
        histogram.fill(0)
        let total = 0
        const bottom = Math.min(height, (row + 1) * field)
        const right = Math.min(width, (column + 1) * field)
        for (let y = row * field; y < bottom; y += step) {
          for (let x = column * field; x < right; x += step) {
            histogram[data[(y * width + x) * 4 + channel]]++
            total++
          }
        }
        let left = total * 0.15
        let value = 255
        while (value > 0 && (left -= histogram[value]) > 0) value--
        paper[(row * columns + column) * 3 + channel] = Math.max(8, value)
      }
    }
  }

  const around = (
    reach: number,
    combine: (values: number[]) => number,
    from: Float32Array
  ) => {
    const result = new Float32Array(from.length)
    const values: number[] = []
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        for (let channel = 0; channel < 3; channel++) {
          values.length = 0
          for (let y = row - reach; y <= row + reach; y++) {
            if (y < 0 || y >= rows) continue
            for (let x = column - reach; x <= column + reach; x++) {
              if (x < 0 || x >= columns) continue
              values.push(from[(y * columns + x) * 3 + channel])
            }
          }
          result[(row * columns + column) * 3 + channel] = combine(values)
        }
      }
    }
    return result
  }
  const most = (values: number[]) => Math.max(...values)
  const mean = (values: number[]) =>
    values.reduce((sum, value) => sum + value, 0) / values.length
  // a shadow is never half as dark as the paper just beside it, ink is
  const bright = around(3, most, paper)
  paper = paper.map((value, i) =>
    value < bright[i] * 0.55 ? bright[i] * 0.8 : value
  )
  paper = around(1, most, paper)
  paper = around(1, mean, paper)
  paper = around(1, mean, paper)
  return { paper, columns, rows, field }
}

/** Makes the paper of a photographed page white everywhere, and ink darker */
function whiten(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  field: number
) {
  const { paper, columns, rows } = paperLight(data, width, height, field)
  // ink on paper: what is nearly paper becomes white, the rest gets darker
  const ink = new Uint8ClampedArray(1025)
  for (let i = 0; i <= 1024; i++) {
    const value = Math.min(1, Math.max(0, (i / 1024 - 0.12) / 0.78))
    ink[i] = Math.round(value * value * (3 - 2 * value) * 255)
  }
  const middle = (position: number, last: number) => {
    const place = Math.min(last, Math.max(0, (position + 0.5) / field - 0.5))
    const low = Math.min(Math.floor(place), Math.max(0, last - 1))
    return { low, high: Math.min(last, low + 1), part: place - low }
  }
  const across = Array.from({ length: width }, (_, x) => middle(x, columns - 1))
  const line = new Float32Array(columns * 3)
  for (let y = 0; y < height; y++) {
    const { low, high, part } = middle(y, rows - 1)
    for (let i = 0; i < line.length; i++) {
      const above = paper[low * columns * 3 + i]
      line[i] = above + (paper[high * columns * 3 + i] - above) * part
    }
    for (let x = 0; x < width; x++) {
      const place = across[x]
      const at = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel++) {
        const left = line[place.low * 3 + channel]
        const white =
          left + (line[place.high * 3 + channel] - left) * place.part
        const value = (data[at + channel] / white) * 1024
        data[at + channel] = ink[value >= 1024 ? 1024 : value | 0]
      }
    }
  }
}

/** Changes the colours in place */
export function applyLight(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  light: Light,
  field: number
) {
  if (light.page) whiten(data, width, height, field)
  const { grey, brightness, contrast } = light
  if (!grey && brightness === 0 && contrast === 0) return
  const table = lightTable(light)
  for (let i = 0; i < data.length; i += 4) {
    if (grey) {
      const value = Math.round(
        0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]
      )
      data[i] = data[i + 1] = data[i + 2] = table[value]
    } else {
      data[i] = table[data[i]]
      data[i + 1] = table[data[i + 1]]
      data[i + 2] = table[data[i + 2]]
    }
  }
}
