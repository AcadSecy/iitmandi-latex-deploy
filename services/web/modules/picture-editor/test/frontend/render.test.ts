import { expect } from 'chai'
import { WHOLE } from '../../frontend/js/geometry'
import { Mark, markAt } from '../../frontend/js/marks'
import { NO_LIGHT } from '../../frontend/js/pixels'
import {
  Edit,
  makeFile,
  newCanvas,
  openPicture,
  PictureError,
  placeIn,
  resultSize,
} from '../../frontend/js/render'
import { editedName } from '../../frontend/js/save-picture'
import { fakeCanvas } from './fake-canvas'

const mark = (more: Partial<Mark>): Mark => ({
  id: 1,
  kind: 'arrow',
  a: { x: 0.25, y: 0.5 },
  b: { x: 0.5, y: 0.5 },
  text: '',
  colour: 'red',
  size: 'medium',
  ...more,
})
const edit = (more: Partial<Edit> = {}): Edit => ({
  quarter: 0,
  tilt: 0,
  crop: WHOLE,
  ...NO_LIGHT,
  marks: [],
  longest: null,
  format: 'jpg',
  ...more,
})

describe('making the new picture', function () {
  let canvas: ReturnType<typeof fakeCanvas>
  beforeEach(function () {
    canvas = fakeCanvas()
  })
  afterEach(function () {
    canvas.restore()
  })

  const made = async (change: Partial<Edit>) => {
    const source = newCanvas({ width: 400, height: 300 })
    const { size } = await makeFile(source, edit(change))
    const last = canvas.files[canvas.files.length - 1]
    return { size, context: canvas.contexts.get(last.canvas)!, file: last }
  }

  it('puts the tip of an arrow where it was drawn', async function () {
    const { context, size } = await made({ marks: [mark({})], longest: 200 })
    expect(size).to.deep.equal({ width: 200, height: 150 })
    expect(context.points[0].x).to.be.closeTo(100, 1e-6)
    expect(context.points[0].y).to.be.closeTo(75, 1e-6)
  })

  it('moves the marks with the picture when it is cropped and turned', async function () {
    const crop = { x: 0.25, y: 0.5, width: 0.5, height: 0.25 }
    const turned = await made({
      marks: [mark({ b: { x: 0, y: 0 } })],
      quarter: 1,
    })
    expect(turned.size).to.deep.equal({ width: 300, height: 400 })
    expect(turned.context.points[0].x).to.be.closeTo(300, 1e-6)
    expect(turned.context.points[0].y).to.be.closeTo(0, 1e-6)
    const cropped = await made({
      marks: [mark({ kind: 'text', text: 'Valve', a: { x: 0.5, y: 0.625 } })],
      crop,
      page: true,
    })
    expect(cropped.size).to.deep.equal({ width: 200, height: 75 })
    const [word] = cropped.context.words
    expect(word.text).to.equal('Valve')
    expect(word.x).to.be.closeTo(100, 1e-6)
    expect(word.y).to.be.closeTo(37.5, 1e-6)
  })

  it('writes the type that was chosen', async function () {
    expect((await made({ format: 'png' })).file.type).to.equal('image/png')
    expect((await made({})).file.type).to.equal('image/jpeg')
  })

  it('never makes a picture larger than it is', function () {
    expect(
      resultSize({ width: 400, height: 300 }, edit({ longest: 2000 }))
    ).to.deep.equal({ width: 400, height: 300 })
  })

  it('finds a mark again under the pointer', function () {
    const size = { width: 400, height: 300 }
    const place = placeIn(size, edit(), WHOLE, size)
    const marks = [
      mark({}),
      mark({ id: 2, kind: 'circle', a: { x: 0, y: 0 }, b: { x: 0.5, y: 0.5 } }),
    ]
    const at = (x: number, y: number) =>
      markAt({ x, y }, marks, place, 4, 6)?.id
    expect(at(150, 152)).to.equal(1)
    expect(at(100, 2)).to.equal(2)
    expect(at(100, 75)).to.equal(undefined)
  })
})

describe('opening a picture', function () {
  it('works on a smaller copy of a 48 megapixel photo', async function () {
    const canvas = fakeCanvas({ width: 8064, height: 6048 })
    const { source, size } = await openPicture(new Blob(['x']))
    canvas.restore()
    expect(size).to.deep.equal({ width: 8064, height: 6048 })
    expect(source.width * source.height).to.be.below(12.1e6)
  })

  it('refuses a picture that no browser can hold', async function () {
    const canvas = fakeCanvas({ width: 30000, height: 30000 })
    const error = await openPicture(new Blob(['x'])).catch(error => error)
    canvas.restore()
    expect(error).to.be.instanceOf(PictureError)
    expect(error.code).to.equal('too-large')
  })
})

describe('the name of the new picture', function () {
  it('is beside the old one and free', function () {
    expect(editedName('pump.JPG', 'jpg', [])).to.equal('pump-edited.jpg')
    expect(
      editedName('pump.png', 'png', ['Pump-Edited.png', 'pump-edited-2.png'])
    ).to.equal('pump-edited-3.png')
  })

  it('does not grow with every change, and works in LaTeX', function () {
    expect(editedName('pump-edited-2.jpg', 'jpg', [])).to.equal(
      'pump-edited.jpg'
    )
    expect(editedName('IMG 20% #3.webp', 'jpg', [])).to.equal(
      'IMG-20-3-edited.jpg'
    )
    expect(editedName('%.png', 'png', [])).to.equal('picture-edited.png')
  })
})
