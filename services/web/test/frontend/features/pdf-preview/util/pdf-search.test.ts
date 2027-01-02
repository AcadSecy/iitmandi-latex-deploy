import { expect } from 'chai'
import sinon from 'sinon'
import type PdfSearchType from '@/features/pdf-preview/util/pdf-search'

// The search controller of PDF.js itself, with documents that only have text

const options = (query: string, more = {}) => ({
  query,
  matchCase: false,
  wholeWords: false,
  ...more,
})

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

describe('PdfSearch', function () {
  let PdfSearch: typeof PdfSearchType
  let EventBus: any
  let pdfjsLib: unknown
  const path = require.resolve('@/features/pdf-preview/util/pdf-search')

  let search: PdfSearchType
  let bus: any
  let viewer: any
  let consoleError: sinon.SinonStub

  before(function () {
    const scope = globalThis as any
    pdfjsLib = scope.pdfjsLib
    // the viewer build takes what it needs of the library from here
    scope.pdfjsLib = new Proxy({}, { get: () => class {} })
    // other tests load this file with a stand-in for PDF.js
    delete require.cache[path]
    PdfSearch = require('@/features/pdf-preview/util/pdf-search').default
    EventBus = require('pdfjs-dist/web/pdf_viewer.mjs').EventBus
  })

  after(function () {
    delete require.cache[path]
    ;(globalThis as any).pdfjsLib = pdfjsLib
  })

  function pdf(pages: string[], delay = 0) {
    return {
      numPages: pages.length,
      getPage: sinon.stub().callsFake(async (number: number) => ({
        getTextContent: async () => {
          if (delay) await wait(delay)
          return { items: [{ str: pages[number - 1], hasEOL: false }] }
        },
      })),
    } as any
  }

  beforeEach(function () {
    consoleError = sinon.stub(console, 'error')
    bus = new EventBus()
    search = new PdfSearch(bus)
    viewer = {
      currentPageNumber: 1,
      container: document.createElement('div'),
    }
    search.setViewer(viewer)
    search.onIsPageVisible = page => page === viewer.currentPageNumber
  })

  afterEach(function () {
    expect(consoleError).not.to.have.been.called
    consoleError.restore()
  })

  const PAGES = ['Energy and energy.', 'Nothing.', 'Energetic energy, café.']
  const found = async (...args: Parameters<PdfSearchType['search']>) => {
    search.search(...args)
    await wait(350)
    const { state, current, total, page } = search.result
    return [state, current, total, page]
  }

  it('does nothing with a PDF before the first search', function () {
    const doc = pdf(PAGES)
    search.setDocument(doc)
    expect(doc.getPage).not.to.have.been.called
    expect(search.highlightMatches).to.equal(false)
    expect(search.pageMatches).to.deep.equal([])
    expect(search.state).to.equal(null)
  })

  it('counts the matches and goes round them', async function () {
    search.setDocument(pdf(PAGES))
    expect(await found(options('energy'))).to.deep.equal(['found', 1, 3, 1])
    expect(search.highlightMatches).to.equal(true)
    const steps = []
    for (const previous of [false, false, false, true]) {
      search.step(previous)
      await wait(5)
      steps.push([search.result.current, search.result.page])
    }
    expect(steps).to.deep.equal([
      [2, 1],
      [3, 3],
      [1, 1],
      [3, 3],
    ])
    expect(viewer.currentPageNumber).to.equal(3)
  })

  it('matches case and whole words, and ignores accents', async function () {
    search.setDocument(pdf(PAGES))
    expect(await found(options('energy', { matchCase: true }))).to.deep.equal([
      'found',
      1,
      2,
      1,
    ])
    expect(await found(options('energ'))).to.deep.equal(['found', 1, 4, 1])
    expect(await found(options('energ', { wholeWords: true }))).to.deep.equal([
      'none',
      0,
      0,
      null,
    ])
    expect(await found(options('cafe'))).to.deep.equal(['found', 1, 1, 3])
    expect(await found(options('(.*'))).to.deep.equal(['none', 0, 0, null])
  })

  it('tells Hindi words apart by their vowel signs', async function () {
    search.setDocument(pdf(['राम की किताब और राम का घर', 'रामा']))
    expect(await found(options('की'))).to.deep.equal(['found', 1, 1, 1])
    expect(await found(options('राम'))).to.deep.equal(['found', 1, 3, 1])
    expect(await found(options('राम', { wholeWords: true }))).to.deep.equal([
      'found',
      1,
      2,
      1,
    ])
  })

  it('takes the marks away when it is closed or the word is deleted', async function () {
    search.setDocument(pdf(PAGES))
    await found(options('energy'))
    const redraw = sinon.stub()
    bus.on('updatetextlayermatches', redraw)
    search.stop()
    expect(search.highlightMatches).to.equal(false)
    expect(search.result.state).to.equal('idle')
    expect(redraw.lastCall.args[0].pageIndex).to.equal(-1)
    search.step()
    await found(options('energy'))
    expect(search.highlightMatches).to.equal(true)
    expect(await found(options('  '))).to.deep.equal(['idle', 0, 0, null])
    expect(search.highlightMatches).to.equal(false)
  })

  it('does not move the PDF after it was closed', async function () {
    search.setDocument(pdf(['', '', 'word'], 120))
    search.search(options('word'))
    await wait(300)
    search.stop()
    await wait(300)
    expect(viewer.currentPageNumber).to.equal(1)
    expect(search.result.state).to.equal('idle')
  })

  it('searches a new PDF again, without moving it or counting twice', async function () {
    const old = pdf(PAGES, 20)
    search.setDocument(old)
    search.search(options('energy'))
    await wait(280)
    viewer.currentPageNumber = 2
    // PDF.js takes the old one away first
    search.setDocument(null)
    expect(search.result).to.deep.equal({
      state: 'searching',
      current: 0,
      total: 0,
      page: null,
    })
    search.setDocument(pdf([...PAGES, 'energy'], 5))
    await wait(500)
    expect(search.result).to.deep.equal({
      state: 'found',
      current: 3,
      total: 4,
      page: 3,
    })
    expect(viewer.currentPageNumber).to.equal(2)
    search.step()
    await wait(20)
    expect(viewer.currentPageNumber).to.equal(3)
  })

  it('is silent when the old PDF fails after a new one came', async function () {
    const old = pdf(PAGES)
    old.getPage = () =>
      wait(300).then(() => Promise.reject(new Error('Transport destroyed')))
    search.setDocument(old)
    search.search(options('energy'))
    await wait(270)
    search.setDocument(null)
    await wait(300)
    expect(search.result.state).to.equal('searching')
  })

  it('finds matches when a new PDF is shorter than the current page', async function () {
    const long = Array.from({ length: 100 }, (_, i) => `page ${i + 1} energy`)
    search.setDocument(pdf(long))
    await found(options('energy'))
    viewer.currentPageNumber = 80
    search.setDocument(pdf(PAGES))
    await wait(350)
    expect(search.result).to.deep.equal({
      state: 'found',
      current: 3,
      total: 3,
      page: 3,
    })
  })

  it('stops reading remaining pages and redrawing after it is closed', async function () {
    const doc = pdf(Array.from({ length: 20 }, (_, i) => `page ${i} energy`))
    const redraw = sinon.stub()
    bus.on('updatetextlayermatches', redraw)
    search.setDocument(doc)
    search.search(options('energy'))
    await wait(10)
    search.stop()
    const callsAtStop = doc.getPage.callCount
    const redrawsAtStop = redraw.callCount
    await wait(350)
    expect(doc.getPage.callCount).to.equal(callsAtStop)
    expect(redraw.callCount).to.equal(redrawsAtStop)
    expect(await found(options('energy'))).to.deep.equal(['found', 1, 20, 1])
  })

  it('keeps a reopened search pending until the new query is checked', async function () {
    search.setDocument(pdf(PAGES))
    await found(options('energy'))
    search.stop()
    search.stop()
    search.search(options('nothing'))
    await wait(0)
    expect(search.result.state).to.equal('searching')
    await wait(350)
    expect(search.result).to.deep.equal({
      state: 'found',
      current: 1,
      total: 1,
      page: 2,
    })
  })

  it('searches once the PDF is there when the word came first', async function () {
    search.search(options('energy'))
    expect(search.result.state).to.equal('searching')
    search.setDocument(pdf(PAGES))
    await wait(350)
    expect(search.result.total).to.equal(3)
  })

  it('searches 500 pages without holding up the page', async function () {
    this.timeout(8000)
    const text = `${'some words on a page of a thesis '.repeat(80)}energy`
    search.setDocument(pdf(Array(500).fill(text)))
    search.search(options('energy'))
    while (search.result.total < 500) await wait(20)
    const start = performance.now()
    search.search(options('page'))
    while (search.result.total !== 40000) await wait(20)
    expect(performance.now() - start).to.be.below(3000)
  })

  describe('scrolling to a match', function () {
    const box = (top: number, bottom: number, left = 10, right = 50) =>
      ({
        top,
        bottom,
        left,
        right,
        height: bottom - top,
        width: right - left,
      }) as DOMRect

    function scene(match: DOMRect) {
      const outer = document.createElement('div')
      const bar = document.createElement('div')
      bar.className = 'pdf-search-bar'
      outer.append(viewer.container, bar)
      viewer.container.getBoundingClientRect = () => box(0, 600, 0, 400)
      bar.getBoundingClientRect = () => box(8, 50)
      const element = document.createElement('span')
      element.getBoundingClientRect = () => match
      return element
    }

    async function scrollTo(match: DOMRect, still = false) {
      search.setDocument(pdf(PAGES))
      await found(options('energy'), { still })
      const element = scene(match)
      search.scrollMatchIntoView({ element, pageIndex: 0, matchIndex: 1 })
      expect(viewer.container.scrollTop).to.equal(0)
      search.scrollMatchIntoView({ element, pageIndex: 0, matchIndex: 0 })
      return [viewer.container.scrollTop, viewer.container.scrollLeft]
    }

    it('leaves the PDF alone when the match can be seen', async function () {
      expect(await scrollTo(box(300, 312))).to.deep.equal([0, 0])
    })
    it('moves a match out from under the bar or the edge', async function () {
      expect(await scrollTo(box(900, 912))).to.deep.equal([700, 0])
      viewer.container.scrollTop = 0
      expect((await scrollTo(box(900, 912, 700, 750)))[1]).to.be.above(0)
    })
    it('makes room for a match at the very top, as long as it is open', async function () {
      await scrollTo(box(40, 52))
      expect(viewer.container.style.paddingTop).to.equal('18px')
      search.stop()
      expect(viewer.container.style.paddingTop).to.equal('')
    })
    it('stays where it is after a new compile', async function () {
      expect(await scrollTo(box(900, 912), true)).to.deep.equal([0, 0])
    })
  })
})
