import { expect } from 'chai'
import { readPictureInfo, withDensity } from '../../frontend/js/picture-info'

type Entry = [tag: number, type: number, count: number, value: number]

/** EXIF with these entries, and 72/1 at byte 200 */
function exif(entries: Entry[], little = false) {
  const bytes = new Uint8Array(220)
  const view = new DataView(bytes.buffer)
  bytes.set(little ? [0x49, 0x49] : [0x4d, 0x4d])
  view.setUint16(2, 42, little)
  view.setUint32(4, 8, little)
  view.setUint16(8, entries.length, little)
  entries.forEach(([tag, type, count, value], i) => {
    const at = 10 + i * 12
    view.setUint16(at, tag, little)
    view.setUint16(at + 2, type, little)
    view.setUint32(at + 4, count, little)
    if (type === 3) view.setUint16(at + 8, value, little)
    else view.setUint32(at + 8, value, little)
  })
  view.setUint32(200, 72, little)
  view.setUint32(204, 1, little)
  // a list with four entries about the place
  view.setUint16(210, 4, little)
  return bytes
}

const text = (word: string) => [...word].map(ch => ch.charCodeAt(0))
const join = (...parts: (number[] | Uint8Array)[]) =>
  new Uint8Array(parts.flatMap(part => [...part])).buffer
const jpeg = (...segments: [number, number[]][]) =>
  join(
    [0xff, 0xd8],
    ...segments.map(([marker, body]) => [
      0xff,
      marker,
      (body.length + 2) >> 8,
      (body.length + 2) & 255,
      ...body,
    ]),
    [0xff, 0xda, 0, 2, 1, 2, 3, 0xff, 0xd9]
  )
const PHONE: Entry[] = [
  [0x0112, 3, 1, 6],
  [0x011a, 5, 1, 200],
  [0x0128, 3, 1, 2],
  [0x8825, 4, 1, 210],
]

describe('what a picture says about itself', function () {
  for (const little of [false, true]) {
    it(`reads a phone photo (${little ? 'little' : 'big'} end first)`, function () {
      const info = readPictureInfo(
        jpeg([0xe1, [...text('Exif'), 0, 0, ...exif(PHONE, little)]])
      )
      expect(info).to.deep.equal({
        type: 'jpeg',
        orientation: 6,
        hasPlace: true,
        density: 72,
      })
    })
  }

  it('finds no place in a photo without one', function () {
    const info = readPictureInfo(
      jpeg([0xe1, [...text('Exif'), 0, 0, ...exif(PHONE.slice(0, 3))]])
    )
    expect(info.hasPlace).to.equal(false)
  })

  it('reads a WebP picture', function () {
    const data = [...exif(PHONE, true)]
    const info = readPictureInfo(
      join(text('RIFF'), [0, 0, 0, 0], text('WEBP'), text('EXIF'), [
        data.length,
        0,
        0,
        0,
        ...data,
      ])
    )
    expect(info).to.deep.include({
      type: 'webp',
      orientation: 6,
      hasPlace: true,
    })
  })

  it('survives broken files', function () {
    expect(readPictureInfo(new ArrayBuffer(3)).type).to.equal(null)
    expect(readPictureInfo(join(text('<svg></svg>   '))).type).to.equal(null)
    const broken = jpeg([0xe1, [...text('Exif'), 0, 0, ...exif(PHONE)]])
    for (let length = 12; length < broken.byteLength; length += 7) {
      readPictureInfo(broken.slice(0, length))
    }
  })

  const PNG = join(
    [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10],
    [0, 0, 0, 13],
    text('IHDR'),
    new Array(13).fill(1),
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    text('IEND'),
    [0xae, 0x42, 0x60, 0x82]
  )

  it('writes the density into a PNG and reads it again', function () {
    const once = withDensity(PNG, 300)
    expect(readPictureInfo(once).density).to.be.closeTo(300, 0.02)
    const twice = withDensity(once, 150)
    expect(readPictureInfo(twice).density).to.be.closeTo(150, 0.02)
    expect(twice.byteLength).to.equal(once.byteLength)
    // the check sum of this chunk for 300 dpi, from another program
    expect([...new Uint8Array(once).slice(50, 54)]).to.deep.equal([
      0x78, 0xa5, 0x3f, 0x76,
    ])
  })

  it('writes the density into a JPG in place of the old header', function () {
    const header = [...text('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]
    const old = jpeg([0xe0, header], [0xdb, [1, 2, 3]])
    const next = withDensity(old, 150)
    expect(readPictureInfo(next).density).to.equal(150)
    expect(next.byteLength).to.equal(old.byteLength)
    const bare = jpeg([0xdb, [1, 2, 3]])
    expect(readPictureInfo(withDensity(bare, 96)).density).to.equal(96)
  })

  it('leaves truncated JPEG and PNG bytes unchanged instead of throwing', function () {
    const tinyJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff])
    const shortJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const tinyPng = new Uint8Array([0x89, 0x50])
    expect(withDensity(tinyJpeg.buffer, 300)).to.equal(tinyJpeg.buffer)
    expect(withDensity(shortJpeg.buffer, 300)).to.equal(shortJpeg.buffer)
    expect(withDensity(tinyPng.buffer, 300)).to.equal(tinyPng.buffer)
  })

  it('ignores short pHYs chunks and non-finite densities, and clamps huge PNG density', function () {
    const shortPhys = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x70, 0x48,
      0x59, 0x73, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0,
    ])
    expect(readPictureInfo(shortPhys.buffer).density).to.equal(null)
    expect(withDensity(PNG, Infinity)).to.equal(PNG)
    expect(readPictureInfo(withDensity(PNG, 1e10)).density).to.be.above(1e8)
  })
})
