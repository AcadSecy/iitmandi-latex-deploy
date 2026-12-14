import PdfSynctexControls from '../../../../frontend/js/features/pdf-preview/components/pdf-synctex-controls'
import { FOLLOW_CURSOR_STORAGE_KEY } from '../../../../frontend/js/features/pdf-preview/hooks/use-pdf-follow-cursor'
import { useDetachCompileContext as useCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { useFileTreeData } from '../../../../frontend/js/shared/context/file-tree-data-context'
import { LayoutContextValue } from '../../../../frontend/js/shared/context/layout-context'
import { useEffect } from 'react'
import {
  EditorProviders,
  makeEditorOpenDocProvider,
} from '../../helpers/editor-providers'
import { mockScope } from './scope'
import { FindResult } from '@/features/file-tree/util/path'

const mockHighlights = [
  {
    page: 8,
    h: 85.03936,
    v: 509.999878,
    width: 441.921265,
    height: 8.855677,
  },
]

const mockPosition = {
  page: 1,
  offset: { top: 10, left: 10 },
  pageSize: { height: 500, width: 500 },
}

const mockSelectedEntities = [{ type: 'doc' }] as FindResult[]

const switchName = 'PDF follows the cursor'

function WithPosition() {
  const { setPosition } = useCompileContext()

  // mock PDF scroll position update
  useEffect(() => {
    setPosition(mockPosition)
  }, [setPosition])

  return null
}

function WithSelectedEntities() {
  const { setSelectedEntities } = useFileTreeData()

  useEffect(() => {
    setSelectedEntities(mockSelectedEntities)
  }, [setSelectedEntities])

  return null
}

function mountControls(layoutContext?: Partial<LayoutContextValue>) {
  cy.interceptCompile()

  const providers = {
    EditorOpenDocProvider: makeEditorOpenDocProvider({
      openDocName: 'main.tex',
      currentDocumentId: '_root_doc_id' as any,
      currentDocument: {
        doc_id: 'test-doc',
        getSnapshot: () => 'some doc content',
        hasBufferedOps: () => false,
        on: () => {},
        off: () => {},
        leaveAndCleanUpPromise: () => Promise.resolve(),
      } as any,
    }),
  }

  cy.mount(
    <EditorProviders
      scope={mockScope()}
      providers={providers}
      layoutContext={layoutContext}
    >
      <WithPosition />
      <WithSelectedEntities />
      <textarea aria-label="Source" />
      <PdfSynctexControls />
    </EditorProviders>
  )

  cy.waitForCompile()
}

// mock an editor cursor position update
function moveCursor(row: number, column: number) {
  cy.window().then(win => {
    win.dispatchEvent(
      new CustomEvent('cursor:editor:update', { detail: { row, column } })
    )
  })
}

// one cursor update per character, at a steady typing pace
function typeOnLine(row: number, fromColumn: number, characters: number) {
  for (let i = 1; i <= characters; i++) {
    moveCursor(row, fromColumn + i)
    cy.tick(100)
  }
}

function expectSyncRequests(count: number) {
  // leave time for a request that should not have been sent to show up
  cy.wait(500)
  cy.get('@syncCode.all').should('have.length', count)
}

describe('PDF follows the cursor', function () {
  beforeEach(function () {
    window.metaAttributesCache.set('ol-project_id', 'test-project')
    window.metaAttributesCache.set('ol-preventCompileOnLoad', false)
    window.localStorage.removeItem(FOLLOW_CURSOR_STORAGE_KEY)
    cy.interceptEvents()
    cy.intercept(
      { pathname: '/project/*/sync/code' },
      { body: { pdf: mockHighlights } }
    ).as('syncCode')
  })

  afterEach(function () {
    window.localStorage.removeItem(FOLLOW_CURSOR_STORAGE_KEY)
  })

  it('is off by default and sends no request when the cursor moves', function () {
    mountControls()

    cy.findByRole('button', { name: switchName }).should(
      'have.attr',
      'aria-pressed',
      'false'
    )

    cy.clock()
    moveCursor(100, 10)
    cy.tick(3000)
    moveCursor(150, 0)
    typeOnLine(150, 0, 30)
    cy.tick(3000)

    expectSyncRequests(0)
  })

  it('follows a resting cursor once per line without taking the focus', function () {
    mountControls()

    cy.findByRole('button', { name: switchName }).click()
    cy.findByRole('button', { name: switchName }).should(
      'have.attr',
      'aria-pressed',
      'true'
    )
    cy.window().then(win => {
      expect(win.localStorage.getItem(FOLLOW_CURSOR_STORAGE_KEY)).to.equal(
        'true'
      )
    })

    cy.findByRole('textbox', { name: 'Source' }).focus()

    cy.clock()

    // the cursor rests on a new line
    moveCursor(100, 10)
    cy.tick(900)
    expectSyncRequests(0)
    cy.tick(100)
    cy.wait('@syncCode')
      .its('request.query')
      .should('include', { line: '101', column: '10' })
    cy.focused().should('have.attr', 'aria-label', 'Source')

    // typing 30 characters on the line that was followed sends nothing more
    typeOnLine(100, 10, 30)
    cy.tick(5000)
    expectSyncRequests(1)

    // typing 30 characters on a new line sends one request
    moveCursor(120, 0)
    typeOnLine(120, 0, 30)
    // nothing yet: the cursor has not rested for a second (this also gives the
    // page real time to take in the last cursor position, as a real second would)
    expectSyncRequests(1)
    cy.tick(5000)
    cy.wait('@syncCode').its('request.query.line').should('eq', '121')
    expectSyncRequests(2)
    cy.focused().should('have.attr', 'aria-label', 'Source')
  })

  it('remembers the switch and stops following when it is turned off', function () {
    window.localStorage.setItem(FOLLOW_CURSOR_STORAGE_KEY, 'true')

    mountControls()

    cy.findByRole('button', { name: switchName })
      .should('have.attr', 'aria-pressed', 'true')
      .click()
    cy.findByRole('button', { name: switchName }).should(
      'have.attr',
      'aria-pressed',
      'false'
    )
    cy.window().then(win => {
      expect(win.localStorage.getItem(FOLLOW_CURSOR_STORAGE_KEY)).to.equal(null)
    })

    cy.clock()
    moveCursor(100, 10)
    cy.tick(3000)
    moveCursor(140, 0)
    cy.tick(3000)

    expectSyncRequests(0)
  })

  it('does not follow while the PDF pane is hidden', function () {
    window.localStorage.setItem(FOLLOW_CURSOR_STORAGE_KEY, 'true')

    mountControls({ pdfLayout: 'flat', view: 'editor' })

    cy.findByRole('button', { name: switchName }).should(
      'have.attr',
      'aria-pressed',
      'true'
    )

    cy.clock()
    moveCursor(100, 10)
    cy.tick(3000)
    moveCursor(140, 0)
    cy.tick(3000)

    expectSyncRequests(0)
  })
})
