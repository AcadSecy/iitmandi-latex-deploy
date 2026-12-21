import { useEffect } from 'react'
import { GlobalToasts } from '@/features/ide-react/components/global-toasts'
import useConvertProject from '@/features/ide-react/hooks/use-convert-project'
import { location } from '@/shared/components/location'
import { OpenDocuments } from '@/features/ide-react/editor/open-documents'
import {
  EditorProviders,
  PROJECT_ID,
} from '../../../../helpers/editor-providers'
import { showConnectionRestoredToast } from '@/features/ide-react/components/connection-restored-toast'

function Request({
  type,
  ready,
}: {
  type: 'markdown' | 'html'
  ready?: Promise<void>
}) {
  const convert = useConvertProject(
    type,
    {
      awaitBufferedOps: () => ready ?? Promise.resolve(),
    } as unknown as OpenDocuments,
    () => ({ rootDocId: null, rootResourcePath: 'main.tex' })
  )
  return (
    <>
      <button onClick={convert}>Convert</button>
      <GlobalToasts />
    </>
  )
}

for (const type of ['markdown', 'html'] as const) {
  for (const status of [422, 500]) {
    it(`${type} handles HTTP ${status} through the real request hook`, () => {
      cy.intercept(
        'GET',
        `**/project/${PROJECT_ID}/download/conversion/${type}?*`,
        {
          statusCode: status,
          body: { error: 'First line\n' + 'x'.repeat(5000) },
        }
      ).as('conversion')
      cy.mount(
        <EditorProviders>
          <Request type={type} />
        </EditorProviders>
      )
      cy.findByRole('button', { name: 'Convert' }).click()
      cy.wait('@conversion')
      cy.get('.global-toasts [role="alert"]').should('be.visible')
      if (status === 422) {
        cy.get('summary').click()
        cy.get('pre code').should(
          'have.text',
          'First line\n' + 'x'.repeat(5000)
        )
      } else cy.get('details').should('not.exist')
    })
  }
  it(`${type} navigates to the prepared conversion URL`, () => {
    cy.intercept(
      'GET',
      `**/project/${PROJECT_ID}/download/conversion/${type}?*`,
      { body: { downloadUrl: '/prepared-export.zip' } }
    ).as('conversion')
    cy.stub(location, 'assign').as('navigate')
    cy.mount(
      <EditorProviders>
        <Request type={type} />
      </EditorProviders>
    )
    cy.findByRole('button', { name: 'Convert' }).click()
    cy.wait('@conversion')
    cy.get('@navigate').should(
      'have.been.calledWith',
      new URL('/prepared-export.zip', window.location.origin).toString()
    )
    cy.get('.global-toasts [role="alert"]').should('not.exist')
  })
}

it('shows and clears preparation feedback while buffered edits are pending', () => {
  let finish!: () => void
  const ready = new Promise<void>(resolve => {
    finish = resolve
  })
  cy.intercept(
    'GET',
    `**/project/${PROJECT_ID}/download/conversion/markdown?*`,
    { body: { downloadUrl: '/prepared-export.zip' } }
  ).as('conversion')
  cy.stub(location, 'assign').as('navigate')
  cy.clock()
  cy.mount(
    <EditorProviders>
      <Request type="markdown" ready={ready} />
    </EditorProviders>
  )
  cy.findByRole('button', { name: 'Convert' }).click()
  cy.tick(2100)
  cy.get('.global-toasts [role="alert"]').should('contain.text', 'Preparing')
  cy.then(() => {
    finish()
  })
  cy.get('@navigate').should('have.been.calledOnce')
  cy.get('.global-toasts [role="alert"]').should('not.exist')
})

function Restored() {
  useEffect(() => {
    showConnectionRestoredToast()
  }, [])
  return <GlobalToasts />
}
it('keeps an unrelated connection notification within a narrow viewport', () => {
  cy.viewport(390, 900)
  cy.mount(<Restored />)
  cy.get('.global-toasts [role="alert"]').should(alert => {
    const r = alert[0].getBoundingClientRect()
    expect(r.left).to.be.at.least(0)
    expect(r.right).to.be.at.most(390)
  })
})
