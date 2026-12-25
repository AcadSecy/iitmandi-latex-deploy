const SIZE = 256

// Cuts the middle square out of a photo and scales it down to a small JPEG.
// Drawing it again also leaves out the camera's data, such as the location.
export async function scalePhoto(file: Blob): Promise<Blob> {
  const image = await createImageBitmap(file)
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')!
  // JPEG has no transparency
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
  return await new Promise((resolve, reject) =>
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('no image'))),
      'image/jpeg',
      0.85
    )
  )
}
