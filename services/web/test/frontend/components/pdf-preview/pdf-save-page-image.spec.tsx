import PdfPreview from '../../../../frontend/js/features/pdf-preview/components/pdf-preview'
import { EditorProviders } from '../../helpers/editor-providers'
import { mockScope } from './scope'

// The first bytes of every PNG file
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]

const PROJECT_NAME = 'Poster: IIT Mandi (2026)'

// output-a4.pdf has two A4 pages (595.276 by 841.89 points)
function mountA4Preview() {
  cy.interceptCompile({ outputPDFFixture: 'output-a4.pdf' })

  cy.mount(
    <EditorProviders scope={mockScope()} projectName={PROJECT_NAME}>
      <div className="pdf-viewer">
        <PdfPreview />
      </div>
    </EditorProviders>
  )

  cy.waitForCompile({ pdf: true })

  // the viewer controls appear once the document is ready
  cy.findByRole('button', { name: 'PDF zoom level', timeout: 10000 })
}

// Catch the download: record the image handed to URL.createObjectURL and stop
// the link that would save it
function catchDownload() {
  cy.window().then(win => {
    cy.spy(win.URL, 'createObjectURL').as('createObjectURL')
    cy.stub(win.HTMLAnchorElement.prototype, 'click').as('downloadLink')
  })
}

function saveImage(dpi: number) {
  cy.findByRole('button', { name: 'PDF zoom level' }).click()
  cy.findByRole('menuitem', {
    name: `Save page as image at ${dpi} dpi`,
  }).click()
}

function checkDownload(fileName: string, width: number, height: number) {
  cy.get('@downloadLink', { timeout: 20000 }).should('have.been.calledOnce')
  cy.get('@downloadLink')
    .its('firstCall.thisValue.download')
    .should('equal', fileName)

  cy.get<sinon.SinonSpy>('@createObjectURL')
    .then(spy => {
      const imageCall = spy
        .getCalls()
        .find(call => (call.args[0] as Blob | undefined)?.type === 'image/png')
      expect(imageCall, 'PNG image').to.exist
      return (imageCall!.args[0] as Blob).arrayBuffer()
    })
    .then((buffer: ArrayBuffer) => {
      const bytes = Array.from(new Uint8Array(buffer, 0, 8))
      expect(bytes).to.deep.equal(PNG_SIGNATURE)

      // the image size is in the header chunk that follows the signature
      const header = new DataView(buffer)
      expect(header.getUint32(16), 'width').to.be.closeTo(width, 2)
      expect(header.getUint32(20), 'height').to.be.closeTo(height, 2)
    })
}

describe('Save page as image', function () {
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
    cy.interceptEvents()
  })

  it('offers 150 and 300 dpi in the PDF view options', function () {
    mountA4Preview()

    cy.findByRole('button', { name: 'PDF zoom level' }).click()
    cy.findByRole('menuitem', { name: 'Save page as image at 150 dpi' })
    cy.findByRole('menuitem', { name: 'Save page as image at 300 dpi' })
  })

  it('saves page 2 of an A4 document at 300 dpi', function () {
    mountA4Preview()

    // scroll down to the second page
    cy.findByTestId('pdfjs-viewer-inner').scrollTo('bottom')

    catchDownload()
    saveImage(300)

    // A4 is 8.27 by 11.69 inches
    checkDownload('Poster-IIT-Mandi-2026-page-2.png', 2480, 3508)
  })

  it('saves the first page at 150 dpi', function () {
    mountA4Preview()

    catchDownload()
    saveImage(150)

    checkDownload('Poster-IIT-Mandi-2026-page-1.png', 1240, 1754)
  })
})
