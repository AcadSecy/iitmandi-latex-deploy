import localStorage from '@/infrastructure/local-storage'
import PdfPreview from '../../../../frontend/js/features/pdf-preview/components/pdf-preview'
import { EditorProviders, PROJECT_ID } from '../../helpers/editor-providers'
import { mockScope } from './scope'

const storageKey = `pdf-viewer-spread-mode:${PROJECT_ID}`

function mountPreview() {
  cy.mount(
    <EditorProviders scope={mockScope()}>
      <div className="pdf-viewer">
        <PdfPreview />
      </div>
    </EditorProviders>
  )
}

function chooseLayout(name: 'Single page' | 'Two pages') {
  cy.findByRole('button', { name: 'PDF zoom level' }).click()
  cy.findByRole('menuitemradio', { name }).click()
}

// the page numbers shown in each spread, in order
function expectSpreads(expected: string[][]) {
  cy.get('.pdfViewer', { timeout: 10000 }).should(viewer => {
    const spreads = viewer
      .find('.spread')
      .toArray()
      .map(spread =>
        Array.from(spread.querySelectorAll('.page')).map(page =>
          page.getAttribute('data-page-number')
        )
      )
    expect(spreads).to.deep.equal(expected)
  })
}

function expectSinglePages(count: number) {
  cy.get('.pdfViewer .spread').should('not.exist')
  cy.get('.pdfViewer .page').should('have.length', count)
}

// Presentation mode starts and ends with the browser's fullscreenchange
// event. A component test cannot enter fullscreen, so fake the event.
function setFullscreenElement(element: Element | null) {
  cy.document().then(doc => {
    Object.defineProperty(doc, 'fullscreenElement', {
      configurable: true,
      get: () => element,
    })
  })
  cy.window().then(win => {
    win.dispatchEvent(new Event('fullscreenchange'))
  })
}

describe('Two pages side by side in the PDF preview', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', false)
    window.metaAttributesCache.set(
      'ol-compilesUserContentDomain',
      'https://compiles-user.dev-overleaf.com'
    )
    window.metaAttributesCache.set('ol-canUseClsiCache', true)
    window.metaAttributesCache.set('ol-compileSettings', {
      compileTimeout: 240,
    })
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    localStorage.removeItem(storageKey)
    cy.interceptEvents()
  })

  afterEach(function () {
    cy.document().then(doc => {
      Reflect.deleteProperty(doc, 'fullscreenElement')
    })
  })

  it('shows facing pages and keeps them after a recompile and a reload', function () {
    cy.interceptCompile()
    mountPreview()
    cy.waitForCompile({ pdf: true })

    // the fixture has three pages, shown one after another by default
    expectSinglePages(3)

    chooseLayout('Two pages')

    // page 1 alone, then pages 2 and 3 together
    expectSpreads([['1'], ['2', '3']])
    cy.then(() => {
      expect(localStorage.getItem(storageKey)).to.equal('two-pages')
    })

    // recompile, producing an eight-page PDF
    cy.interceptCompile({
      prefix: 'recompile',
      outputPDFFixture: 'output-2.pdf',
    })
    cy.findByRole('button', { name: 'Recompile' }).click()
    cy.waitForCompile({ prefix: 'recompile', pdf: true })
    expectSpreads([['1'], ['2', '3'], ['4', '5'], ['6', '7'], ['8']])

    // reload: mount the preview again from scratch
    cy.interceptCompile({ prefix: 'reload' })
    mountPreview()
    cy.waitForCompile({ prefix: 'reload', pdf: true })
    expectSpreads([['1'], ['2', '3']])

    cy.findByRole('button', { name: 'PDF zoom level' }).click()
    cy.findByRole('menuitemradio', { name: 'Two pages' }).should(
      'have.attr',
      'aria-checked',
      'true'
    )
    cy.findByRole('menuitemradio', { name: 'Single page' }).should(
      'have.attr',
      'aria-checked',
      'false'
    )
  })

  it('goes back to single pages', function () {
    localStorage.setItem(storageKey, 'two-pages')
    cy.interceptCompile()
    mountPreview()
    cy.waitForCompile({ pdf: true })
    expectSpreads([['1'], ['2', '3']])

    chooseLayout('Single page')

    expectSinglePages(3)
    cy.then(() => {
      expect(localStorage.getItem(storageKey)).to.equal(null)
    })
  })

  it('shows single pages while presenting and two pages again afterwards', function () {
    localStorage.setItem(storageKey, 'two-pages')
    cy.interceptCompile()
    mountPreview()
    cy.waitForCompile({ pdf: true })
    expectSpreads([['1'], ['2', '3']])

    // enter presentation mode: one page at a time
    cy.get('.pdfjs-viewer-outer').then(outer => {
      setFullscreenElement(outer[0])
    })
    expectSinglePages(1)

    // leave presentation mode: facing pages again
    setFullscreenElement(null)
    expectSpreads([['1'], ['2', '3']])
  })
})
