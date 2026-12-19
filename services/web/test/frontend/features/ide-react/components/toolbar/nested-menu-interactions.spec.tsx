import { MenuBar } from '@/shared/components/menu-bar/menu-bar'
import {
  MenuBarDropdown,
  NestedMenuBarDropdown,
} from '@/shared/components/menu-bar/menu-bar-dropdown'
import { MenuBarOption } from '@/shared/components/menu-bar/menu-bar-option'
import { EditorProviders } from '../../../../helpers/editor-providers'

// CDP coordinates are in the outer browser viewport; account for Cypress's AUT iframe scale.
function movePointerTo(element: HTMLElement) {
  const rect = element.getBoundingClientRect()
  let x = rect.left + rect.width / 2
  let y = rect.top + rect.height / 2
  let view: Window | null = element.ownerDocument.defaultView
  while (view?.frameElement) {
    const frame = view.frameElement.getBoundingClientRect()
    x = frame.left + (x * frame.width) / view.innerWidth
    y = frame.top + (y * frame.height) / view.innerHeight
    view = view.parent
  }
  return Cypress.automation('remote:debugger:protocol', {
    command: 'Input.dispatchMouseEvent',
    params: { type: 'mouseMoved', x, y },
  })
}

function NestedFixture({
  title,
  activate,
}: {
  title: string
  activate: () => void
}) {
  return (
    <EditorProviders>
      <div className="ide-redesign-main">
        <MenuBar id="interaction-menu">
          <MenuBarDropdown title="Parent" id="parent">
            <NestedMenuBarDropdown title={title} id="nested">
              <MenuBarOption title="Activate option" onClick={activate} />
            </NestedMenuBarDropdown>
          </MenuBarDropdown>
        </MenuBar>
      </div>
    </EditorProviders>
  )
}

for (const width of [390, 500, 768, 1440]) {
  for (const pointer of ['mouse', 'touch']) {
    it(`keeps ${pointer} entry and item activation usable at ${width}px`, () => {
      cy.viewport(width, 900)
      cy.clock()
      const activate = cy.stub().as('activate')
      cy.mount(<NestedFixture title="Download" activate={activate} />)
      cy.findByRole('button', { name: 'Parent' }).click()
      cy.findByRole('menuitem', { name: 'Download' }).click()
      if (pointer === 'mouse') {
        cy.findByRole('menuitem', { name: 'Download' }).then(toggle =>
          movePointerTo(toggle[0])
        )
        cy.findByRole('menuitem', { name: 'Activate option' }).then(option =>
          movePointerTo(option[0])
        )
      } else {
        cy.findByRole('menuitem', { name: 'Download' })
          .closest('li')
          .trigger('pointerleave', { pointerType: 'touch' })
      }
      cy.tick(200)
      cy.findByRole('menuitem', { name: 'Activate option' })
        .should('be.visible')
        .then(option => {
          const rect = option[0].getBoundingClientRect()
          const hit = option[0].ownerDocument.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2
          )
          expect(hit?.closest('[role="menuitem"]')).to.equal(option[0])
        })
        .click()
      cy.get('@activate').should('have.been.calledOnce')
    })
  }
}
for (const title of ['Math', 'Figure', 'PDF zoom']) {
  for (const width of [390, 1440]) {
    it(`preserves shared ${title} nested-menu selection at ${width}px`, () => {
      cy.viewport(width, 900)
      cy.mount(
        <NestedFixture title={title} activate={cy.stub().as('activate')} />
      )
      cy.findByRole('button', { name: 'Parent' }).click()
      cy.findByRole('menuitem', { name: title }).click()
      cy.get('.nested-menu-bar-menu').should(menu => {
        const rect = menu[0].getBoundingClientRect()
        expect(rect.left).to.be.at.least(0)
        expect(rect.right).to.be.at.most(width)
        if (width === 1440)
          expect(menu).to.have.attr('data-popper-placement', 'right-start')
      })
      cy.findByRole('menuitem', { name: 'Activate option' }).click()
      cy.get('@activate').should('have.been.calledOnce')
    })
  }
}
