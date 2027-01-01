import { expect } from 'chai'
import sinon from 'sinon'
import Module from 'node:module'

let loadStub: sinon.SinonStub

function makeFakeDoc(numPages = 1) {
  return {
    numPages,
    destroy: sinon.stub().resolves(),
    getOutline: sinon.stub().resolves(null),
  }
}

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

class FakePDFViewer {
  container: HTMLElement
  eventBus: any
  pdfDocument: any = null
  setDocument = sinon.stub().callsFake((doc: any) => {
    this.pdfDocument = doc
  })
  constructor(options: any) {
    this.container = options.container
    this.eventBus = options.eventBus
  }
}

class FakePDFLinkService {
  setViewer = sinon.stub()
  setDocument = sinon.stub()
}

let PDFJSWrapper: any
let originalLoad: any

describe('PDFJSWrapper document lifecycle', function () {
  before(function () {
    loadStub = sinon.stub()

    originalLoad = (Module as any)._load
    ;(Module as any)._load = function (
      request: string,
      parent: any,
      isMain: boolean
    ) {
      if (request === './pdf-js') {
        return {
          PDFJS: {
            AnnotationMode: { ENABLE: 1 },
            AnnotationEditorType: { DISABLE: -1 },
            ResponseException: class ResponseException extends Error {
              missing = false
            },
          },
          loadPdfDocumentFromUrl: loadStub,
          imageResourcesPath: '/images/pdfjs-dist/',
        }
      }
      if (request === 'pdfjs-dist/web/pdf_viewer.mjs') {
        return {
          PDFViewer: FakePDFViewer,
          EventBus: FakeEventBus,
          PDFLinkService: FakePDFLinkService,
          LinkTarget: { BLANK: 2 },
          SpreadMode: { NONE: 0, EVEN: 2 },
          PDFFindController: class {},
          FindState: { FOUND: 0, NOT_FOUND: 1, WRAPPED: 2, PENDING: 3 },
        }
      }
      return originalLoad.call(this, request, parent, isMain)
    }

    // Load PDFJSWrapper while the module stubs are active
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    PDFJSWrapper = require('@/features/pdf-preview/util/pdf-js-wrapper').default
  })

  after(function () {
    if (originalLoad) {
      ;(Module as any)._load = originalLoad
    }
  })

  beforeEach(function () {
    loadStub.reset()
  })

  function makeWrapper() {
    const container = document.createElement('div')
    const viewerEl = document.createElement('div')
    viewerEl.className = 'pdfViewer'
    container.appendChild(viewerEl)
    return new PDFJSWrapper(container)
  }

  it('has no search when the server switches the tool off', function () {
    expect(makeWrapper().search).not.to.equal(null)
    const before = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...before,
      editorToolsOff: ['pdf-search'],
    } as any)
    try {
      expect(makeWrapper().search).to.equal(null)
    } finally {
      window.metaAttributesCache.set('ol-ExposedSettings', before)
    }
  })

  it('destroys the previous document when it is replaced', async function () {
    const doc1 = makeFakeDoc(400)
    const doc2 = makeFakeDoc(400)
    loadStub.onFirstCall().returns({
      promise: Promise.resolve(doc1),
      destroy: sinon.stub().resolves(),
    })
    loadStub.onSecondCall().returns({
      promise: Promise.resolve(doc2),
      destroy: sinon.stub().resolves(),
    })

    const wrapper = makeWrapper()
    await wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    await wrapper.loadDocument({
      url: 'https://example.test/2.pdf',
      pdfFile: { size: 1000, build: 'b2' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(doc1.destroy).to.have.been.calledOnce
    expect(doc2.destroy).not.to.have.been.called
  })

  it('destroys a superseded document that finishes loading late', async function () {
    let resolveFirst!: (doc: any) => void
    const doc1 = makeFakeDoc(10)
    const doc2 = makeFakeDoc(20)
    loadStub.onFirstCall().returns({
      promise: new Promise(resolve => {
        resolveFirst = resolve
      }),
      destroy: sinon.stub().resolves(),
    })
    loadStub.onSecondCall().returns({
      promise: Promise.resolve(doc2),
      destroy: sinon.stub().resolves(),
    })

    const wrapper = makeWrapper()
    const firstLoad = wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    await wrapper.loadDocument({
      url: 'https://example.test/2.pdf',
      pdfFile: { size: 1000, build: 'b2' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    resolveFirst(doc1)
    await firstLoad
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(doc1.destroy).to.have.been.calledOnce
    expect(wrapper.viewer.setDocument).to.have.been.calledOnceWithExactly(doc2)
  })

  it('clears the viewer and destroys the document on destroy()', async function () {
    const doc = makeFakeDoc(100)
    loadStub.returns({
      promise: Promise.resolve(doc),
      destroy: sinon.stub().resolves(),
    })

    const wrapper = makeWrapper()
    await wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    wrapper.destroy()
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(wrapper.viewer.setDocument).to.have.been.calledWithExactly(null)
    expect(wrapper.linkService.setDocument).to.have.been.calledWithExactly(null)
    expect(doc.destroy).to.have.been.calledOnce
  })

  it('destroys a document that finishes loading after destroy()', async function () {
    const doc = makeFakeDoc(100)
    loadStub.returns({ promise: Promise.resolve(doc) })

    const wrapper = makeWrapper()
    const load = wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })
    wrapper.destroy()
    await load

    expect(doc.destroy).to.have.been.calledOnce
    expect(wrapper.viewer.setDocument).to.have.been.calledOnceWithExactly(null)
  })

  it('ignores a delayed view transition callback for a superseded document and keeps the newer one', async function () {
    const doc1 = makeFakeDoc(10)
    const doc2 = makeFakeDoc(20)
    loadStub.onFirstCall().returns({
      promise: Promise.resolve(doc1),
      destroy: sinon.stub().resolves(),
    })
    loadStub.onSecondCall().returns({
      promise: Promise.resolve(doc2),
      destroy: sinon.stub().resolves(),
    })

    const wrapper = makeWrapper()
    let runTransition!: () => void
    wrapper.container.startViewTransition = (cb: () => void) => {
      runTransition = cb
      return { ready: Promise.resolve() }
    }
    const viewerEl = wrapper.container.querySelector(
      '.pdfViewer'
    ) as HTMLElement
    sinon.stub(viewerEl, 'getBoundingClientRect').returns({
      height: 500,
    } as DOMRect)

    await wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    // The second load finishes without a view transition (e.g. tab hidden)
    delete wrapper.container.startViewTransition
    await wrapper.loadDocument({
      url: 'https://example.test/2.pdf',
      pdfFile: { size: 1000, build: 'b2' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })
    wrapper.eventBus.dispatch('pagesinit')

    // Now the delayed transition callback for the older PDF runs
    runTransition()
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(doc1.destroy).to.have.been.calledOnce
    expect(doc2.destroy).not.to.have.been.called
    expect(wrapper.viewer.pdfDocument).to.equal(doc2)
    expect(viewerEl.style.minHeight).to.equal('')
  })

  it('keeps the name of each page, but not as a landmark', function () {
    const wrapper = makeWrapper()
    const page = document.createElement('div')
    page.className = 'page'
    page.setAttribute('role', 'region')
    page.setAttribute('aria-label', 'Page 1')
    wrapper.container.append(page)
    wrapper.eventBus.dispatch('pagesinit')
    expect(page.getAttribute('role')).to.equal('group')
  })

  it('destroys an in-flight loading task when superseded or destroyed without throwing on abort', async function () {
    let rejectFirst!: (err: Error) => void
    const firstDestroy = sinon.stub().resolves()
    const doc2 = makeFakeDoc(20)
    loadStub.onFirstCall().returns({
      promise: new Promise((_resolve, reject) => {
        rejectFirst = reject
      }),
      destroy: firstDestroy,
    })
    loadStub.onSecondCall().returns({
      promise: Promise.resolve(doc2),
      destroy: sinon.stub().resolves(),
    })

    const wrapper = makeWrapper()
    const firstLoad = wrapper.loadDocument({
      url: 'https://example.test/1.pdf',
      pdfFile: { size: 1000, build: 'b1' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    await wrapper.loadDocument({
      url: 'https://example.test/2.pdf',
      pdfFile: { size: 1000, build: 'b2' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })

    expect(firstDestroy).to.have.been.calledOnce
    rejectFirst(new Error('Loading aborted'))
    expect(await firstLoad).to.equal(undefined)

    let rejectThird!: (err: Error) => void
    const thirdDestroy = sinon.stub().resolves()
    loadStub.onThirdCall().returns({
      promise: new Promise((_resolve, reject) => {
        rejectThird = reject
      }),
      destroy: thirdDestroy,
    })

    const thirdLoad = wrapper.loadDocument({
      url: 'https://example.test/3.pdf',
      pdfFile: { size: 1000, build: 'b3' },
      abortController: new AbortController(),
      handleFetchError: sinon.stub(),
    })
    wrapper.destroy()

    expect(thirdDestroy).to.have.been.calledOnce
    rejectThird(new Error('Loading aborted'))
    expect(await thirdLoad).to.equal(undefined)
  })
})
