import CodemirrorEditor from '@/features/source-editor/components/codemirror-editor'
import getMeta from '@/utils/meta'
import PackageVersions from '../../../../app/src/infrastructure/PackageVersions'
import { EditorProviders } from '../../../../test/frontend/helpers/editor-providers'
import { mockScope } from '../../../../test/frontend/features/source-editor/helpers/mock-scope'
import { TestContainer } from '../../../../test/frontend/features/source-editor/helpers/test-container'
import { OPEN_HANDWRITING_EVENT } from '../../frontend/js/components/handwriting-controller'

const LATEX = 'x^{2}+\\frac{1}{9}'

function openPanel() {
  cy.window().then(win => {
    // the real one, so that the screenshots show what a reader sees
    win.metaAttributesCache.set(
      'ol-mathJaxPath',
      `/__cypress/src/js/libs/mathjax-${PackageVersions.version.mathjax}/tex-svg.js`
    )
    Object.assign(getMeta('ol-ExposedSettings'), { handwritingEnabled: true })
    cy.mount(
      <TestContainer>
        <EditorProviders scope={mockScope('Area: ')}>
          <CodemirrorEditor />
        </EditorProviders>
      </TestContainer>
    )
    cy.get('.cm-content').should('exist')
    cy.then(() => win.dispatchEvent(new CustomEvent(OPEN_HANDWRITING_EVENT)))
  })
}

function write(points: [number, number][]) {
  const at = ([x, y]: [number, number]) =>
    [x, y, { pointerId: 1, eventConstructor: 'PointerEvent' }] as const
  cy.get('.handwriting-canvas').then(([canvas]) => {
    // Cypress events belong to no real pointer, so there is none to capture
    canvas.setPointerCapture = () => {}
  })
  cy.get('.handwriting-canvas').trigger('pointerdown', ...at(points[0]))
  for (const point of points.slice(1)) {
    cy.get('.handwriting-canvas').trigger('pointermove', ...at(point))
  }
  cy.get('.handwriting-canvas').trigger('pointerup', ...at(points[0]))
}

// A page of notes: one formula in the left half, one in the right half
function photo() {
  const canvas = document.createElement('canvas')
  canvas.width = 800
  canvas.height = 300
  const context = canvas.getContext('2d')!
  context.fillStyle = '#eee'
  context.fillRect(0, 0, 800, 300)
  context.fillStyle = '#123'
  context.font = 'italic 90px serif'
  context.fillText('x + 1', 60, 170)
  context.fillText('y = 2', 460, 170)
  return Cypress.Buffer.from(
    canvas.toDataURL('image/png').split(',')[1],
    'base64'
  )
}

// x and y are parts of the photo's size at that moment. Stay away from its
// edges: the drag before can still change that size.
function point(type: string, x: number, y: number) {
  cy.get('.handwriting-photo').then(photo => {
    const { width, height } = photo[0].getBoundingClientRect()
    cy.wrap(photo).trigger(type, width * x, height * y, {
      pointerId: 1,
      eventConstructor: 'PointerEvent',
    })
  })
}

// The JSON of the file part, between the form's own lines
function sentInk({ headers, body }: { headers: object; body: unknown }) {
  expect(headers).to.have.property('content-type')
  expect(JSON.stringify(headers)).to.contain('multipart/form-data')
  const form =
    typeof body === 'string'
      ? body
      : new TextDecoder().decode(body as ArrayBuffer)
  return JSON.parse(form.slice(form.indexOf('{'), form.lastIndexOf('}') + 1))
}

for (const [size, width, height] of [
  ['desktop', 1280, 800],
  ['phone', 360, 740],
] as const) {
  describe(`handwriting panel (${size})`, function () {
    beforeEach(function () {
      cy.viewport(width, height)
      cy.interceptEvents()
      cy.intercept('POST', '**/handwriting/recognize', {
        latex: LATEX,
        confidence: 0.4,
        unsure: [[15, 16]],
        others: ['x^{2}+\\frac{1}{g}', 'X^{2}+\\frac{1}{9}'],
      }).as('recognize')
      openPanel()
    })

    function fits() {
      cy.findByRole('dialog').then(([dialog]) => {
        expect(dialog.scrollWidth).to.be.at.most(dialog.clientWidth)
        for (const control of dialog.querySelectorAll('button, canvas')) {
          const { left, right } = control.getBoundingClientRect()
          expect(left, control.outerHTML).to.be.at.least(0)
          expect(right, control.outerHTML).to.be.at.most(width)
        }
      })
    }

    it('reads the writing, marks what is doubtful and takes another reading', function () {
      write([
        [40, 60],
        [70, 90],
        [100, 120],
      ])
      write([
        [100, 60],
        [40, 120],
      ])
      cy.wait('@recognize').then(({ request }) => {
        expect(sentInk(request).strokes).to.have.length(2)
      })
      cy.findByRole('dialog').within(() => {
        cy.get('mark').should('have.text', '9')
        cy.get('.handwriting-preview svg').scrollIntoView()
        cy.get('.handwriting-preview svg').should('be.visible')
        cy.get('.handwriting-reading svg').should('have.length', 3)
      })
      fits()
      cy.screenshot(`handwriting-${size}-write`, { overwrite: true })
      cy.findByRole('button', { name: 'x^{2}+\\frac{1}{g}' }).click()
      cy.findByLabelText('LaTeX (you can edit it)').should(
        'have.value',
        'x^{2}+\\frac{1}{g}'
      )
      cy.findByRole('dialog').findByRole('button', { name: 'Insert' }).click()
      cy.get('.cm-content').should('contain.text', '\\frac{1}{g}')
    })

    it('makes room for the next line of working', function () {
      write([
        [40, 215],
        [120, 215],
      ])
      cy.get('.handwriting-canvas')
        .invoke('outerHeight')
        .should('be.closeTo', 305, 3)
    })

    it('reads the part of a photo that is picked', function () {
      cy.findByLabelText('Photo').click({ force: true })
      cy.get('input[type=file]').selectFile(
        { contents: photo(), fileName: 'notes.png', mimeType: 'image/png' },
        { force: true }
      )
      cy.wait('@recognize').then(({ request }) => {
        const { strokes, picture } = sentInk(request)
        expect(strokes).to.equal(undefined)
        expect(picture.width).to.equal(800)
        expect(picture.height).to.equal(300)
      })
      // With the answer the panel grows, and a scrollbar can make the photo smaller
      cy.get('.handwriting-reading svg').should('have.length', 3)
      cy.get('.handwriting-preview svg').should('exist')
      cy.get('.handwriting-photo').then(([canvas]) => {
        canvas.setPointerCapture = () => {}
      })
      point('pointerdown', 0.55, 0.2)
      point('pointermove', 0.9, 0.7)
      point('pointerup', 0.9, 0.7)
      cy.wait('@recognize').then(({ request }) => {
        const { picture } = sentInk(request)
        // 0.35 by 0.5 of the photo. It is drawn again during the drag, and can
        // then be a scrollbar narrower than at the start.
        expect(picture.width).to.be.within(274, 322)
        expect(picture.height).to.be.within(144, 166)
      })
      cy.get('.handwriting-preview svg').scrollIntoView()
      cy.get('.handwriting-preview svg').should('be.visible')
      fits()
      cy.screenshot(`handwriting-${size}-photo`, { overwrite: true })
    })

    it('says so when the file is not a picture', function () {
      cy.findByLabelText('Photo').click({ force: true })
      cy.get('input[type=file]').selectFile(
        {
          contents: Cypress.Buffer.from('not a picture'),
          fileName: 'notes.png',
          mimeType: 'image/png',
        },
        { force: true }
      )
      cy.findByRole('alert').should('be.visible')
      cy.findByRole('dialog')
        .findByRole('button', { name: 'Insert' })
        .should('be.disabled')
    })
  })
}
