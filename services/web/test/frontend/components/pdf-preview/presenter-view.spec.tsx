import { useState } from 'react'
import PresenterView from '@/features/pdf-preview/components/presenter-view'
import type PDFJSWrapper from '@/features/pdf-preview/util/pdf-js-wrapper'
import { requestPresenterView } from '@/features/pdf-preview/util/presenter-view'

const TOTAL_PAGES = 5

type FakeViewport = { width: number; height: number }

// A PDF of five frames that draws its page number on each page
function fakePdfDocument() {
  return {
    numPages: TOTAL_PAGES,
    getPage: (pageNumber: number) =>
      Promise.resolve({
        getViewport: ({ scale }: { scale: number }) => ({
          width: 400 * scale,
          height: 300 * scale,
        }),
        render: ({
          canvasContext,
          viewport,
        }: {
          canvasContext: CanvasRenderingContext2D
          viewport: FakeViewport
        }) => {
          canvasContext.fillStyle = '#fff'
          canvasContext.fillRect(0, 0, viewport.width, viewport.height)
          canvasContext.fillStyle = '#000'
          canvasContext.font = '200px sans-serif'
          canvasContext.fillText(`Frame ${pageNumber}`, 100, 600)
          return { promise: Promise.resolve() }
        },
        cleanup: () => true,
      }),
  }
}

function fakePdfJsWrapper() {
  const outer = document.createElement('div')
  const container = document.createElement('div')
  outer.append(container)

  return {
    container,
    viewer: { pdfDocument: fakePdfDocument() },
    eventBus: { on: () => {}, off: () => {} },
  } as unknown as PDFJSWrapper
}

// A frame of the same origin stands in for the new window
function openFakeWindow() {
  const frame = document.createElement('iframe')
  frame.dataset.testid = 'presenter-window'
  frame.style.width = '900px'
  frame.style.height = '600px'
  document.body.append(frame)
  return frame.contentWindow
}

const presenterWindow = () =>
  cy.get('iframe[data-testid="presenter-window"]').its('0.contentWindow')

const presenterBody = () =>
  cy
    .get('iframe[data-testid="presenter-window"]')
    .its('0.contentDocument.body')
    .then(body => cy.wrap(body))

function pressKey(target: Window, key: string) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
}

// Press P in the main window until the viewer's key listener, added after
// mounting, opens the presenter window
function pressOpenKey() {
  cy.window().should(win => {
    pressKey(win, 'p')
    expect(win.open).to.have.been.called
  })
}

// The same for the menu item, which sends an event to the viewer
function openFromMenu() {
  cy.window().should(win => {
    requestPresenterView()
    expect(win.open).to.have.been.called
  })
}

// Presentation mode is the PDF viewer's parent element in full screen
function setFullscreen(pdfJsWrapper: PDFJSWrapper | null) {
  const element = pdfJsWrapper?.container.parentElement ?? null
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    get: () => element,
  })
  document.dispatchEvent(new Event('fullscreenchange'))
}

function Harness({
  pdfJsWrapper,
  requestPresentationMode = () => {},
}: {
  pdfJsWrapper: PDFJSWrapper
  requestPresentationMode?: () => void
}) {
  const [page, setPage] = useState(1)

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= TOTAL_PAGES) {
      setPage(newPage)
    }
  }

  return (
    <div style={{ position: 'relative', width: 600, height: 400 }}>
      <output data-testid="main-page">{page}</output>
      <PresenterView
        pdfJsWrapper={pdfJsWrapper}
        page={page}
        totalPages={TOTAL_PAGES}
        setPage={handlePageChange}
        requestPresentationMode={requestPresentationMode}
      />
    </div>
  )
}

describe('<PresenterView />', function () {
  afterEach(function () {
    Reflect.deleteProperty(document, 'fullscreenElement')
    document
      .querySelectorAll('iframe[data-testid="presenter-window"]')
      .forEach(frame => frame.remove())
  })

  it('opens from presentation mode with P and follows the arrow keys', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow).as('open')
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)

    cy.then(() => setFullscreen(pdfJsWrapper))
    pressOpenKey()

    cy.get('@open').should('have.been.calledOnce')
    presenterBody().should('contain.text', 'Slide 1 of 5')
    presenterBody()
      .find('[data-testid="presenter-view-current"]')
      .should('have.attr', 'data-page-number', '1')
    presenterBody()
      .find('[data-testid="presenter-view-next"]')
      .should('have.attr', 'data-page-number', '2')

    presenterWindow().then(popup => pressKey(popup, 'ArrowRight'))

    cy.findByTestId('main-page').should('have.text', '2')
    presenterBody().should('contain.text', 'Slide 2 of 5')
    presenterBody()
      .find('[data-testid="presenter-view-next"]')
      .should('have.attr', 'data-page-number', '3')
    presenterBody()
      .find('[data-testid="presenter-view-next"] img')
      .should('have.attr', 'src')
      .and('match', /^data:image\/png/)
    presenterBody()
      .find('[data-testid="presenter-view-current"] img')
      .should('have.attr', 'alt', 'Current slide')

    presenterWindow().then(popup => pressKey(popup, 'ArrowLeft'))
    cy.findByTestId('main-page').should('have.text', '1')

    // P again does not open a second window
    cy.window().then(win => pressKey(win, 'p'))
    cy.get('@open').should('have.been.calledOnce')
  })

  it('stops at the last slide', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow)
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)
    openFromMenu()
    presenterBody().should('contain.text', 'Slide 1 of 5')

    for (let page = 2; page <= TOTAL_PAGES; page++) {
      presenterWindow().then(popup => pressKey(popup, 'ArrowRight'))
      cy.findByTestId('main-page').should('have.text', String(page))
    }

    presenterWindow().then(popup => pressKey(popup, 'ArrowRight'))
    cy.findByTestId('main-page').should('have.text', '5')
    presenterBody().should('contain.text', 'Slide 5 of 5')
    presenterBody().should('contain.text', 'No more slides')
    presenterBody()
      .find('[data-testid="presenter-view-next"]')
      .should('not.have.attr', 'data-page-number')
  })

  it('blanks the audience screen with B in either window', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow)
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)
    openFromMenu()
    presenterBody().should('contain.text', 'Slide 1 of 5')

    cy.findByTestId('presenter-view-blank').should('not.exist')

    presenterWindow().then(popup => pressKey(popup, 'b'))
    cy.findByTestId('presenter-view-blank').should('be.visible')
    presenterBody().should('contain.text', 'The audience screen is blank')

    presenterWindow().then(popup => pressKey(popup, 'B'))
    cy.findByTestId('presenter-view-blank').should('not.exist')
    presenterBody().should('not.contain.text', 'The audience screen is blank')

    // the button in the presenter window does the same
    presenterBody()
      .contains('button', 'Blank the audience screen')
      .then($button => $button[0].click())
    cy.findByTestId('presenter-view-blank').should('be.visible')
    presenterBody()
      .contains('button', 'Show the audience screen')
      .then($button => $button[0].click())
    cy.findByTestId('presenter-view-blank').should('not.exist')

    // B in the main window during presentation mode
    cy.then(() => setFullscreen(pdfJsWrapper))
    cy.window().then(win => pressKey(win, 'b'))
    cy.findByTestId('presenter-view-blank').should('be.visible')
    cy.window().then(win => pressKey(win, 'b'))
    cy.findByTestId('presenter-view-blank').should('not.exist')
  })

  it('shows the elapsed time and resets it', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow)
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)
    openFromMenu()

    presenterBody()
      .find('[data-testid="presenter-view-timer"]')
      .should('have.text', '00:00')
    // two seconds later
    presenterBody()
      .find('[data-testid="presenter-view-timer"]', { timeout: 6000 })
      .should($timer => {
        expect($timer.text()).to.match(/^00:0[2-5]$/)
      })

    presenterBody()
      .contains('button', 'Reset timer')
      .then($button => $button[0].click())
    presenterBody()
      .find('[data-testid="presenter-view-timer"]')
      .should('have.text', '00:00')
  })

  it('shows a message when the browser blocks the window', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').returns(null)
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)
    openFromMenu()

    cy.findByRole('alert').should(
      'contain.text',
      'The browser blocked the presenter view window'
    )
    cy.findByRole('button', { name: 'Close' }).click()
    cy.findByRole('alert').should('not.exist')
  })

  it('ends when the presenter window is closed', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow)
    })
    cy.mount(<Harness pdfJsWrapper={pdfJsWrapper} />)
    openFromMenu()

    cy.findByText('The presenter view is open in another window.')
    presenterWindow().then(popup => pressKey(popup, 'b'))
    cy.findByTestId('presenter-view-blank').should('be.visible')

    cy.get('iframe[data-testid="presenter-window"]').then($frame =>
      $frame.remove()
    )

    cy.findByTestId('presenter-view-blank').should('not.exist')
    cy.findByText('The presenter view is open in another window.').should(
      'not.exist'
    )
  })

  it('closes the presenter window when presentation mode ends', function () {
    const pdfJsWrapper = fakePdfJsWrapper()
    const requestPresentationMode = cy.stub().as('requestPresentationMode')
    cy.window().then(win => {
      cy.stub(win, 'open').callsFake(openFakeWindow)
    })
    cy.mount(
      <Harness
        pdfJsWrapper={pdfJsWrapper}
        requestPresentationMode={requestPresentationMode}
      />
    )

    cy.then(() => setFullscreen(pdfJsWrapper))
    pressOpenKey()
    presenterBody().should('contain.text', 'Slide 1 of 5')

    // browsers leave full screen when a new window opens: the presenter view
    // stays, and offers to put the slides back in full screen
    cy.then(() => setFullscreen(null))
    presenterBody().should('contain.text', 'Slide 1 of 5')
    cy.findByRole('button', { name: 'Show slides full screen' }).click()
    cy.get('@requestPresentationMode').should('have.been.calledOnce')

    cy.then(() => setFullscreen(pdfJsWrapper))
    cy.findByRole('button', { name: 'Show slides full screen' }).should(
      'not.exist'
    )
    presenterWindow().then(popup => {
      cy.spy(popup, 'close').as('close')
    })

    // leaving full screen now ends the presentation
    cy.then(() => setFullscreen(null))
    cy.get('@close').should('have.been.called')
    presenterBody()
      .find('[data-testid="presenter-view-timer"]')
      .should('not.exist')
    cy.findByText('The presenter view is open in another window.').should(
      'not.exist'
    )
  })
})
