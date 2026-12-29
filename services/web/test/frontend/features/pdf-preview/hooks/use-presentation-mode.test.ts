import { expect } from 'chai'
import sinon from 'sinon'
import { act, renderHook } from '@testing-library/react'
import usePresentationMode from '@/features/pdf-preview/hooks/use-presentation-mode'
import type PDFJSWrapper from '@/features/pdf-preview/util/pdf-js-wrapper'

function makeFakeWrapper() {
  const parent = document.createElement('div')
  const container = document.createElement('div')
  parent.appendChild(container)
  document.body.appendChild(parent)

  let scrollMode = 0
  let spreadMode = 2 // SpreadMode.EVEN (two pages)
  const viewer = {
    get scrollMode() {
      return scrollMode
    },
    // Match pdf.js 5.1.91 setter validation
    set scrollMode(mode: number) {
      if (![0, 1, 2, 3].includes(mode)) {
        throw new Error(`Invalid scroll mode: ${mode}`)
      }
      scrollMode = mode
    },
    get spreadMode() {
      return spreadMode
    },
    set spreadMode(mode: number) {
      if (![0, 1, 2].includes(mode)) {
        throw new Error(`Invalid spread mode: ${mode}`)
      }
      spreadMode = mode
    },
  }

  return {
    parent,
    container,
    viewer,
    fetchAllData: sinon.stub().resolves(),
    cleanup: () => parent.remove(),
  }
}

function setFullscreenElement(element: Element | null) {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => element,
  })
  window.dispatchEvent(new Event('fullscreenchange'))
}

describe('usePresentationMode', function () {
  afterEach(function () {
    Reflect.deleteProperty(document, 'fullscreenElement')
    sinon.restore()
  })

  it('ignores unrelated fullscreenchange events when not presenting', function () {
    const fake = makeFakeWrapper()
    const setScale = sinon.stub()
    const errors: unknown[] = []
    const onError = (event: ErrorEvent) => {
      event.preventDefault()
      errors.push(event.error)
    }
    window.addEventListener('error', onError)

    try {
      const { unmount } = renderHook(() =>
        usePresentationMode(
          fake as unknown as PDFJSWrapper,
          1,
          sinon.stub(),
          'page-width',
          setScale
        )
      )

      act(() => {
        setFullscreenElement(null)
      })

      expect(errors).to.have.length(0)
      expect(fake.viewer.scrollMode).to.equal(0)
      expect(fake.viewer.spreadMode).to.equal(2)
      expect(setScale).not.to.have.been.called
      unmount()
    } finally {
      window.removeEventListener('error', onError)
      fake.cleanup()
    }
  })

  it('does not revert later layout changes on an unrelated fullscreen exit', function () {
    const fake = makeFakeWrapper()
    fake.viewer.spreadMode = 0
    const setScale = sinon.stub()

    try {
      const { unmount } = renderHook(() =>
        usePresentationMode(
          fake as unknown as PDFJSWrapper,
          1,
          sinon.stub(),
          'page-width',
          setScale
        )
      )

      act(() => {
        setFullscreenElement(fake.parent)
      })
      act(() => {
        setFullscreenElement(null)
      })

      // Later the user picks two-page mode and zooms differently
      fake.viewer.spreadMode = 2
      setScale.resetHistory()

      act(() => {
        setFullscreenElement(null)
      })

      expect(fake.viewer.spreadMode).to.equal(2)
      expect(setScale).not.to.have.been.called
      unmount()
    } finally {
      fake.cleanup()
    }
  })

  it('handles a rejected fetchAllData promise when entering presentation mode', async function () {
    const fake = makeFakeWrapper()
    fake.fetchAllData.rejects(new Error('network error'))
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      const { unmount } = renderHook(() =>
        usePresentationMode(
          fake as unknown as PDFJSWrapper,
          1,
          sinon.stub(),
          'page-width',
          sinon.stub()
        )
      )

      act(() => {
        setFullscreenElement(fake.parent)
      })
      await new Promise(resolve => setTimeout(resolve, 10))

      expect(unhandled).to.have.length(0)
      unmount()
    } finally {
      process.off('unhandledRejection', onUnhandled)
      fake.cleanup()
    }
  })
})
