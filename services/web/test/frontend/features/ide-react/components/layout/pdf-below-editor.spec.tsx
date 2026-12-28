import MainLayout from '@/features/ide-react/components/layout/main-layout'
import { LayoutProvider } from '@/shared/context/layout-context'
import { EditorProviders } from '../../../../helpers/editor-providers'
import { withTestContainerErrorBoundary } from '../../../../helpers/error-boundary'
import { mockScope } from '../../../source-editor/helpers/mock-scope'

const TestLayout = withTestContainerErrorBoundary(function EditorLayout() {
  return (
    <div style={{ height: '100vh' }}>
      <MainLayout />
    </div>
  )
})

const editorAndPdfGroup = '.mobile-editor-and-pdf-panel > [data-panel-group-id]'
const divider = `${editorAndPdfGroup} > .horizontal-resize-handle-wrapper > [data-panel-resize-handle-id]`
const belowEditorSizesKey =
  'react-resizable-panels:ide-redesign-editor-and-pdf-panel-group-below'

function mountEditor() {
  cy.mount(
    <EditorProviders providers={{ LayoutProvider }} scope={mockScope()}>
      <TestLayout />
    </EditorProviders>
  )
}

function paneRects(doc: Document) {
  const editor = doc.querySelector('.mobile-code-panel')!
  const pdf = doc.querySelector('.ide-redesign-pdf-container')!
  return {
    editor: editor.getBoundingClientRect(),
    pdf: pdf.getBoundingClientRect(),
  }
}

function chooseLayout(name: string) {
  cy.findByRole('button', { name: 'Layout options' }).click()
  cy.findByRole('menuitem', { name }).click()
}

function expectActiveLayout(name: string) {
  cy.findByRole('button', { name: 'Layout options' }).click()
  cy.findByRole('menuitem', { name }).should(
    'have.attr',
    'aria-current',
    'true'
  )
  cy.findByRole('button', { name: 'Layout options' }).click()
}

function expectSideBySide() {
  cy.get(editorAndPdfGroup).should(
    'have.attr',
    'data-panel-group-direction',
    'horizontal'
  )
  cy.document().should(doc => {
    const { editor, pdf } = paneRects(doc)
    expect(pdf.left).to.be.at.least(editor.right)
    expect(pdf.top).to.be.closeTo(editor.top, 1)
    expect(pdf.height).to.be.closeTo(editor.height, 1)
  })
}

function expectPdfBelowEditor() {
  cy.get(editorAndPdfGroup).should(
    'have.attr',
    'data-panel-group-direction',
    'vertical'
  )
  cy.document().should(doc => {
    const { editor, pdf } = paneRects(doc)
    expect(editor.height).to.be.greaterThan(0)
    expect(pdf.height).to.be.greaterThan(0)
    expect(pdf.top).to.be.at.least(editor.bottom)
    expect(pdf.left).to.be.closeTo(editor.left, 1)
    expect(pdf.width).to.be.closeTo(editor.width, 1)
  })
}

// drags the divider by a number of pixels (negative is up)
function dragDivider(byY: number) {
  cy.get(divider).then(handle => {
    const { left, top, height } = handle[0].getBoundingClientRect()
    // away from the toggle and SyncTeX buttons on the divider
    const clientX = left + 40
    const clientY = top + height / 2
    const pointer = {
      eventConstructor: 'PointerEvent',
      isPrimary: true,
      pointerId: 1,
      button: 0,
      buttons: 1,
      clientX,
    }
    // at the same place, as a button covers the middle
    cy.wrap(handle).trigger('pointerdown', 40, height / 2, {
      ...pointer,
      clientY,
    })
    cy.get('body').trigger('pointermove', {
      ...pointer,
      clientY: clientY + byY / 2,
      force: true,
    })
    cy.get('body').trigger('pointermove', {
      ...pointer,
      clientY: clientY + byY,
      force: true,
    })
    cy.get('body').trigger('pointerup', {
      ...pointer,
      buttons: 0,
      clientY: clientY + byY,
      force: true,
    })
  })
}

describe('PDF below editor layout', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-compileSettings', {
      compileTimeout: 240,
    })
    cy.interceptEvents()
    cy.interceptMetadata()
  })

  it('stacks the PDF below the editor, resizes vertically and keeps the choice on reload', function () {
    cy.viewport(1000, 1300)
    mountEditor()

    // the default layout is unchanged
    expectSideBySide()
    expectActiveLayout('Split view')

    chooseLayout('PDF below editor')
    expectPdfBelowEditor()
    expectActiveLayout('PDF below editor')
    cy.findByRole('button', { name: 'Layout options' }).click()
    cy.findByRole('menuitem', { name: 'Split view' }).should(
      'have.attr',
      'aria-current',
      'false'
    )
    cy.findByRole('button', { name: 'Layout options' }).click()

    // dragging the divider resizes both panes vertically
    cy.window().should(win => {
      expect(win.localStorage.getItem(belowEditorSizesKey)).to.be.a('string')
    })
    cy.document().then(doc => {
      const before = paneRects(doc)
      const savedBefore = window.localStorage.getItem(belowEditorSizesKey)
      dragDivider(-150)
      cy.document().should(current => {
        const after = paneRects(current)
        expect(after.editor.height).to.be.closeTo(before.editor.height - 150, 4)
        expect(after.pdf.height).to.be.closeTo(before.pdf.height + 150, 4)
        expect(after.editor.width).to.be.closeTo(before.editor.width, 1)
        expect(after.pdf.width).to.be.closeTo(before.pdf.width, 1)
      })
      expectPdfBelowEditor()
      // wait for the panel library to save the new sizes
      cy.window().should(win => {
        expect(win.localStorage.getItem(belowEditorSizesKey)).not.to.equal(
          savedBefore
        )
      })

      // reloading keeps the layout and its sizes
      cy.document().then(draggedDoc => {
        const dragged = paneRects(draggedDoc)
        mountEditor()
        expectPdfBelowEditor()
        expectActiveLayout('PDF below editor')
        cy.document().should(current => {
          expect(paneRects(current).editor.height).to.be.closeTo(
            dragged.editor.height,
            2
          )
        })

        // side by side keeps its own sizes
        chooseLayout('Split view')
        expectSideBySide()
        cy.document().should(current => {
          const { editor, pdf } = paneRects(current)
          expect(editor.width).to.be.closeTo(pdf.width, 2)
        })

        // and the stacked sizes come back when chosen again
        chooseLayout('PDF below editor')
        expectPdfBelowEditor()
        cy.document().should(current => {
          expect(paneRects(current).editor.height).to.be.closeTo(
            dragged.editor.height,
            2
          )
        })
      })
    })
  })

  it('switches between editor only, PDF only and PDF below editor', function () {
    window.localStorage.setItem('ui.pdf-below-editor', 'true')
    cy.viewport(1000, 1300)
    mountEditor()
    expectPdfBelowEditor()

    chooseLayout('Editor only')
    expectActiveLayout('Editor only')
    cy.get('.ide-redesign-pdf-container').should(pdf => {
      expect(pdf[0].getBoundingClientRect().height).to.equal(0)
    })

    chooseLayout('PDF only')
    expectActiveLayout('PDF only')
    cy.get('.mobile-code-panel').should('not.be.visible')

    chooseLayout('PDF below editor')
    expectPdfBelowEditor()
  })

  it('keeps the phone layout unchanged at 375 pixels wide', function () {
    window.localStorage.setItem('ui.pdf-below-editor', 'true')
    cy.viewport(375, 812)
    mountEditor()

    cy.get('.ide-redesign-main').should('have.attr', 'data-mobile-pane', 'code')
    cy.get(editorAndPdfGroup)
      .should('have.attr', 'data-panel-group-direction', 'horizontal')
      .and('not.have.class', 'ide-redesign-pdf-below-editor')
    cy.get('[data-panel-id="ide-redesign-editor-panel"]').should('exist')
    cy.get('[data-panel-id="ide-redesign-pdf-panel"]').should('exist')

    cy.get('.mobile-code-panel').should('be.visible')
    cy.get('.ide-redesign-pdf-container').should('not.be.visible')
    cy.get(editorAndPdfGroup).then(group => {
      cy.get('.mobile-code-panel').should(panel => {
        expect(panel[0].getBoundingClientRect().width).to.be.closeTo(
          group[0].getBoundingClientRect().width,
          1
        )
      })
    })

    cy.findByRole('group', { name: 'Layout options' }).within(() => {
      cy.findByRole('button', { name: 'PDF' }).click()
    })
    cy.get('.ide-redesign-pdf-container').should('be.visible')
    cy.get('.mobile-code-panel').should('not.be.visible')

    cy.window().then(win => {
      expect(win.localStorage.getItem(belowEditorSizesKey)).to.equal(null)
    })
  })
})
