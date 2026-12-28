import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import NewProjectButton from '../../../../../frontend/js/features/project-list/components/new-project-button'
import { renderWithProjectListContext } from '../helpers/render-with-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import getMeta from '@/utils/meta'

describe('<NewProjectButton />', function () {
  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  describe('for every user (affiliated and non-affiliated)', function () {
    beforeEach(function () {
      Object.assign(getMeta('ol-ExposedSettings'), {
        isOverleaf: false,
        templateLinks: [
          {
            name: 'Journal articles',
            url: '/gallery/tagged/academic-journal',
          },
          {
            name: 'View All',
            url: '/latex/templates',
          },
        ],
      })

      renderWithProjectListContext(
        <UserSettingsProvider>
          <NewProjectButton id="test" />
        </UserSettingsProvider>
      )

      const newProjectButton = screen.getByRole('button', {
        name: 'New project',
      })
      fireEvent.click(newProjectButton)
    })

    it('shows the correct dropdown menu', function () {
      // Section headers
      screen.getByText('Import')
      screen.getByText('Templates')

      // Items
      screen.getByText('Blank project')
      screen.getByText('Existing project (.zip)')
      screen.getByText('Example project')
      expect(screen.queryByText('Word document')).to.be.null

      // "More templates" trigger is present (templateLinks exist in beforeEach)
      screen.getByText('More templates')

      // Template links are NOT directly visible — they're inside the sub-dropdown
      expect(screen.queryByText('Journal articles')).to.be.null
      expect(screen.queryByText('View All')).to.be.null
    })

    it('shows template links in More templates sub-dropdown on hover', async function () {
      const moreTrigger = screen.getByRole('menuitem', {
        name: 'More templates',
      })
      fireEvent.mouseEnter(moreTrigger)
      // After hovering the trigger, template links should appear
      await screen.findByText('Journal articles')
      screen.getByText('View All')
    })

    it('opens with the More templates sub-dropdown closed again', async function () {
      const newProject = screen.getByRole('button', { name: 'New project' })
      const more = screen.getByRole('menuitem', { name: 'More templates' })
      fireEvent.click(more)
      await waitFor(() => expect(more.ariaExpanded).to.equal('true'))
      fireEvent.click(newProject)
      fireEvent.click(newProject)
      await waitFor(() =>
        expect(
          screen.getByRole('menuitem', { name: 'More templates' }).ariaExpanded
        ).to.equal('false')
      )
    })

    it('open new project modal when clicking at Blank project', function () {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Blank project' }))

      screen.getByLabelText(/Project name/i)
    })

    it('open new project modal when clicking at Example project', function () {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Example project' }))

      screen.getByLabelText(/Project name/i)
    })

    it('opens the import guide from the menu', async function () {
      fireEvent.click(
        screen.getByRole('menuitem', { name: 'Import from Overleaf' })
      )

      screen.getByRole('heading', {
        name: 'Import projects from Overleaf',
      })
      await screen.findByRole('button', { name: 'Select a .zip file' })
    })

    it('close the new project modal when clicking at the top right "x" button', function () {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Blank project' }))
      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))

      expect(screen.queryByRole('dialog')).to.be.null
    })

    it('close the new project modal when clicking at the Cancel button', function () {
      fireEvent.click(screen.getByRole('menuitem', { name: 'Blank project' }))
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByRole('dialog')).to.be.null
    })

    it('closes the dropdown menu when opening a dialog and returns focus to the button when closed', function () {
      const newProjectButton = screen.getByRole('button', {
        name: 'New project',
      })
      expect(newProjectButton.getAttribute('aria-expanded')).to.equal('true')

      fireEvent.click(screen.getByRole('menuitem', { name: 'Blank project' }))

      expect(newProjectButton.getAttribute('aria-expanded')).to.equal('false')
      expect(
        screen.queryByRole('menu')?.classList.contains('show')
      ).to.not.equal(true)

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

      expect(screen.queryByRole('dialog')).to.be.null
      expect(document.activeElement).to.equal(newProjectButton)
    })
  })

  describe('on overleaf.com', function () {
    // Meta is shared by every test in the run, so put the setting back
    let isOverleaf: boolean

    beforeEach(function () {
      isOverleaf = getMeta('ol-ExposedSettings').isOverleaf
      getMeta('ol-ExposedSettings').isOverleaf = true
    })

    afterEach(function () {
      getMeta('ol-ExposedSettings').isOverleaf = isOverleaf
    })

    it('does not offer to import from Overleaf', function () {
      renderWithProjectListContext(<NewProjectButton id="test" />)

      fireEvent.click(screen.getByRole('button', { name: 'New project' }))

      screen.getByText('Existing project (.zip)')
      expect(screen.queryByText('Import from Overleaf')).to.be.null
    })
  })

  describe('for affiliated user with custom templates', function () {
    beforeEach(function () {
      Object.assign(getMeta('ol-ExposedSettings'), {
        templateLinks: [
          {
            name: 'Journal articles',
            url: '/gallery/tagged/academic-journal',
          },
          {
            name: 'View All',
            url: '/latex/templates',
          },
        ],
      })

      window.metaAttributesCache.set('ol-portalTemplates', [
        {
          name: 'Affiliation 1',
          url: '/edu/test-new-template',
        },
      ])
    })

    it('shows the correct dropdown menu', function () {
      renderWithProjectListContext(<NewProjectButton id="test" />)

      const newProjectButton = screen.getByRole('button', {
        name: 'New project',
      })

      fireEvent.click(newProjectButton)
      // Section headers
      screen.getByText('Import')
      screen.getByText('Templates')

      // Items
      screen.getByText('Blank project')
      screen.getByText('Existing project (.zip)')
      screen.getByText('Example project')
      expect(screen.queryByText('Word document')).to.be.null

      // dynamic menu based on portalTemplates
      const affiliationTemplate = screen.getByRole('menuitem', {
        name: 'Affiliation 1 Template',
      })
      expect(affiliationTemplate.getAttribute('href')).to.equal(
        '/edu/test-new-template#templates'
      )

      // "More templates" trigger is present (templateLinks exist in beforeEach)
      screen.getByText('More templates')

      // Template links are NOT directly visible — they're inside the sub-dropdown
      expect(screen.queryByText('Journal articles')).to.be.null
      expect(screen.queryByText('View All')).to.be.null
    })
  })

  describe('Pandoc import gating', function () {
    let prevVariants: unknown
    let prevConversions: boolean
    let prevImports: boolean | undefined
    let prevWordImport: boolean | undefined

    beforeEach(function () {
      const settings = getMeta('ol-ExposedSettings')
      prevVariants = window.metaAttributesCache.get('ol-splitTestVariants')
      prevConversions = settings.enablePandocConversions
      prevImports = settings.enablePandocImports
      prevWordImport = settings.wordImport
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'import-docx': 'enabled',
        'import-markdown': 'enabled',
      })
      settings.wordImport = false
    })

    afterEach(function () {
      const settings = getMeta('ol-ExposedSettings')
      window.metaAttributesCache.set('ol-splitTestVariants', prevVariants)
      settings.enablePandocConversions = prevConversions
      settings.enablePandocImports = prevImports
      settings.wordImport = prevWordImport
    })

    it('hides Pandoc imports when only exports are enabled', function () {
      const settings = getMeta('ol-ExposedSettings')
      settings.enablePandocConversions = true
      settings.enablePandocImports = false

      renderWithProjectListContext(<NewProjectButton id="test" />)
      fireEvent.click(screen.getByRole('button', { name: 'New project' }))

      expect(screen.queryByText('Word document')).to.be.null
      expect(screen.queryByText('Markdown document')).to.be.null
    })

    it('shows Pandoc imports when enablePandocImports is true', function () {
      const settings = getMeta('ol-ExposedSettings')
      settings.enablePandocConversions = true
      settings.enablePandocImports = true

      renderWithProjectListContext(<NewProjectButton id="test" />)
      fireEvent.click(screen.getByRole('button', { name: 'New project' }))

      screen.getByText('Word document')
      screen.getByText('Markdown document')
    })
  })
})
