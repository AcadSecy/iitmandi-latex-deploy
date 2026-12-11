import FileTreeRoot from '../../../../../frontend/js/features/file-tree/components/file-tree-root'
import { EditorProviders } from '../../../helpers/editor-providers'

const CHAPTERS_EXPANDED_KEY = 'folder.chapters-folder-id.expanded'

const rootFolder = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [
      { _id: 'main-doc-id', name: 'main.tex' },
      { _id: 'refs-doc-id', name: 'refs.bib' },
    ],
    folders: [
      {
        _id: 'chapters-folder-id',
        name: 'chapters',
        docs: [
          { _id: 'intro-doc-id', name: 'intro.tex' },
          { _id: 'results-doc-id', name: 'results.tex' },
        ],
        folders: [],
        fileRefs: [],
      },
    ],
    fileRefs: [{ _id: 'logo-file-id', name: 'logo.png' }],
  },
]

function mountFileTree() {
  cy.mount(
    <div style={{ width: 400 }}>
      <EditorProviders
        rootFolder={rootFolder as any}
        projectId="123abc"
        rootDocId="main-doc-id"
        features={{} as any}
        permissionsLevel="owner"
      >
        <FileTreeRoot
          refProviders={{}}
          setRefProviderEnabled={cy.stub()}
          setStartedFreeTrial={cy.stub()}
          onSelect={cy.stub()}
          onInit={cy.stub()}
          onDelete={cy.stub()}
          isConnected
        />
      </EditorProviders>
    </div>
  )

  // the chapters folder starts collapsed
  cy.findByRole('treeitem', { name: 'chapters' }).should(
    'have.attr',
    'aria-expanded',
    'false'
  )
  cy.findByRole('treeitem', { name: 'intro.tex' }).should('not.exist')
}

describe('file tree name filter', function () {
  beforeEach(function () {
    cy.window().then(win => {
      win.metaAttributesCache.set('ol-user', { id: 'user1' })
      win.localStorage.removeItem(CHAPTERS_EXPANDED_KEY)
    })
  })

  it('shows only the matching files, with their folders open', function () {
    mountFileTree()

    cy.findByTestId('file-tree-filter').type('tex')

    cy.findByRole('treeitem', { name: 'refs.bib' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'logo.png' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByRole('treeitem', { name: 'intro.tex' })
    cy.findByRole('treeitem', { name: 'results.tex' })
    cy.findByRole('treeitem', { name: 'main.tex' })
    cy.findAllByRole('treeitem').should('have.length', 4)
    cy.get('.file-tree-filter-empty').should('not.exist')
  })

  it('matches names whatever their case', function () {
    mountFileTree()

    cy.findByTestId('file-tree-filter').type('INTRO')

    cy.findByRole('treeitem', { name: 'main.tex' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'results.tex' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByRole('treeitem', { name: 'intro.tex' })
    cy.findAllByRole('treeitem').should('have.length', 2)

    cy.findByTestId('file-tree-filter').clear()
    cy.findByTestId('file-tree-filter').type('Main.TEX')

    cy.findByRole('treeitem', { name: 'chapters' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'main.tex' })
    cy.findAllByRole('treeitem').should('have.length', 1)
  })

  it('says when no file names match', function () {
    mountFileTree()

    cy.findByTestId('file-tree-filter').type('zzz')

    cy.get('.file-tree-filter-empty').should(
      'have.text',
      'No file names match the filter.'
    )
    cy.findByRole('treeitem').should('not.exist')
  })

  it('clears with Escape, leaving the folders as they were saved', function () {
    mountFileTree()

    cy.findByTestId('file-tree-filter').type('tex')
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByRole('treeitem', { name: 'refs.bib' }).should('not.exist')

    cy.findByTestId('file-tree-filter').type('{esc}')

    cy.findByTestId('file-tree-filter').should('have.value', '')
    cy.findByRole('treeitem', { name: 'main.tex' })
    cy.findByRole('treeitem', { name: 'refs.bib' })
    cy.findByRole('treeitem', { name: 'logo.png' })
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'false'
    )
    cy.findByRole('treeitem', { name: 'intro.tex' }).should('not.exist')
    cy.findByRole('treeitem', { name: 'results.tex' }).should('not.exist')
    cy.window().then(win => {
      expect(win.localStorage.getItem(CHAPTERS_EXPANDED_KEY)).to.equal(null)
    })
  })
})
