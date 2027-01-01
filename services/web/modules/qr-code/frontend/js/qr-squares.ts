export type QrSquares = {
  /** Squares along one side */
  size: number
  /** The black ones, as an SVG path with one unit for a square */
  path: string
}

/** Draws a code as large as the one that the LaTeX package makes */
export async function qrSquares(text: string): Promise<QrSquares> {
  const { create } = await import('qrcode')
  const { modules } = create([{ data: text, mode: 'byte' }], {
    errorCorrectionLevel: 'M',
  })
  const { size, data } = modules
  let path = ''
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let length = 0
      while (column + length < size && data[row * size + column + length]) {
        length++
      }
      if (length > 0) path += `M${column} ${row}h${length}v1h${-length}z`
      column += length
    }
  }
  return { size, path }
}
