import { type Context, type ReactNode } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { ProjectContext } from '@/shared/context/project-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import HandwritingController, {
  OPEN_HANDWRITING_EVENT,
} from '../../frontend/js/components/handwriting-controller'
import HandwritingToolbarButton from '../../frontend/js/components/handwriting-toolbar-button'
import PhotoArea from '../../frontend/js/components/photo-area'

const RECOGNIZE = '/project/project-1/handwriting/recognize'

// jsdom has no pointer events and no pointer capture
function pointer(
  canvas: HTMLElement,
  type: 'down' | 'move' | 'up' | 'cancel',
  pointerId: number,
  [clientX, clientY]: [number, number],
  pointerType = 'touch'
) {
  const event = createEvent(`pointer${type}`, canvas, {
    bubbles: true,
    cancelable: true,
  })
  for (const [key, value] of Object.entries({
    pointerId,
    pointerType,
    clientX,
    clientY,
  })) {
    Object.defineProperty(event, key, { value })
  }
  fireEvent(canvas, event)
  if (type === 'up' || type === 'cancel') {
    ;(canvas as any).captured.delete(pointerId)
  }
}

function withCapture(canvas: HTMLElement) {
  const captured = new Set<number>()
  return Object.assign(canvas, {
    captured,
    setPointerCapture: (id: number) => captured.add(id),
    hasPointerCapture: (id: number) => captured.has(id),
  })
}

describe('handwriting', function () {
  let filled: number[][]
  let originalResizeObserver: typeof ResizeObserver

  beforeEach(function () {
    filled = []
    originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    sinon.stub(HTMLCanvasElement.prototype, 'getContext').returns({
      setTransform() {},
      clearRect() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      scale() {},
      drawImage() {},
      fillRect: (...box: number[]) => filled.push(box),
      getImageData: (x: number, y: number, width: number, height: number) => ({
        data: new Uint8ClampedArray(width * height * 4),
      }),
    } as any)
  })

  afterEach(function () {
    globalThis.ResizeObserver = originalResizeObserver
    sinon.restore()
    fetchMock.removeRoutes().clearHistory()
  })

  describe('panel', function () {
    let view: EditorView
    let exposedSettings: any

    function panel(
      write = true,
      children: ReactNode = <HandwritingController />
    ) {
      const contexts: [Context<any>, object][] = [
        [ProjectContext, { projectId: 'project-1' }],
        [PermissionsContext, { write }],
        [EditorOpenDocContext, { openDocName: 'main.tex' }],
        [FileTreePathContext, { pathInFolder: () => 'main.tex' }],
        [CodeMirrorViewContext, view],
        [CodeMirrorStateContext, view.state],
      ]
      return contexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        children
      ) as any
    }

    function openPanel() {
      const { rerender } = render(panel())
      act(() => {
        window.dispatchEvent(new CustomEvent(OPEN_HANDWRITING_EVENT))
      })
      return { rerender, pad: withCapture(screen.getByRole('img')) }
    }

    const type = (latex: string) =>
      fireEvent.change(screen.getByRole('textbox'), {
        target: { value: latex },
      })

    async function readStrokes() {
      await waitFor(
        () => expect(fetchMock.callHistory.calls(RECOGNIZE)).to.have.length(1),
        { timeout: 2000 }
      )
      const [{ options }] = fetchMock.callHistory.calls(RECOGNIZE)
      return JSON.parse(options.body as string).strokes
    }

    beforeEach(function () {
      exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
      window.metaAttributesCache.set('ol-ExposedSettings', {
        ...exposedSettings,
        handwritingEnabled: true,
      })
      view = new EditorView({ extensions: [LaTeXLanguage] })
      fetchMock.post(RECOGNIZE, 502)
    })

    afterEach(function () {
      view.destroy()
      window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
    })

    it('keeps a stroke when the hand touches the pad', async function () {
      const { pad } = openPanel()
      pointer(pad, 'down', 1, [10, 10], 'pen')
      pointer(pad, 'down', 2, [150, 150])
      pointer(pad, 'move', 2, [151, 151])
      pointer(pad, 'move', 1, [20, 20], 'pen')
      pointer(pad, 'up', 2, [151, 151])
      pointer(pad, 'up', 1, [20, 20], 'pen')
      expect(await readStrokes()).to.deep.equal([
        [
          { x: 10, y: 10 },
          { x: 20, y: 20 },
        ],
      ])
    })

    it('writes with a pen while the hand rests on the pad', async function () {
      const { pad } = openPanel()
      pointer(pad, 'down', 1, [150, 150])
      pointer(pad, 'down', 2, [10, 10], 'pen')
      pointer(pad, 'move', 1, [151, 151])
      pointer(pad, 'move', 2, [20, 20], 'pen')
      pointer(pad, 'up', 2, [20, 20], 'pen')
      pointer(pad, 'up', 1, [151, 151])
      expect(await readStrokes()).to.deep.equal([
        [
          { x: 10, y: 10 },
          { x: 20, y: 20 },
        ],
      ])
    })

    it('goes on after a touch whose end was never reported', async function () {
      const { pad } = openPanel()
      pointer(pad, 'down', 1, [150, 150])
      ;(pad as any).captured.clear()
      pointer(pad, 'down', 2, [10, 10])
      pointer(pad, 'up', 2, [10, 10])
      expect(await readStrokes()).to.deep.equal([[{ x: 10, y: 10 }]])
    })

    it('has a toolbar button only for those it opens for', function () {
      const button = () => screen.queryByRole('button', { name: /Handwriting/ })
      const { rerender } = render(panel(true, <HandwritingToolbarButton />))
      expect(button()).to.exist
      rerender(panel(false, <HandwritingToolbarButton />))
      expect(button()).not.to.exist
    })

    describe('says that reading failed', function () {
      const UNAVAILABLE = /Recognition is not available right now/

      const write = (pad: HTMLElement) => {
        pointer(pad, 'down', 1, [10, 10])
        pointer(pad, 'up', 1, [10, 10])
      }
      const message = () => screen.getByRole('status').textContent

      it('after a copy', async function () {
        const clipboard = { writeText: async () => {} }
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: clipboard,
        })
        const { pad } = openPanel()
        type('x^2')
        fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
        await screen.findByText('Copied')

        write(pad)
        expect(message()).not.to.equal('Copied')
        await waitFor(() => expect(message()).to.match(UNAVAILABLE), {
          timeout: 2000,
        })
        delete (navigator as any).clipboard
      })

      it('while the old LaTeX is not valid', async function () {
        const { pad } = openPanel()
        type('\\frac{')
        await waitFor(() =>
          expect(message()).to.match(/the preview cannot show it/)
        )

        write(pad)
        await waitFor(() => expect(message()).to.match(UNAVAILABLE), {
          timeout: 2000,
        })
      })
    })
  })

  describe('photo', function () {
    it('goes back to the part that is read when a drag is cancelled', async function () {
      ;(globalThis as any).createImageBitmap = async () => ({
        width: 200,
        height: 100,
        close() {},
      })
      const onPicture = sinon.stub()
      const { container } = render(<PhotoArea onPicture={onPicture} />)
      fireEvent.change(container.querySelector('input')!, {
        target: { files: [new File(['photo'], 'photo.png')] },
      })
      const photo = withCapture(await screen.findByRole('img'))
      Object.defineProperty(photo, 'clientWidth', { value: 200 })
      photo.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 200, height: 100 }) as DOMRect

      pointer(photo, 'down', 1, [20, 10])
      pointer(photo, 'move', 1, [80, 50])
      pointer(photo, 'up', 1, [80, 50])
      expect(onPicture).to.have.been.calledTwice
      const outside = filled.slice(-4)
      expect(outside[0]).to.deep.equal([0, 0, 200, 10])

      pointer(photo, 'down', 2, [100, 20])
      pointer(photo, 'move', 2, [190, 90])
      expect(filled.slice(-4)).not.to.deep.equal(outside)
      pointer(photo, 'cancel', 2, [190, 90])
      expect(filled.slice(-4)).to.deep.equal(outside)
      expect(onPicture).to.have.been.calledTwice
      delete (globalThis as any).createImageBitmap
    })
  })
})
