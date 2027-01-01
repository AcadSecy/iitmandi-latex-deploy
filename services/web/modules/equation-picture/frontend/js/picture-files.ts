/** No side of a picture is longer: some browsers stop at 8192 */
export const MAX_SIDE = 8000
const MAX_PIXELS = 40_000_000

/** How much smaller a picture of this size must be drawn; mostly 1 */
export const fitting = (width: number, height: number) =>
  Math.min(
    1,
    MAX_SIDE / width,
    MAX_SIDE / height,
    Math.sqrt(MAX_PIXELS / (width * height))
  )

/** The PNG of an SVG file that stands alone */
export async function pngOf(
  svg: string,
  width: number,
  height: number
): Promise<Blob> {
  const address = URL.createObjectURL(
    new Blob([svg], { type: 'image/svg+xml' })
  )
  try {
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('the SVG could not be drawn'))
      image.src = address
    })
    const scale = fitting(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('no canvas')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        blob => (blob ? resolve(blob) : reject(new Error('no PNG'))),
        'image/png'
      )
    )
  } finally {
    URL.revokeObjectURL(address)
  }
}

export type CopyTrouble = 'insecure' | 'unsupported' | 'refused'

/** Why this browser can't put a picture on the clipboard, or null if it can */
export function copyTrouble(): CopyTrouble | null {
  if (window.isSecureContext === false) return 'insecure'
  if (
    typeof ClipboardItem === 'undefined' ||
    !navigator.clipboard?.write ||
    ClipboardItem.supports?.('image/png') === false
  ) {
    return 'unsupported'
  }
  return null
}

/**
 * Puts the picture on the clipboard. Call it right in the click: Safari wants
 * the promise there, and an older browser the finished picture.
 */
export async function copyPicture(picture: Promise<Blob>) {
  let item: ClipboardItem
  try {
    item = new ClipboardItem({ 'image/png': picture })
  } catch {
    item = new ClipboardItem({ 'image/png': await picture })
  }
  await navigator.clipboard.write([item])
}

export function download(blob: Blob, name: string) {
  const address = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = address
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  // the browser reads the file after the click
  window.setTimeout(() => URL.revokeObjectURL(address), 60_000)
}
