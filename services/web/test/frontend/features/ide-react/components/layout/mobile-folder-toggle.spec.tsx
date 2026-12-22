import { EditorProviders } from '../../../../helpers/editor-providers'
import { FileTreeProvider } from '../../../file-tree/helpers/file-tree-provider'
import {
  LayoutProvider,
  useLayoutContext,
} from '@/shared/context/layout-context'
import MobilePaneSwitcher from '@/features/ide-react/components/layout/mobile-pane-switcher'
import { useMobileEditorLayout } from '@/features/ide-react/hooks/use-mobile-editor-layout'
import FileTreeFolder from '@/features/file-tree/components/file-tree-folder'
import FileTreeDoc from '@/features/file-tree/components/file-tree-doc'
import type { Folder } from '@ol-types/folder'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'

const rootFolder: Folder[] = [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [{ _id: '_root_doc_id', name: 'main.tex' }],
    fileRefs: [{ _id: 'file-1', name: 'figure.png', hash: 'abc123' }],
    folders: [
      {
        _id: 'folder-1',
        name: 'chapters',
        docs: [{ _id: 'doc-chapter-1', name: 'chapter1.tex' }],
        fileRefs: [],
        folders: [],
      },
    ],
  },
]

function MobileFolderHarness() {
  const { pane, setPane, isMobile } = useMobileEditorLayout()
  const { view, setView } = useLayoutContext()
  const [chapters] = rootFolder[0].folders

  return (
    <div
      className="ide-redesign-main"
      data-mobile-pane={isMobile ? pane : undefined}
      style={{ height: 400 }}
    >
      {isMobile && <MobilePaneSwitcher pane={pane} onSelect={setPane} />}
      <button onClick={() => setView('pdf')}>Switch to PDF</button>
      <output data-testid="pane">{pane}</output>
      <output data-testid="view">{view ?? 'null'}</output>
      <PanelGroup direction="horizontal" className="ide-redesign-inner">
        <Panel className="mobile-files-panel" defaultSize={30}>
          <FileTreeProvider>
            <ul role="tree">
              <FileTreeFolder
                name={chapters.name}
                id={chapters._id}
                folders={chapters.folders}
                docs={chapters.docs}
                files={chapters.fileRefs}
              />
              <FileTreeDoc name="main.tex" id="_root_doc_id" />
              <FileTreeDoc name="figure.png" id="file-1" isFile />
            </ul>
          </FileTreeProvider>
        </Panel>
        <PanelResizeHandle />
        <Panel className="mobile-editor-and-pdf-panel">
          <PanelGroup direction="horizontal">
            <Panel className="mobile-code-panel">Code content</Panel>
            <PanelResizeHandle />
            <Panel className="ide-redesign-pdf-container">PDF content</Panel>
          </PanelGroup>
        </Panel>
      </PanelGroup>
    </div>
  )
}

function mountHarness() {
  cy.mount(
    <EditorProviders providers={{ LayoutProvider }} rootFolder={rootFolder}>
      <MobileFolderHarness />
    </EditorProviders>
  )
}

describe('Mobile folder expand and collapse', function () {
  it('stays on the Files pane when expanding, collapsing and selecting a folder', function () {
    cy.viewport(390, 844)
    mountHarness()

    cy.findByRole('button', { name: 'Files' }).click()
    cy.findByTestId('pane').should('have.text', 'files')
    cy.get('.ide-redesign-main').should('have.attr', 'data-mobile-pane', 'files')

    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'false'
    )
    cy.findByLabelText('Expand').click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-selected',
      'true'
    )
    cy.findByTestId('pane').should('have.text', 'files')
    cy.get('.ide-redesign-main').should('have.attr', 'data-mobile-pane', 'files')
    cy.findByRole('treeitem', { name: 'chapter1.tex' }).should('be.visible')

    cy.findByLabelText('Collapse').click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'false'
    )
    cy.findByTestId('pane').should('have.text', 'files')
    cy.get('.ide-redesign-main').should('have.attr', 'data-mobile-pane', 'files')
    cy.findByRole('treeitem', { name: 'chapter1.tex' }).should('not.exist')

    cy.findByRole('treeitem', { name: 'chapters' }).click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-selected',
      'true'
    )
    cy.findByTestId('pane').should('have.text', 'files')
    cy.get('.ide-redesign-main').should('have.attr', 'data-mobile-pane', 'files')
  })

  it('still switches to Code when selecting a doc or binary file on mobile', function () {
    cy.viewport(390, 844)
    mountHarness()

    cy.findByRole('button', { name: 'Files' }).click()
    cy.findByRole('treeitem', { name: 'main.tex' }).click()
    cy.findByTestId('pane').should('have.text', 'code')

    cy.findByRole('button', { name: 'Files' }).click()
    cy.findByRole('treeitem', { name: 'figure.png' }).click()
    cy.findByTestId('pane').should('have.text', 'code')
  })

  it('keeps the current view when clicking a folder on desktop', function () {
    cy.viewport(1440, 900)
    mountHarness()

    cy.findByTestId('view').should('have.text', 'editor')
    cy.findByLabelText('Expand').click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByTestId('view').should('have.text', 'editor')

    cy.findByRole('treeitem', { name: 'figure.png' }).click()
    cy.findByTestId('view').should('have.text', 'file')
    cy.findByLabelText('Collapse').click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'false'
    )
    cy.findByTestId('view').should('have.text', 'file')

    cy.findByRole('button', { name: 'Switch to PDF' }).click()
    cy.findByTestId('view').should('have.text', 'pdf')
    cy.findByLabelText('Expand').click()
    cy.findByRole('treeitem', { name: 'chapters' }).should(
      'have.attr',
      'aria-expanded',
      'true'
    )
    cy.findByTestId('view').should('have.text', 'pdf')

    cy.findByRole('treeitem', { name: 'main.tex' }).click()
    cy.findByTestId('view').should('have.text', 'editor')
  })
})
