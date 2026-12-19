import { Toolbar } from '@/features/ide-react/components/toolbar/toolbar'
import { LayoutProvider } from '@/shared/context/layout-context'
import { EditorProviders } from '../../../../helpers/editor-providers'
import { useMobileEditorLayout } from '@/features/ide-react/hooks/use-mobile-editor-layout'
import { pressKey } from '../../../../helpers/press-key'

function RealToolbar() {
  const { isMobile } = useMobileEditorLayout()
  return (
    <div className="ide-redesign-main">
      <Toolbar mobile={isMobile} />
    </div>
  )
}

function mountToolbar() {
  window.metaAttributesCache.set('ol-anonymous', false)
  window.metaAttributesCache.set('ol-splitTestVariants', {
    'export-markdown': 'enabled',
    'export-html': 'enabled',
    'export-docx': 'enabled',
  })
  cy.mount(
    <EditorProviders providers={{ LayoutProvider }}>
      <RealToolbar />
    </EditorProviders>
  )
}

function recordBounds(elements: JQuery<HTMLElement>, width: number) {
  const measurements = [...elements].map(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      text: element.textContent,
      viewportWidth: element.ownerDocument.defaultView?.innerWidth,
      left: rect.left,
      right: rect.right,
      width: rect.width,
      top: rect.top,
      bottom: rect.bottom,
      height: rect.height,
      viewportHeight: element.ownerDocument.defaultView?.innerHeight,
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      placement: element.getAttribute('data-popper-placement'),
      position: style.position,
      minWidth: style.minWidth,
      whiteSpace: style.whiteSpace,
      transform: style.transform,
    }
  })
  cy.writeFile(
    `${Cypress.config('screenshotsFolder')}/menu-${width}.json`,
    measurements
  )
}

for (const width of [390, 500, 768, 1440]) {
  describe(`conversion Download at ${width}px`, () => {
    beforeEach(() => {
      cy.viewport(width, 900)
      mountToolbar()
    })

    it('keeps the submenu and every registered download item within the viewport', () => {
      cy.findByRole('button', { name: 'File' }).click()
      cy.findByRole('menuitem', { name: 'Download' }).click()
      cy.findByRole('menuitem', { name: /Export as Markdown/ }).should(
        'be.visible'
      )
      cy.findByRole('menuitem', { name: /Export as HTML/ }).should('be.visible')
      cy.findByRole('menuitem', { name: /Download as source/ }).should(
        'be.visible'
      )
      cy.findByRole('menuitem', { name: /Download as PDF/ }).should('exist')
      cy.findByRole('menuitem', { name: /Download for arXiv/ }).should(
        'be.visible'
      )
      cy.findByRole('menuitem', {
        name: /Export as Word|Export as DOCX/i,
      }).should('exist')
      cy.get('.dropend > .dropdown-menu.show')
        .should('have.length', 1)
        .then(menu => {
          recordBounds(menu.add(menu.find('[role="menuitem"]')), width)
        })
      cy.screenshot(`download-${width}`, { capture: 'viewport' })
      cy.get('.dropend > .dropdown-menu.show').should(menu => {
        for (const element of [menu[0], ...menu.find('[role="menuitem"]')]) {
          const rect = element.getBoundingClientRect()
          expect(rect.width).to.be.greaterThan(0)
          expect(rect.left).to.be.at.least(0)
          expect(rect.right).to.be.at.most(width)
        }
      })
    })

    it('supports Enter opening and records Escape focus without assuming arrow-right support', () => {
      cy.findByRole('button', { name: 'File' }).focus()
      pressKey('Enter')
      cy.findByRole('menuitem', { name: 'Download' }).focus()
      pressKey('Enter')
      cy.findByRole('menuitem', { name: /Export as Markdown/ })
        .should('be.visible')
        .focus()
        .should('have.focus')
      pressKey('Escape')
      cy.document().then(doc =>
        cy.writeFile(
          `${Cypress.config('screenshotsFolder')}/keyboard-${width}.json`,
          {
            active: doc.activeElement?.outerHTML,
            openMenus: doc.querySelectorAll('.dropdown-menu.show').length,
          }
        )
      )
    })
  })
}
