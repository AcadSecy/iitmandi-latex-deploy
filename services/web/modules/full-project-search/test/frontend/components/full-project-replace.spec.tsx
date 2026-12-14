import { SearchQuery } from '@codemirror/search'
import {
  FullProjectReplace,
  type PendingReplace,
} from '../../../frontend/js/components/full-project-replace'

const pendingReplace = (replace = 'color'): PendingReplace => ({
  query: new SearchQuery({ search: 'colour', literal: true }),
  replace,
  files: [
    {
      path: 'main.tex',
      lines: ['The colour of the sky', 'and the colour of the sea'],
      hits: [
        { lineIndex: 0, matchIndex: 4, length: 6 },
        { lineIndex: 1, matchIndex: 8, length: 6 },
      ],
    },
    {
      path: 'chapters/intro.tex',
      lines: ['A colour chart'],
      hits: [{ lineIndex: 0, matchIndex: 2, length: 6 }],
    },
  ],
})

describe('<FullProjectReplace />', function () {
  describe('confirmation', function () {
    it('shows the counts and what is replaced, without changing anything', function () {
      cy.mount(
        <FullProjectReplace
          pending={pendingReplace()}
          tracked={false}
          onConfirm={cy.stub().as('onConfirm')}
          onCancel={cy.stub().as('onCancel')}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('alertdialog').within(() => {
        cy.findByText('Replace 3 results in 2 files?')
        cy.get('.full-project-replace-preview code').should('have.length', 2)
        cy.get('.full-project-replace-preview code')
          .first()
          .should('have.text', 'colour')
        cy.get('.full-project-replace-preview code')
          .last()
          .should('have.text', 'color')
        cy.findByText('The replacements are added as tracked changes.').should(
          'not.exist'
        )
        cy.findByRole('button', { name: 'Cancel' })
        cy.findByRole('button', { name: 'Replace All' })
      })

      cy.get('@onConfirm').should('not.have.been.called')
      cy.get('@onCancel').should('not.have.been.called')
    })

    it('says when the replacements are tracked changes', function () {
      cy.mount(
        <FullProjectReplace
          pending={pendingReplace()}
          tracked
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByText('Replace 3 results in 2 files?')
      cy.findByText('The replacements are added as tracked changes.')
    })

    it('says which files the replacements are limited to', function () {
      cy.mount(
        <FullProjectReplace
          pending={{ ...pendingReplace(), fileFilter: 'chapters/**, !*.bib' }}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('alertdialog').within(() => {
        cy.findByText('Only in files matching: chapters/**, !*.bib')
      })
    })

    it('says nothing about files when every file is searched', function () {
      cy.mount(
        <FullProjectReplace
          pending={{ ...pendingReplace(), fileFilter: '' }}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByText('Replace 3 results in 2 files?')
      cy.findByText(/^Only in files matching/).should('not.exist')
    })

    it('says when the matches are deleted', function () {
      cy.mount(
        <FullProjectReplace
          pending={pendingReplace('')}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.get('.full-project-replace-preview code').should('have.length', 1)
      cy.findByText('nothing (the matches are deleted)')
    })

    it('calls onCancel when Cancel is clicked', function () {
      cy.mount(
        <FullProjectReplace
          pending={pendingReplace()}
          tracked={false}
          onConfirm={cy.stub().as('onConfirm')}
          onCancel={cy.stub().as('onCancel')}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('button', { name: 'Cancel' }).click()

      cy.get('@onCancel').should('have.been.calledOnce')
      cy.get('@onConfirm').should('not.have.been.called')
    })

    it('calls onConfirm when Replace All is clicked', function () {
      cy.mount(
        <FullProjectReplace
          pending={pendingReplace()}
          tracked={false}
          onConfirm={cy.stub().as('onConfirm')}
          onCancel={cy.stub().as('onCancel')}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('button', { name: 'Replace All' }).click()

      cy.get('@onConfirm').should('have.been.calledOnce')
      cy.get('@onCancel').should('not.have.been.called')
    })
  })

  describe('progress', function () {
    it('blocks the editor and shows how many files are done', function () {
      cy.mount(
        <FullProjectReplace
          progress={{ done: 1, total: 2 }}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('dialog').within(() => {
        cy.findByRole('heading', { name: 'Replace All' })
        cy.findByRole('status').should('have.text', 'Replacing… 1 of 2 files')
        // the dialog cannot be dismissed while files are being changed
        cy.findByRole('button', { name: 'Close' }).should('not.exist')
      })
      cy.findByRole('button', { name: 'Replace All' }).should('not.exist')
    })
  })

  describe('result', function () {
    it('shows what was replaced', function () {
      cy.mount(
        <FullProjectReplace
          result={{ replacedMatches: 3, replacedFiles: 2, failedPaths: [] }}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub()}
        />
      )

      cy.findByRole('alert')
        .should('have.class', 'notification-type-success')
        .within(() => {
          cy.findByText('Replaced 3 results in 2 files.')
          cy.findByText(/^Not changed:/).should('not.exist')
        })
    })

    it('lists the files that were not changed', function () {
      cy.mount(
        <FullProjectReplace
          result={{
            replacedMatches: 1,
            replacedFiles: 1,
            failedPaths: ['chapters/intro.tex', 'refs.bib'],
          }}
          tracked={false}
          onConfirm={cy.stub()}
          onCancel={cy.stub()}
          onDismissResult={cy.stub().as('onDismissResult')}
        />
      )

      cy.findByRole('alert')
        .should('have.class', 'notification-type-warning')
        .within(() => {
          cy.findByText('Replaced 1 result in 1 file.')
          cy.findByText('Not changed: chapters/intro.tex, refs.bib')
        })

      cy.findByRole('button', { name: 'Close' }).click()

      cy.get('@onDismissResult').should('have.been.calledOnce')
    })
  })
})
