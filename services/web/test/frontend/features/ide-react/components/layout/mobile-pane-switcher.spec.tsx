import { pressKey } from '../../../../helpers/press-key'
import { EditorProviders } from '../../../../helpers/editor-providers'
import { LayoutProvider } from '@/shared/context/layout-context'
import MobilePaneSwitcher from '@/features/ide-react/components/layout/mobile-pane-switcher'
import { useMobileEditorLayout } from '@/features/ide-react/hooks/use-mobile-editor-layout'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import MainLayout from '@/features/ide-react/components/layout/main-layout'
import { SocketIOMock } from '@/ide/connection/SocketIoShim'
import { Socket } from '@/features/ide-react/connection/types/socket'
import { withTestContainerErrorBoundary } from '../../../../helpers/error-boundary'
import { mockScope } from '../../../source-editor/helpers/mock-scope'

function MobileLayoutHarness() {
  const { pane, setPane, isMobile } = useMobileEditorLayout()
  return (
    <div
      className="ide-redesign-main"
      data-mobile-pane={isMobile ? pane : undefined}
      style={{ height: 400 }}
    >
      {isMobile && <MobilePaneSwitcher pane={pane} onSelect={setPane} />}
      <output>{pane}</output>
      <PanelGroup direction="horizontal" className="ide-redesign-inner">
        <Panel className="mobile-files-panel" defaultSize={15}>
          Files content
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

describe('Mobile pane selection', function () {
  it('defaults to Code and switches between PDF, Files and Code', function () {
    cy.viewport(390, 844)
    cy.mount(
      <EditorProviders providers={{ LayoutProvider }}>
        <MobileLayoutHarness />
      </EditorProviders>
    )

    cy.findByRole('button', { name: 'Code' }).should(
      'have.attr',
      'aria-pressed',
      'true'
    )
    cy.findByRole('button', { name: 'Recompile' })
      .should('be.visible')
      .then(button => {
        expect(button[0].getBoundingClientRect().height).to.be.at.least(44)
      })
    cy.contains('Code content').should('be.visible')
    cy.contains('Files content').should('not.be.visible')
    cy.contains('PDF content').should('not.be.visible')
    for (const label of ['PDF', 'Files', 'Code']) {
      cy.findByRole('button', { name: label }).click()
      cy.findByRole('button', { name: label }).should(
        'have.attr',
        'aria-pressed',
        'true'
      )
      if (label === 'Code') {
        cy.findByRole('button', { name: 'Recompile' })
          .should('be.visible')
          .then(button => {
            expect(button[0].getBoundingClientRect().height).to.be.at.least(44)
          })
      } else {
        cy.findByRole('button', { name: 'Recompile' }).should('not.exist')
      }
      cy.get('output').should('have.text', label.toLowerCase())
      cy.get('[aria-pressed="true"]').should('have.length', 1)
      cy.contains(`${label} content`).should('be.visible')
      for (const other of ['PDF', 'Files', 'Code'].filter(
        other => other !== label
      )) {
        cy.contains(`${other} content`).should('not.be.visible')
        cy.contains(`${other} content`).should('exist')
      }
      cy.findByRole('button', { name: label }).then(button => {
        expect(button[0].getBoundingClientRect().height).to.be.at.least(44)
        expect(button[0].getBoundingClientRect().width).to.be.at.least(44)
      })
      cy.get('.ide-redesign-inner').then(group => {
        cy.contains<HTMLElement>(`${label} content`).then(panel => {
          expect(panel[0].getBoundingClientRect().width).to.be.closeTo(
            group[0].getBoundingClientRect().width,
            1
          )
        })
      })
    }
  })

  it('only shows the switcher below 768px, without resetting selection', function () {
    cy.viewport(768, 844)
    cy.mount(
      <EditorProviders providers={{ LayoutProvider }}>
        <MobileLayoutHarness />
      </EditorProviders>
    )
    cy.findByRole('group', { name: 'Layout options' }).should('not.exist')
    cy.contains('Files content').should('be.visible')
    cy.contains('Code content').should('be.visible')
    cy.contains('PDF content').should('be.visible')

    cy.viewport(767, 844)
    cy.findByRole('button', { name: 'Files' }).click()
    cy.viewport(1024, 844)
    cy.findByRole('group', { name: 'Layout options' }).should('not.exist')
    cy.get('output').should('have.text', 'files')

    cy.viewport(390, 844)
    cy.findByRole('button', { name: 'Files' }).should(
      'have.attr',
      'aria-pressed',
      'true'
    )
  })

  it('supports keyboard activation', function () {
    cy.viewport(390, 844)
    cy.mount(
      <EditorProviders providers={{ LayoutProvider }}>
        <MobileLayoutHarness />
      </EditorProviders>
    )
    cy.findByRole('button', { name: 'PDF' }).focus().should('have.focus')
    pressKey('Enter')
    cy.get('output').should('have.text', 'pdf')
    cy.findByRole('button', { name: 'Files' }).focus().should('have.focus')
    pressKey('Space')
    cy.get('output').should('have.text', 'files')
  })
})

describe('Connection notices on a phone', function () {
  it('are on the screen and leave Files, Code and PDF free', function () {
    cy.viewport(390, 844)
    cy.mount(
      <main id="ide-root">
        <div className="global-alerts">
          <div className="notification-list">
            <div className="notification" role="alert">
              Lost Connection
            </div>
          </div>
        </div>
      </main>
    )
    cy.findByRole('alert').should(([notice]) => {
      const { top, bottom } = notice.getBoundingClientRect()
      expect(bottom).to.be.at.most(844)
      expect(top).to.be.above(422)
    })
  })
})

const TestMainLayout = withTestContainerErrorBoundary(function EditorLayout() {
  return (
    <div style={{ height: '100vh' }}>
      <MainLayout />
    </div>
  )
})

describe('Chat on a phone', function () {
  const user = { id: 'other', first_name: 'Asha', email: 'asha@example.com' }

  function mountEditor({
    isRestrictedTokenMember = false,
    anonymous = false,
  } = {}) {
    const socket = new SocketIOMock()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-anonymous', anonymous)
    window.metaAttributesCache.set('ol-compileSettings', {
      compileTimeout: 240,
    })
    cy.interceptEvents()
    cy.interceptMetadata()
    cy.intercept('GET', '/project/*/messages*', {
      body: [{ id: 'old', content: 'An older message', timestamp: 1e12, user }],
    })
    cy.mount(
      <EditorProviders
        providers={{ LayoutProvider }}
        scope={mockScope()}
        socket={socket as any as Socket}
        isRestrictedTokenMember={isRestrictedTokenMember}
      >
        <TestMainLayout />
      </EditorProviders>
    )
    return socket
  }

  for (const width of [320, 360, 390]) {
    it(`has a tab of its own and fills the screen at ${width}px`, function () {
      cy.viewport(width, 740)
      const socket = mountEditor()

      cy.findByRole('button', { name: 'Chat' }).then(() => {
        for (const id of ['new-1', 'new-2']) {
          socket.emitToClient('new-chat-message', {
            id,
            content: `Message ${id}`,
            timestamp: Date.now(),
            user,
          })
        }
      })

      // everything in the row can be reached on a single line, even with 99+ unread
      cy.findByRole('button', { name: 'Chat 2' }).should('be.visible')
      cy.get('.mobile-pane-switcher-row button').should(buttons => {
        expect(buttons).to.have.length(5)
        let right = 0
        for (const button of buttons.toArray()) {
          const rect = button.getBoundingClientRect()
          expect(rect.width).to.be.at.least(44)
          expect(rect.height).to.be.at.least(44)
          expect(rect.height).to.be.at.most(48)
          expect(rect.left).to.be.at.least(right - 1)
          expect(button.scrollWidth).to.be.at.most(button.clientWidth + 1)
          right = rect.right
        }
        expect(right).to.be.at.most(width)
      })
      cy.findByRole('button', { name: 'Chat 2' }).then(button => {
        for (let i = 3; i <= 100; i++) {
          socket.emitToClient('new-chat-message', {
            id: `new-${i}`,
            content: `Message new-${i}`,
            timestamp: Date.now(),
            user,
          })
        }
        expect(button).to.exist
      })
      cy.findByRole('button', { name: 'Chat 99+' }).should('be.visible')
      cy.get('.mobile-pane-switcher-row button').should(buttons => {
        expect(buttons).to.have.length(5)
        let right = 0
        for (const button of buttons.toArray()) {
          const rect = button.getBoundingClientRect()
          expect(rect.width).to.be.at.least(44)
          expect(rect.height).to.be.at.least(44)
          expect(rect.height).to.be.at.most(48)
          expect(rect.left).to.be.at.least(right - 1)
          expect(button.scrollWidth).to.be.at.most(button.clientWidth + 1)
          right = rect.right
        }
        expect(right).to.be.at.most(width)
      })
      cy.findByRole('button', { name: 'Chat 99+' }).should(([button]) => {
        const textNode = button.firstChild!
        const badge = button.querySelector('.badge')!
        const range = document.createRange()
        range.selectNodeContents(textNode)
        const textRect = range.getBoundingClientRect()
        const badgeRect = badge.getBoundingClientRect()
        expect(badgeRect.left).to.be.at.least(textRect.right - 1)
        expect(badgeRect.top).to.be.lessThan(textRect.bottom)
        expect(badgeRect.bottom).to.be.greaterThan(textRect.top)
      })

      cy.findByRole('button', { name: 'Chat 99+' }).click()
      cy.findByRole('button', { name: 'Chat' }).should(
        'have.attr',
        'aria-pressed',
        'true'
      )
      cy.findByText('Message new-100').should('be.visible')
      cy.get('.chat').should(([chat]) => {
        const { left, right, bottom } = chat.getBoundingClientRect()
        expect(right - left).to.be.closeTo(width, 2)
        expect(bottom).to.be.at.most(740)
      })
      cy.findByRole('textbox', { name: /message/i }).should('be.visible')
      cy.get('.chat-panel .rail-panel-header-button-subdued').should(
        'not.be.visible'
      )

      cy.findByRole('button', { name: 'Files' }).click()
      cy.get('.chat').should('not.be.visible')
      cy.findByRole('tree').should('be.visible')
      cy.findByRole('button', { name: 'Code' }).click()
      cy.get('.mobile-code-panel').should('be.visible')
    })
  }

  it('is left out for people who came by a view link', function () {
    cy.viewport(390, 844)
    mountEditor({ isRestrictedTokenMember: true })
    cy.findByRole('button', { name: 'Files' }).should('be.visible')
    cy.findByRole('button', { name: /Chat/ }).should('not.exist')
  })

  it('is left out for an anonymous viewer even without restricted token status', function () {
    cy.viewport(390, 844)
    mountEditor({ isRestrictedTokenMember: false, anonymous: true })
    cy.findByRole('button', { name: 'Files' }).should('be.visible')
    cy.findByRole('button', { name: /Chat/ }).should('not.exist')
  })
})
