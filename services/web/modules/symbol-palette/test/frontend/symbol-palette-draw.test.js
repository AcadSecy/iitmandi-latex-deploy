import { expect } from 'chai'
import sinon from 'sinon'
import {
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import path from 'node:path'
import preprocessing from '../../frontend/recognition/assets/preprocessing.json'
import { rasterizeStrokes } from '../../frontend/recognition/preprocess'

function pointer(
  canvas,
  type,
  pointerId,
  [clientX, clientY],
  pointerType = 'mouse',
  { button = 0, coalesced } = {}
) {
  const eventName = type === 'lostpointercapture' ? type : `pointer${type}`
  const event = createEvent(eventName, canvas, {
    bubbles: true,
    cancelable: true,
  })
  for (const [key, value] of Object.entries({
    pointerId,
    pointerType,
    clientX,
    clientY,
    button,
    ...(coalesced
      ? {
          getCoalescedEvents: () =>
            coalesced.map(([x, y]) => ({ clientX: x, clientY: y })),
        }
      : {}),
  })) {
    Object.defineProperty(event, key, { value })
  }
  fireEvent(canvas, event)
  if (type === 'up' || type === 'cancel' || type === 'lostpointercapture') {
    canvas.captured.delete(pointerId)
  }
}

function withCapture(canvas, { throwOnCapture = false } = {}) {
  const captured = new Set()
  canvas.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    width: 400,
    height: 400,
  })
  return Object.assign(canvas, {
    captured,
    setPointerCapture: id => {
      if (throwOnCapture) {
        const err = new Error('pointer not active')
        err.name = 'NotFoundError'
        throw err
      }
      captured.add(id)
    },
    hasPointerCapture: id => captured.has(id),
    releasePointerCapture: id => captured.delete(id),
  })
}

describe('symbol palette draw', function () {
  let recognize
  let SymbolPaletteDraw
  let hookPath
  let originalHook
  let originalOffscreenCanvas

  beforeEach(function () {
    recognize = sinon.stub().resolves([])
    hookPath = path.resolve(
      __dirname,
      '../../frontend/hooks/use-symbol-recognition.js'
    )
    originalHook = require.cache[hookPath]
    require.cache[hookPath] = {
      id: hookPath,
      filename: hookPath,
      loaded: true,
      exports: {
        __esModule: true,
        default: () => ({
          status: 'ready',
          recognize,
          retry: () => {},
        }),
      },
    }
    const drawPath = path.resolve(
      __dirname,
      '../../frontend/components/symbol-palette-draw.js'
    )
    delete require.cache[drawPath]
    SymbolPaletteDraw = require(drawPath).default

    sinon.stub(HTMLCanvasElement.prototype, 'getContext').returns({
      clearRect() {},
      beginPath() {},
      arc() {},
      fill() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
    })
    originalOffscreenCanvas = globalThis.OffscreenCanvas
  })

  afterEach(function () {
    if (originalHook) require.cache[hookPath] = originalHook
    else delete require.cache[hookPath]
    globalThis.OffscreenCanvas = originalOffscreenCanvas
    sinon.restore()
  })

  it('lets a pen take over from a resting touch without keeping the palm dot', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [200, 200], 'touch')
    pointer(canvas, 'down', 2, [10, 10], 'pen')
    pointer(canvas, 'move', 2, [30, 30], 'pen')
    pointer(canvas, 'up', 1, [200, 200], 'touch')
    pointer(canvas, 'up', 2, [30, 30], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [
        [10, 10],
        [30, 30],
      ],
    ])
  })

  it('does not let a second pen steal from an active pen', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [10, 10], 'pen')
    pointer(canvas, 'down', 2, [90, 90], 'pen')
    pointer(canvas, 'move', 1, [20, 20], 'pen')
    pointer(canvas, 'up', 2, [90, 90], 'pen')
    pointer(canvas, 'up', 1, [20, 20], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [
        [10, 10],
        [20, 20],
      ],
    ])
  })

  it('recovers after a pointer whose end was never reported', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [150, 150], 'touch')
    canvas.captured.clear()
    pointer(canvas, 'down', 2, [10, 10], 'touch')
    pointer(canvas, 'up', 2, [20, 20], 'touch')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    // Losing capture without pointerup keeps existing ink and allows the next stroke
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [[150, 150]],
      [
        [10, 10],
        [20, 20],
      ],
    ])
  })

  it('does not lock up if setPointerCapture throws NotFoundError', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i), {
      throwOnCapture: true,
    })
    const onError = event => event.preventDefault()
    window.addEventListener('error', onError)
    try {
      pointer(canvas, 'down', 1, [10, 10], 'pen')
    } finally {
      window.removeEventListener('error', onError)
    }
    canvas.setPointerCapture = id => canvas.captured.add(id)
    pointer(canvas, 'down', 2, [20, 20], 'pen')
    pointer(canvas, 'up', 2, [40, 20], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [
        [20, 20],
        [40, 20],
      ],
    ])
  })

  it('discards a cancelled stroke instead of recognizing it', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [10, 10], 'touch')
    pointer(canvas, 'move', 1, [40, 40], 'touch')
    pointer(canvas, 'cancel', 1, [40, 40], 'touch')
    expect(recognize).not.to.have.been.called
    expect(screen.getByRole('button', { name: /clear/i }).disabled).to.equal(
      true
    )
  })

  it('drops duplicate consecutive points from coalesced moves', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [50, 50], 'touch')
    pointer(canvas, 'move', 1, [50, 50], 'touch', {
      coalesced: [
        [50, 50],
        [50, 50],
      ],
    })
    pointer(canvas, 'up', 1, [50, 50], 'touch')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([[[50, 50]]])
  })

  it('rasterizes a dot made of identical points with arc instead of a zero-length butt stroke', function () {
    const calls = []
    globalThis.OffscreenCanvas = class {
      constructor(width, height) {
        this.width = width
        this.height = height
      }
      getContext() {
        return {
          fillRect() {},
          beginPath() {},
          arc: (...args) => calls.push(['arc', args]),
          fill: () => calls.push(['fill']),
          moveTo: (...args) => calls.push(['moveTo', args]),
          lineTo: (...args) => calls.push(['lineTo', args]),
          stroke: () => calls.push(['stroke']),
          drawImage() {},
          getImageData: (_, __, w, h) => ({
            data: new Uint8ClampedArray(w * h * 4),
          }),
        }
      }
    }
    rasterizeStrokes(
      [
        [
          [50, 50],
          [50, 50],
        ],
      ],
      preprocessing
    )
    expect(calls.map(([name]) => name)).to.deep.equal(['arc', 'fill'])
  })

  it('does not double or lose a stroke when lostpointercapture follows pointerup or takeover', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [200, 200], 'touch')
    pointer(canvas, 'down', 2, [10, 10], 'pen')
    pointer(canvas, 'lostpointercapture', 1, [0, 0], 'touch')
    pointer(canvas, 'move', 2, [30, 30], 'pen')
    pointer(canvas, 'up', 2, [30, 30], 'pen')
    pointer(canvas, 'lostpointercapture', 2, [0, 0], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [
        [10, 10],
        [30, 30],
      ],
    ])
  })

  it('ignores non-primary mouse buttons and handles an empty coalesced list', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [5, 5], 'mouse', { button: 2 })
    pointer(canvas, 'up', 1, [15, 15], 'mouse', { button: 2 })
    pointer(canvas, 'down', 1, [10, 10], 'pen')
    pointer(canvas, 'move', 1, [25, 25], 'pen', { coalesced: [] })
    pointer(canvas, 'up', 1, [25, 25], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    expect(recognize.firstCall.args[0]).to.deep.equal([
      [
        [10, 10],
        [25, 25],
      ],
    ])
  })

  it('keeps an earlier finished stroke when a later stroke is cancelled', async function () {
    render(<SymbolPaletteDraw handleSelect={() => {}} />)
    const canvas = withCapture(screen.getByLabelText(/Draw a symbol/i))
    pointer(canvas, 'down', 1, [10, 10], 'pen')
    pointer(canvas, 'up', 1, [20, 20], 'pen')
    await waitFor(() => expect(recognize).to.have.been.calledOnce)
    pointer(canvas, 'down', 2, [150, 150], 'touch')
    pointer(canvas, 'move', 2, [160, 160], 'touch')
    pointer(canvas, 'cancel', 2, [160, 160], 'touch')
    await waitFor(() => expect(recognize).to.have.been.calledTwice)
    expect(recognize.secondCall.args[0]).to.deep.equal([
      [
        [10, 10],
        [20, 20],
      ],
    ])
  })
})
