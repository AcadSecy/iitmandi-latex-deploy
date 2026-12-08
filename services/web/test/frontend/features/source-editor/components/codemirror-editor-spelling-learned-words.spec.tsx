import { mockScope } from '../helpers/mock-scope'
import {
  EditorProviders,
  makeProjectProvider,
} from '../../../helpers/editor-providers'
import CodeMirrorEditor from '../../../../../frontend/js/features/source-editor/components/codemirror-editor'
import { TestContainer } from '../helpers/test-container'
import PackageVersions from '../../../../../app/src/infrastructure/PackageVersions'
import { mockProject } from '../helpers/mock-project'
import { learnedWords } from '@/features/source-editor/extensions/spelling/learned-words'

const content = `
\\documentclass{}

\\title{}
\\author{}

\\begin{document}
\\maketitle

\\begin{abstract}
\\end{abstract}

\\section{}

\\end{document}`

describe('Spell check: learned words and the keyboard shortcut', function () {
  // Misspelled in en_US, as in codemirror-editor-spellchecker-client.spec.tsx
  const misspelled = 'theatr'
  // Learned in an earlier session, so it reaches the worker at start-up. Each
  // test learns its own word: every editor on the page shares one word cache,
  // so a word removed in one test is still cached as misspelled in the next.
  const learnedPerTest = ['hyperplasmotron', 'quarvelintosk', 'zentrabulomix']
  let testIndex = 0
  let learned: string
  let originalLearnedWords: Set<string>

  beforeEach(function () {
    learned = learnedPerTest[testIndex++ % learnedPerTest.length]
    cy.then(() => {
      originalLearnedWords = learnedWords.global
      learnedWords.global = new Set([learned])
    })
    cy.window().then(win => {
      win.metaAttributesCache.set('ol-preventCompileOnLoad', true)
      win.metaAttributesCache.set(
        'ol-dictionariesRoot',
        `js/dictionaries/${PackageVersions.version.dictionaries}/`
      )
      win.metaAttributesCache.set('ol-baseAssetPath', '/__cypress/src/')
      win.metaAttributesCache.set('ol-languages', [
        { code: 'en_US', dic: 'en_US', name: 'English (American)' },
      ])
    })

    cy.interceptEvents()

    const scope = mockScope(content)
    const project = mockProject({ spellCheckLanguage: 'en_US' })

    cy.mount(
      <TestContainer>
        <EditorProviders
          scope={scope}
          providers={{ ProjectProvider: makeProjectProvider(project) }}
        >
          <CodeMirrorEditor />
        </EditorProviders>
      </TestContainer>
    )

    cy.get('.cm-line').eq(13).as('line')
    cy.get('@line').click()
    cy.get('@line').type(`${learned} ${misspelled}`)
    cy.get('@line')
      .find('.ol-cm-spelling-error', { timeout: 10000 })
      .should('have.length', 1)
      .and('have.text', misspelled)
  })

  afterEach(function () {
    cy.then(() => {
      learnedWords.global = originalLearnedWords
    })
  })

  it('flags a learned word again as soon as it is removed from the dictionary', function () {
    // What the dictionary modal sends after a successful /spelling/unlearn
    cy.window().then(win => {
      win.dispatchEvent(
        new win.CustomEvent('editor:remove-learned-word', { detail: learned })
      )
    })

    cy.get('@line')
      .find('.ol-cm-spelling-error', { timeout: 10000 })
      .should('have.length', 2)
    cy.get('@line').contains('.ol-cm-spelling-error', learned)
  })

  it('opens the spelling menu with Ctrl+Space in a flagged word', function () {
    cy.get('@line').type('{ctrl} ')
    cy.get('.ol-cm-spelling-context-menu-tooltip').should('be.visible')
  })

  it('opens the spelling menu with Alt+Space in a flagged word', function () {
    cy.get('@line').type('{alt} ')
    cy.get('.ol-cm-spelling-context-menu-tooltip').should('be.visible')
  })
})
