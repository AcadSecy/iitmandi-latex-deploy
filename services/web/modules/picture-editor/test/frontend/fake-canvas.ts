import sinon from 'sinon'

type Matrix = [number, number, number, number, number, number]

/**
 * jsdom has no canvas. This one draws nothing, but keeps where each line and
 * text would be, in pixels, with every turn and change of scale.
 */
export class FakeContext {
  matrix: Matrix = [1, 0, 0, 1, 0, 0]
  stack: Matrix[] = []
  points: { x: number; y: number }[] = []
  words: { text: string; x: number; y: number }[] = []
  images = 0

  constructor(readonly canvas: HTMLCanvasElement) {}

  place(x: number, y: number) {
    const [a, b, c, d, e, f] = this.matrix
    return { x: a * x + c * y + e, y: b * x + d * y + f }
  }

  transform(a: number, b: number, c: number, d: number, e: number, f: number) {
    const [A, B, C, D, E, F] = this.matrix
    this.matrix = [
      A * a + C * b,
      B * a + D * b,
      A * c + C * d,
      B * c + D * d,
      A * e + C * f + E,
      B * e + D * f + F,
    ]
  }

  save() {
    this.stack.push([...this.matrix])
  }

  restore() {
    this.matrix = this.stack.pop() ?? this.matrix
  }

  scale(x: number, y: number) {
    this.transform(x, 0, 0, y, 0, 0)
  }

  translate(x: number, y: number) {
    this.transform(1, 0, 0, 1, x, y)
  }

  rotate(angle: number) {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
    this.transform(cos, sin, -sin, cos, 0, 0)
  }

  drawImage() {
    this.images++
  }

  moveTo(x: number, y: number) {
    this.points.push(this.place(x, y))
  }

  lineTo(x: number, y: number) {
    this.points.push(this.place(x, y))
  }

  rect(x: number, y: number, width: number, height: number) {
    this.points.push(this.place(x, y), this.place(x + width, y + height))
  }

  fillText(text: string, x: number, y: number) {
    this.words.push({ text, ...this.place(x, y) })
  }

  getImageData(_x: number, _y: number, width: number, height: number) {
    return { width, height, data: new Uint8ClampedArray(width * height * 4) }
  }

  putImageData() {}
  fillRect() {}
  strokeText() {}
  beginPath() {}
  closePath() {}
  stroke() {}
  fill() {}
  ellipse() {}
}

/** Puts in the canvas, and pictures of a size that load at once */
export function fakeCanvas(size = { width: 400, height: 300 }) {
  const contexts = new Map<HTMLCanvasElement, FakeContext>()
  const files: { canvas: HTMLCanvasElement; type?: string; words: string[] }[] =
    []
  sinon.stub(HTMLCanvasElement.prototype, 'getContext').callsFake(function (
    this: HTMLCanvasElement
  ) {
    if (!contexts.has(this)) contexts.set(this, new FakeContext(this))
    return contexts.get(this) as never
  } as never)
  sinon.stub(HTMLCanvasElement.prototype, 'toBlob').callsFake(function (
    this: HTMLCanvasElement,
    callback: BlobCallback,
    type?: string
  ) {
    files.push({
      canvas: this,
      type,
      words: contexts.get(this)?.words.map(({ text }) => text) ?? [],
    })
    callback(new Blob([new Uint8Array(64)], { type }))
  })
  class FakeImage {
    naturalWidth = size.width
    naturalHeight = size.height
    onload: (() => void) | null = null
    set src(value: string) {
      if (value) window.setTimeout(() => this.onload?.())
    }
  }
  sinon.stub(window, 'Image').value(FakeImage)
  const original = globalThis.Image
  globalThis.Image = FakeImage as never
  const url = { create: URL.createObjectURL, revoke: URL.revokeObjectURL }
  URL.createObjectURL = () => 'blob:picture'
  URL.revokeObjectURL = () => {}
  // the Blob of jsdom can't be read this way
  const hadRead = 'arrayBuffer' in Blob.prototype
  if (!hadRead) {
    Blob.prototype.arrayBuffer = async function () {
      return new ArrayBuffer(this.size)
    }
  }
  return {
    contexts,
    files,
    restore() {
      globalThis.Image = original
      if (!hadRead) delete (Blob.prototype as Partial<Blob>).arrayBuffer
      URL.createObjectURL = url.create
      URL.revokeObjectURL = url.revoke
      sinon.restore()
    },
  }
}
