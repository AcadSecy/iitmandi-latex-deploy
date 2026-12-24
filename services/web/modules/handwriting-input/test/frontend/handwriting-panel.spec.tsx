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
      cy.wait('@recognize').its('request.body.strokes').should('have.length', 2)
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
  })
}
