import { expect } from 'chai'
import sinon from 'sinon'
import { act, render, waitFor } from '@testing-library/react'
import PresenterView from '@/features/pdf-preview/components/presenter-view'
import type PDFJSWrapper from '@/features/pdf-preview/util/pdf-js-wrapper'
import { requestPresenterView } from '@/features/pdf-preview/util/presenter-view'

class FakeEventBus {
  private listeners = new Map<string, Set<(...args: any[]) => void>>()
  on(name: string, fn: (...args: any[]) => void) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set())
    this.listeners.get(name)!.add(fn)
  }
  off(name: string, fn: (...args: any[]) => void) {
    this.listeners.get(name)?.delete(fn)
  }
  dispatch(name: string, payload?: any) {
    this.listeners.get(name)?.forEach(fn => fn(payload))
  }
}

function makeFakeDoc() {
  return {
    numPages: 3,
    getPage: sinon.stub().returns(new Promise(() => {})),
  }
}

function makeFakePopup() {
  const popupDocument = document.implementation.createHTMLDocument('Presenter')
  return {
    closed: false,
    document: popupDocument,
    close() {
      this.closed = true
    },
    focus() {},
    setInterval: () => 1,
    clearInterval: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  }
}

describe('<PresenterView /> document lifecycle', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('drops the old document on pagesdestroy before pagesinit arrives for the new one', async function () {
    const doc1 = makeFakeDoc()
    const doc2 = makeFakeDoc()
    const eventBus = new FakeEventBus()
    const outer = document.createElement('div')
    const container = document.createElement('div')
    outer.append(container)
    const wrapper = {
      container,
      eventBus,
      viewer: { pdfDocument: doc1 },
    } as unknown as PDFJSWrapper

    const popup = makeFakePopup()
    sinon.stub(window, 'open').returns(popup as unknown as Window)

    const { rerender, unmount } = render(
      <PresenterView
        pdfJsWrapper={wrapper}
        page={1}
        totalPages={3}
        setPage={sinon.stub()}
        requestPresentationMode={sinon.stub()}
      />
    )

    act(() => {
      requestPresenterView()
    })
    await waitFor(() => expect(doc1.getPage).to.have.been.calledWith(1))
    doc1.getPage.resetHistory()

    // PDFViewer.setDocument(doc2) dispatches pagesdestroy synchronously and
    // PDFJSWrapper destroys doc1 before doc2's pagesinit resolves.
    act(() => {
      eventBus.dispatch('pagesdestroy')
      ;(wrapper.viewer as any).pdfDocument = doc2
    })

    rerender(
      <PresenterView
        pdfJsWrapper={wrapper}
        page={2}
        totalPages={3}
        setPage={sinon.stub()}
        requestPresentationMode={sinon.stub()}
      />
    )
    await new Promise(resolve => setTimeout(resolve, 10))

    expect(doc1.getPage).not.to.have.been.called

    act(() => {
      eventBus.dispatch('pagesinit')
    })
    await waitFor(() => expect(doc2.getPage).to.have.been.calledWith(2))
    unmount()
  })
})
