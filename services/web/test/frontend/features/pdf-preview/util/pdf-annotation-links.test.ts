import { expect } from 'chai'
import sinon from 'sinon'
import { labelPdfAnnotationLinks } from '@/features/pdf-preview/util/pdf-annotation-links'

function makeLayer(links: Array<Record<string, string>>): HTMLDivElement {
  const container = document.createElement('div')
  for (const attrs of links) {
    const section = document.createElement('section')
    section.className = 'linkAnnotation'
    const anchor = document.createElement('a')
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'textContent') {
        anchor.textContent = value
      } else {
        anchor.setAttribute(key, value)
      }
    }
    section.appendChild(anchor)
    container.appendChild(section)
  }
  document.body.appendChild(container)
  return container
}

describe('labelPdfAnnotationLinks', function () {
  afterEach(function () {
    document.body.innerHTML = ''
  })

  it('names internal links with the resolved page number', async function () {
    const container = makeLayer([
      {
        id: 'pdfjs_internal_id_1R',
        'data-element-id': '1R',
        href: '#section.1',
      },
      {
        id: 'pdfjs_internal_id_2R',
        'data-element-id': '2R',
        href: '#explicit-ref',
      },
      {
        id: 'pdfjs_internal_id_3R',
        'data-element-id': '3R',
        href: '#explicit-uncached',
      },
      {
        id: 'pdfjs_internal_id_4R',
        'data-element-id': '4R',
        href: '#explicit-index',
      },
    ])
    const refCached = { num: 10, gen: 0 }
    const refUncached = { num: 11, gen: 0 }
    const pdfPage = {
      getAnnotations: sinon.stub().resolves([
        { id: '1R', dest: 'section.1' },
        { id: '2R', dest: [refCached, { name: 'XYZ' }, 0, 0, null] },
        { id: '3R', dest: [refUncached, { name: 'Fit' }] },
        { id: '4R', dest: [4, { name: 'Fit' }] },
      ]),
    }
    const pdfDocument = {
      getDestination: sinon
        .stub()
        .withArgs('section.1')
        .resolves([refCached, { name: 'XYZ' }, 0, 0, null]),
      cachedPageNumber: sinon.stub().callsFake(ref => {
        return ref === refCached ? 2 : null
      }),
      getPageIndex: sinon.stub().withArgs(refUncached).resolves(2),
    }

    await labelPdfAnnotationLinks({
      container,
      pdfPage,
      pdfDocument,
      formatPageLabel: page => `Go to page ${page}`,
    })

    const anchors = container.querySelectorAll('a')
    expect(anchors[0].getAttribute('aria-label')).to.equal('Go to page 2')
    expect(anchors[1].getAttribute('aria-label')).to.equal('Go to page 2')
    expect(anchors[2].getAttribute('aria-label')).to.equal('Go to page 3')
    expect(anchors[3].getAttribute('aria-label')).to.equal('Go to page 5')
  })

  it('names external links without a title using their URL', async function () {
    const container = makeLayer([
      {
        id: 'pdfjs_internal_id_5R',
        'data-element-id': '5R',
        href: 'https://example.org',
      },
    ])
    await labelPdfAnnotationLinks({
      container,
      pdfPage: {
        getAnnotations: sinon
          .stub()
          .resolves([{ id: '5R', url: 'https://example.org' }]),
      },
      pdfDocument: {
        getDestination: sinon.stub().resolves(null),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().resolves(0),
      },
      formatPageLabel: page => `Go to page ${page}`,
    })

    expect(container.querySelector('a')?.getAttribute('aria-label')).to.equal(
      'https://example.org'
    )
  })

  it('skips links that already have a name without fetching annotations', async function () {
    const container = makeLayer([
      {
        'data-element-id': '1R',
        title: 'https://example.org',
      },
      {
        'data-element-id': '2R',
        'aria-label': 'Go to page 1',
      },
      {
        'data-element-id': '3R',
        textContent: 'Section 1',
      },
    ])
    const getAnnotations = sinon.stub().resolves([])

    await labelPdfAnnotationLinks({
      container,
      pdfPage: { getAnnotations },
      pdfDocument: {
        getDestination: sinon.stub().resolves(null),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().resolves(0),
      },
      formatPageLabel: page => `Go to page ${page}`,
    })

    expect(getAnnotations).to.not.have.been.called
  })

  it('ignores missing or malformed destinations and stale renders', async function () {
    const container = makeLayer([
      {
        'data-element-id': 'bad',
        href: '#bad',
      },
      {
        'data-element-id': 'missing',
        href: '#missing',
      },
      {
        'data-element-id': 'stale',
        href: '#stale',
      },
    ])
    let stale = false
    await labelPdfAnnotationLinks({
      container,
      pdfPage: {
        getAnnotations: sinon.stub().resolves([
          { id: 'bad', dest: 'broken' },
          { id: 'stale', dest: [0, { name: 'Fit' }] },
        ]),
      },
      pdfDocument: {
        getDestination: sinon.stub().callsFake(async () => {
          stale = true
          return null
        }),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().rejects(new Error('invalid ref')),
      },
      formatPageLabel: page => `Go to page ${page}`,
      isStale: () => stale,
    })

    const anchors = container.querySelectorAll('a')
    expect(anchors[0].getAttribute('aria-label')).to.equal(null)
    expect(anchors[1].getAttribute('aria-label')).to.equal(null)
    expect(anchors[2].getAttribute('aria-label')).to.equal(null)
  })

  it('skips aria-labelledby links, handles empty/non-integer/Hindi/long/error inputs and detached links', async function () {
    const labelled = makeLayer([
      { 'data-element-id': 'lbl', 'aria-labelledby': 'heading-1' },
    ])
    const skippedGet = sinon.stub().resolves([])
    await labelPdfAnnotationLinks({
      container: labelled,
      pdfPage: { getAnnotations: skippedGet },
      pdfDocument: {
        getDestination: sinon.stub().resolves(null),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().resolves(0),
      },
      formatPageLabel: page => `Go to page ${page}`,
    })
    expect(skippedGet).to.not.have.been.called

    const longUrl = `https://example.org/${'प'.repeat(1000)}`
    const container = makeLayer([
      { 'data-element-id': 'blank-dest', href: '#' },
      { 'data-element-id': 'bad-cache', href: '#bad-cache' },
      { 'data-element-id': 'hindi-url', href: '#u' },
      { 'data-element-id': 'long-url', href: '#l' },
      { 'data-element-id': 'detached', href: '#d' },
    ])
    const badCacheRef = { num: 77, gen: 0 }
    const detachedAnchor = container.querySelectorAll('a')[4]
    const getDestination = sinon.stub().resolves(null)
    await labelPdfAnnotationLinks({
      container,
      pdfPage: {
        getAnnotations: sinon.stub().callsFake(async () => {
          detachedAnchor.remove()
          return [
            { id: 'blank-dest', dest: '   ' },
            { id: 'bad-cache', dest: [badCacheRef, { name: 'Fit' }] },
            { id: 'hindi-url', url: 'https://example.org/\u0000लेख/पृष्ठ-१' },
            { id: 'long-url', url: longUrl },
            { id: 'detached', dest: [0, { name: 'Fit' }] },
          ]
        }),
      },
      pdfDocument: {
        getDestination,
        cachedPageNumber: sinon.stub().returns(1.5),
        getPageIndex: sinon.stub().resolves(Infinity),
      },
      formatPageLabel: page => `पृष्ठ ${page} पर जाएँ`,
    })

    expect(getDestination).to.not.have.been.called
    const remaining = container.querySelectorAll('a')
    expect(remaining[0].getAttribute('aria-label')).to.equal(null)
    expect(remaining[1].getAttribute('aria-label')).to.equal(null)
    expect(remaining[2].getAttribute('aria-label')).to.equal(
      'https://example.org/लेख/पृष्ठ-१'
    )
    expect(remaining[3].getAttribute('aria-label')).to.equal(longUrl)
    expect(detachedAnchor.getAttribute('aria-label')).to.equal(null)

    const failing = makeLayer([{ 'data-element-id': 'err', href: '#err' }])
    await labelPdfAnnotationLinks({
      container: failing,
      pdfPage: { getAnnotations: sinon.stub().rejects(new Error('boom')) },
      pdfDocument: {
        getDestination: sinon.stub().resolves(null),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().resolves(0),
      },
      formatPageLabel: page => `Go to page ${page}`,
    })
    expect(failing.querySelector('a')?.getAttribute('aria-label')).to.equal(
      null
    )

    // Large page with 200 mixed links resolves deterministically.
    const bulkLinks = Array.from({ length: 200 }, (_, i) => ({
      'data-element-id': `bulk-${i}`,
      href: `#bulk-${i}`,
    }))
    const bulkContainer = makeLayer(bulkLinks)
    const bulkAnnotations = Array.from({ length: 200 }, (_, i) => ({
      id: `bulk-${i}`,
      dest: [i % 20, { name: 'Fit' }],
    }))
    await labelPdfAnnotationLinks({
      container: bulkContainer,
      pdfPage: { getAnnotations: sinon.stub().resolves(bulkAnnotations) },
      pdfDocument: {
        getDestination: sinon.stub().resolves(null),
        cachedPageNumber: sinon.stub().returns(null),
        getPageIndex: sinon.stub().resolves(0),
      },
      formatPageLabel: page => `Go to page ${page}`,
    })
    const bulkAnchors = bulkContainer.querySelectorAll('a')
    expect(bulkAnchors[0].getAttribute('aria-label')).to.equal('Go to page 1')
    expect(bulkAnchors[199].getAttribute('aria-label')).to.equal(
      'Go to page 20'
    )
  })
})
