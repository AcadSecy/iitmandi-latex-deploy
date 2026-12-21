import {
  EditorProviders,
  PROJECT_ID,
  USER_ID,
} from '../../helpers/editor-providers'
import PdfPreviewHybridToolbar from '../../../../frontend/js/features/pdf-preview/components/pdf-preview-hybrid-toolbar'
import RootDocumentSetting from '../../../../frontend/js/features/ide-settings/components/compiler-settings/root-document-setting'

const CHAPTER_KEY = `chapter_compile:${USER_ID}:${PROJECT_ID}`

// 60 characters
const LONG_NAME = 'thesis-chapter-on-glacier-melt-in-the-western-himalaya-2.tex'

const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [
      { _id: 'main-doc-id', name: 'main.tex' },
      { _id: 'other-doc-id', name: 'other.tex' },
    ],
    folders: [
      {
        _id: 'chapters-folder-id',
        name: 'chapters',
        docs: [{ _id: 'intro-doc-id', name: 'intro.tex' }],
        folders: [],
        fileRefs: [],
      },
      {
        _id: 'thesis-folder-id',
        name: 'thesis',
        docs: [{ _id: 'long-doc-id', name: LONG_NAME }],
        folders: [],
        fileRefs: [],
      },
    ],
    fileRefs: [],
  },
]

function mountToolbar({
  rootDocId = 'main-doc-id',
  width = 800,
}: { rootDocId?: string; width?: number } = {}) {
  cy.mount(
    <div style={{ width }}>
      <EditorProviders rootFolder={rootFolder as any} rootDocId={rootDocId}>
        <PdfPreviewHybridToolbar />
        <RootDocumentSetting />
      </EditorProviders>
    </div>
  )
}

describe('<PdfCompileFileLabel/>', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    cy.interceptEvents()
    cy.window().then(win => {
      win.localStorage.removeItem(CHAPTER_KEY)
    })
  })

  it('names the main document beside the Recompile button', function () {
    mountToolbar()

    cy.findByRole('button', { name: 'Recompile' }).should('be.visible')
    cy.get('.toolbar-pdf-left').should('contain.text', 'main.tex')
    cy.findByTestId('pdf-compile-file')
      .should('be.visible')
      .and('have.attr', 'title', 'main.tex')
      .and('contain.text', 'Main document')
  })

  it('follows the main document setting without a reload', function () {
    cy.intercept('POST', '/project/*/settings', { statusCode: 204 }).as(
      'saveSettings'
    )
    mountToolbar()
    cy.findByTestId('pdf-compile-file').should('contain.text', 'main.tex')

    cy.findByLabelText('Main document').select('other.tex')

    cy.wait('@saveSettings')
      .its('request.body')
      .should('deep.equal', { rootDocId: 'other-doc-id' })
    cy.findByTestId('pdf-compile-file')
      .should('have.attr', 'title', 'other.tex')
      .and('contain.text', 'other.tex')
      .and('not.contain.text', 'main.tex')
  })

  it('names the chapter while one chapter is compiled', function () {
    cy.interceptCompile({ times: 2 })
    // the menu asks for the chapters of a root: /chapters?rootDocId=...
    cy.intercept(
      { method: 'GET', pathname: '/project/*/chapters' },
      { body: { chapters: ['chapters/intro'] } }
    )
    mountToolbar()

    cy.findByRole('button', { name: 'Toggle compile options menu' }).click()
    cy.findByRole('menuitem', { name: 'chapters/intro' }).click()

    cy.findByTestId('pdf-compile-file')
      .should('have.attr', 'title', 'chapters/intro.tex')
      .and('contain.text', 'intro.tex')
      .and('contain.text', 'Chapter compiled on its own')
      .and('not.contain.text', 'main.tex')
    cy.wait('@compile')
      .its('request.body.includeOnly')
      .should('equal', 'chapters/intro')

    cy.findByRole('button', { name: 'Toggle compile options menu' }).click()
    cy.findByRole('menuitem', { name: 'Whole document' })
      .should('not.be.disabled')
      .click()

    cy.findByTestId('pdf-compile-file')
      .should('have.attr', 'title', 'main.tex')
      .and('contain.text', 'main.tex')
  })

  it('shortens a long name and keeps the full path in the title', function () {
    mountToolbar({ rootDocId: 'long-doc-id' })

    cy.findByTestId('pdf-compile-file')
      .should('have.attr', 'title', `thesis/${LONG_NAME}`)
      .and('contain.text', 'thesis-chapt…alaya-2.tex')
      .and('not.contain.text', LONG_NAME)
  })

  it('gives up its width first in a narrow PDF pane', function () {
    mountToolbar({ rootDocId: 'long-doc-id', width: 320 })

    cy.findByRole('button', { name: 'Recompile' }).should('be.visible')
    cy.findByTestId('pdf-compile-file').should('be.visible')
    cy.get('.toolbar-pdf-hybrid').should($toolbar => {
      expect($toolbar[0].scrollWidth).to.be.at.most($toolbar[0].clientWidth)
    })
    cy.findByTestId('pdf-compile-file')
      .find('.text-truncate')
      .should($name => {
        expect($name[0].scrollWidth).to.be.greaterThan($name[0].clientWidth)
      })
  })

  it('is hidden on a phone, where the toolbar has no room', function () {
    cy.viewport(375, 812)
    mountToolbar({ width: 375 })

    cy.findByRole('button', { name: 'Recompile' }).should('be.visible')
    cy.findByTestId('pdf-compile-file').should('not.be.visible')
  })
})
