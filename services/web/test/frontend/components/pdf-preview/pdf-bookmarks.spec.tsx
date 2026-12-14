import PdfPreview from '../../../../frontend/js/features/pdf-preview/components/pdf-preview'
import { EditorProviders } from '../../helpers/editor-providers'
import { mockScope } from './scope'

// The outline of the output.pdf fixture, in reading order. The first two are
// sections; the rest are subsections of the second.
const FIXTURE_OUTLINE = [
  'Introduction',
  'Some examples to get started',
  'How to create Sections and Subsections',
  'How to include Figures',
  'How to add Tables',
  'How to add Comments and Track Changes',
  'How to add Lists',
  'How to write Mathematics',
  'How to change the margins and paper size',
  'How to change the document language and spell check settings',
  'How to add Citations and a References List',
  'Good luck!',
]

// on page 3 of the fixture
const LAST_PAGE_BOOKMARK = 'How to add Citations and a References List'

const mountPreview = () => {
  cy.mount(
    <EditorProviders scope={mockScope()}>
      <div className="pdf-viewer">
        <PdfPreview />
      </div>
    </EditorProviders>
  )
}

const compile = () => {
  cy.interceptCompile()
  cy.findByRole('button', { name: 'Recompile' }).click()
  cy.waitForCompile({ pdf: true })
  cy.contains('Your Paper')
}

const bookmarksButton = () => cy.findByRole('button', { name: 'Bookmarks' })

const bookmarksPanel = () => cy.findByRole('navigation', { name: 'Bookmarks' })

describe('PDF bookmarks', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set(
      'ol-compilesUserContentDomain',
      'https://compiles-user.dev-overleaf.com'
    )
    window.metaAttributesCache.set('ol-compileSettings', {
      compileTimeout: 240,
    })
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    cy.interceptEvents()
  })

  it('is closed by default and lists the outline in order when opened', function () {
    mountPreview()
    compile()

    bookmarksButton().should('have.attr', 'aria-expanded', 'false')
    bookmarksPanel().should('not.exist')

    bookmarksButton().click()
    bookmarksButton().should('have.attr', 'aria-expanded', 'true')

    bookmarksPanel().within(() => {
      cy.get('.pdf-bookmarks-entry').should(entries => {
        expect([...entries].map(entry => entry.textContent)).to.deep.equal(
          FIXTURE_OUTLINE
        )
      })

      // the subsections are listed inside their section
      cy.findByRole('button', { name: 'Some examples to get started' })
        .closest('li')
        .find('ul > li')
        .should('have.length', 10)
      cy.findByRole('button', { name: 'Introduction' })
        .closest('li')
        .find('ul')
        .should('not.exist')
    })

    bookmarksButton().click()
    bookmarksButton().should('have.attr', 'aria-expanded', 'false')
    bookmarksPanel().should('not.exist')
  })

  it('goes to the page of the chosen bookmark', function () {
    mountPreview()
    compile()

    cy.get('.pdfjs-page-number-input input').should('have.value', '1')

    bookmarksButton().click()
    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: LAST_PAGE_BOOKMARK }).click()
    })

    cy.get('.pdfjs-page-number-input input').should('have.value', '3')

    // the panel stays open beside a wide PDF
    bookmarksPanel().should('exist')

    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: 'Introduction' }).click()
    })

    cy.get('.pdfjs-page-number-input input').should('have.value', '1')
  })

  it('can be used from the keyboard', function () {
    mountPreview()
    compile()

    bookmarksButton().click()

    // focus moves into the panel, and Tab goes on from its close button to
    // the list
    bookmarksPanel().should('have.focus')
    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: 'Close' }).focus().tab()
    })
    cy.findByRole('button', { name: 'Introduction' }).should('have.focus')

    // Escape closes the panel and gives focus back to the toolbar button
    cy.focused().trigger('keydown', { key: 'Escape' })
    bookmarksPanel().should('not.exist')
    bookmarksButton()
      .should('have.focus')
      .and('have.attr', 'aria-expanded', 'false')

    // so does the close button
    bookmarksButton().click()
    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: 'Close' }).click()
    })
    bookmarksPanel().should('not.exist')
    bookmarksButton().should('have.focus')
  })

  it('reads the bookmarks again for a new PDF, and explains when there are none', function () {
    mountPreview()
    compile()

    bookmarksButton().click()
    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: 'Introduction' })
    })

    // the output-2.pdf fixture has no outline
    cy.interceptCompile({
      prefix: 'recompile',
      outputPDFFixture: 'output-2.pdf',
    })
    cy.findByRole('button', { name: 'Recompile' }).click()
    cy.waitForCompile({ prefix: 'recompile', pdf: true })
    cy.contains('Modern Authoring Tools for Science')

    bookmarksPanel().within(() => {
      cy.contains('This PDF has no bookmarks')
      cy.contains('\\usepackage{hyperref}')
      cy.get('.pdf-bookmarks-entry').should('not.exist')
    })
  })

  it('fits a narrow PDF toolbar and closes after a choice', function () {
    cy.viewport(480, 800)

    mountPreview()
    compile()

    cy.findByRole('button', { name: 'Recompile' }).should('be.visible')
    bookmarksButton()
      .should('be.visible')
      .then(([button]) => {
        const { left, right } = button.getBoundingClientRect()
        expect(left).to.be.at.least(0)
        expect(right).to.be.at.most(480)
      })

    bookmarksButton().click()
    bookmarksPanel().within(() => {
      cy.findByRole('button', { name: LAST_PAGE_BOOKMARK }).click()
    })

    // the panel would hide most of the page, so it closes
    bookmarksPanel().should('not.exist')
    bookmarksButton().should('have.focus')
    cy.findByTestId('pdfjs-viewer-inner')
      .its('0.scrollTop')
      .should('be.greaterThan', 0)
  })
})
