import { expect } from 'chai'
import { act, renderHook } from '@testing-library/react'
import usePdfSpreadMode from '@/features/pdf-preview/hooks/use-pdf-spread-mode'
import type PDFJSWrapper from '@/features/pdf-preview/util/pdf-js-wrapper'

// Stands in for the pdf.js wrapper: records the layout it was last given, and
// can send the event pdf.js sends once a newly loaded document has its pages.
function fakeWrapper() {
  const listeners = new Set<() => void>()
  const shown: { twoPages: boolean | null } = { twoPages: null }

  return {
    shown,
    setTwoPageSpreads(twoPages: boolean) {
      shown.twoPages = twoPages
    },
    eventBus: {
      on(eventName: string, listener: () => void) {
        if (eventName === 'pagesinit') {
          listeners.add(listener)
        }
      },
      off(eventName: string, listener: () => void) {
        if (eventName === 'pagesinit') {
          listeners.delete(listener)
        }
      },
    },
    // pdf.js goes back to single pages whenever it loads a document
    loadDocument() {
      shown.twoPages = false
      listeners.forEach(listener => listener())
    },
    listenerCount() {
      return listeners.size
    },
  }
}

function renderSpreadMode(
  fake: ReturnType<typeof fakeWrapper>,
  projectId = 'project-a'
) {
  return renderHook(() =>
    usePdfSpreadMode(fake as unknown as PDFJSWrapper, projectId)
  )
}

describe('usePdfSpreadMode', function () {
  beforeEach(function () {
    window.localStorage.clear()
  })

  afterEach(function () {
    window.localStorage.clear()
  })

  it('shows single pages by default', function () {
    const fake = fakeWrapper()
    const { result } = renderSpreadMode(fake)

    expect(result.current.spreadMode).to.equal('single')
    expect(fake.shown.twoPages).to.equal(false)
    expect(
      window.localStorage.getItem('pdf-viewer-spread-mode:project-a')
    ).to.equal(null)
  })

  it('shows two pages once chosen, and remembers it for that project only', function () {
    const fake = fakeWrapper()
    const { result } = renderSpreadMode(fake)

    act(() => {
      result.current.setSpreadMode('two-pages')
    })

    expect(result.current.spreadMode).to.equal('two-pages')
    expect(fake.shown.twoPages).to.equal(true)
    expect(
      window.localStorage.getItem('pdf-viewer-spread-mode:project-a')
    ).to.equal(JSON.stringify('two-pages'))

    const otherFake = fakeWrapper()
    const other = renderSpreadMode(otherFake, 'project-b')
    expect(other.result.current.spreadMode).to.equal('single')
    expect(otherFake.shown.twoPages).to.equal(false)
  })

  it('uses the saved choice when the project is opened again', function () {
    window.localStorage.setItem(
      'pdf-viewer-spread-mode:project-a',
      JSON.stringify('two-pages')
    )

    const fake = fakeWrapper()
    const { result } = renderSpreadMode(fake)

    expect(result.current.spreadMode).to.equal('two-pages')
    expect(fake.shown.twoPages).to.equal(true)
  })

  it('shows two pages again after a recompile loads a new document', function () {
    const fake = fakeWrapper()
    const { result } = renderSpreadMode(fake)

    act(() => {
      result.current.setSpreadMode('two-pages')
    })

    fake.loadDocument()
    expect(fake.shown.twoPages).to.equal(true)
  })

  it('stops listening to the viewer when unmounted', function () {
    const fake = fakeWrapper()
    const { unmount } = renderSpreadMode(fake)

    expect(fake.listenerCount()).to.equal(1)
    unmount()
    expect(fake.listenerCount()).to.equal(0)
  })
})
