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
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { ProjectContext } from '@/shared/context/project-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import HandwritingController, {
  OPEN_HANDWRITING_EVENT,
} from '../../frontend/js/components/handwriting-controller'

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
  let originalResizeObserver: typeof ResizeObserver

  beforeEach(function () {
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

    function panel(write = true) {
      const contexts: [Context<any>, object][] = [
        [ProjectContext, { projectId: 'project-1' }],
        [PermissionsContext, { write }],
        [EditorOpenDocContext, { openDocName: 'main.tex' }],
        [FileTreePathContext, { pathInFolder: () => 'main.tex' }],
        [CodeMirrorViewContext, view],
      ]
      return contexts.reduceRight<ReactNode>(
        (children, [{ Provider }, value]) => (
          <Provider value={value}>{children}</Provider>
        ),
        <HandwritingController />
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
      view = new EditorView()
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
  })
})
