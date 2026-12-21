import { useEffect } from 'react'
import { GlobalToasts } from '@/features/ide-react/components/global-toasts'
import { showExportDocumentError } from '@/features/ide-react/components/toolbar/export-document-toasts'
import { pressKey } from '../../../../helpers/press-key'

// Parent effect runs after GlobalToasts installs its event listeners.
function ToastFixture({ message }: { message?: string }) {
  useEffect(() => {
    showExportDocumentError(message)
  }, [message])
  return <GlobalToasts />
}

const detailedMessage = `First line\nSecond line\n${'x'.repeat(5000)}`
for (const width of [390, 500, 768, 1440]) {
  for (const detailed of [false, true]) {
    it(`contains ${detailed ? 'detailed' : 'generic'} export feedback at ${width}px`, () => {
      cy.viewport(width, 900)
      cy.mount(
        <ToastFixture message={detailed ? detailedMessage : undefined} />
      )
      cy.get('.global-toasts [role="alert"]').should('be.visible')
      if (detailed) {
        cy.contains('summary', 'Conversion error details').click()
        cy.get('.global-toasts pre code').should('have.text', detailedMessage)
        cy.get('.global-toasts pre').should(pre => {
          const element = pre[0]
          expect(element.clientHeight).to.be.at.least(
            parseFloat(getComputedStyle(element).lineHeight)
          )
          expect(element.scrollWidth).to.be.at.most(element.clientWidth)
        })
      }
      cy.get('.global-toasts [role="alert"]').then(alert => {
        const elements = [alert[0], ...alert.find('pre, details, button')]
        cy.writeFile(
          `${Cypress.config('screenshotsFolder')}/toast-${width}-${detailed}.json`,
          elements.map(element => {
            const rect = element.getBoundingClientRect()
            const style = getComputedStyle(element)
            return {
              tag: element.tagName,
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
              minWidth: style.minWidth,
              maxWidth: style.maxWidth,
              whiteSpace: style.whiteSpace,
              overflow: style.overflow,
              flexShrink: style.flexShrink,
            }
          })
        )
      })
      cy.screenshot(`toast-${width}-${detailed}`, { capture: 'viewport' })
      cy.get('.global-toasts [role="alert"]').should(alert => {
        for (const element of [
          alert[0],
          ...alert.find('pre, details, button'),
        ]) {
          const rect = element.getBoundingClientRect()
          expect(rect.left).to.be.at.least(0)
          expect(rect.right).to.be.at.most(width)
        }
      })
      cy.findByRole('button', { name: 'Close' }).then(button => {
        const rect = button[0].getBoundingClientRect()
        const hit = button[0].ownerDocument.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2
        )
        expect(hit?.closest('button')).to.equal(button[0])
      })
      cy.findByRole('button', { name: 'Close' }).click()
      cy.get('.global-toasts [role="alert"]').should('not.exist')
      /* Keyboard dismissal is exercised independently below. */
    })
  }
}

it('auto-dismisses generic feedback after five seconds', () => {
  cy.clock()
  cy.mount(<ToastFixture />)
  cy.get('.global-toasts [role="alert"]').should('exist')
  cy.tick(5500)
  cy.get('.global-toasts [role="alert"]').should('not.exist')
})

it('keeps detailed feedback and supports native details keyboard activation', () => {
  cy.clock()
  cy.mount(<ToastFixture message={detailedMessage} />)
  cy.get('summary')
    .then(summary => summary[0].focus())
    .should('have.focus')
  pressKey('Enter')
  cy.get('details').should('have.attr', 'open')
  cy.tick(6000)
  cy.get('.global-toasts [role="alert"]').should('exist')
})

for (const width of [390, 500, 768, 1440]) {
  it(`allows keyboard dismissal independently of geometry at ${width}px`, () => {
    cy.viewport(width, 900)
    cy.mount(<ToastFixture message={detailedMessage} />)
    cy.findByRole('button', { name: 'Close' }).focus().should('have.focus')
    pressKey('Enter')
    cy.get('.global-toasts [role="alert"]').should('not.exist')
  })
}
