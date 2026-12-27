const SIZE = 256
// Base64 must fit under the proxy's 128 KiB JSON limit.
const MAX_BYTES = 90 * 1024

// Cuts the middle square out of a photo and scales it down to a small JPEG.
// Drawing it again also leaves out the camera's data, such as the location.
export async function scalePhoto(file: Blob): Promise<Blob> {
  if (!['image/jpeg', 'image/png'].includes(file.type)) {
    throw new Error('Expected a JPEG or PNG')
  }
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')!
  context.fillStyle = 'white'
  context.fillRect(0, 0, SIZE, SIZE)
  context.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    SIZE,
    SIZE
  )
  image.close()
  for (const quality of [0.85, 0.65, 0.45]) {
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/jpeg', quality)
    )
    if (blob && blob.size <= MAX_BYTES) return blob
  }
  throw new Error('Could not make a small JPEG')
}
