import { fireEvent, render, screen } from '@testing-library/react'
import WelcomeMessageComponent from '../../../../../frontend/js/features/project-list/components/welcome-message'
import { expect } from 'chai'
import getMeta from '@/utils/meta'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

const WelcomeMessage = () => {
  return (
    <SplitTestProvider>
      <WelcomeMessageComponent />
    </SplitTestProvider>
  )
}

describe('<WelcomeMessage />', function () {
  let prevVariants: unknown
  let prevExposedSettings: Record<string, unknown>

  beforeEach(function () {
    prevVariants = window.metaAttributesCache.get('ol-splitTestVariants')
    prevExposedSettings = { ...getMeta('ol-ExposedSettings') }
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'import-docx': 'enabled',
    })

    Object.assign(getMeta('ol-ExposedSettings'), {
      isOverleaf: true,
      wikiEnabled: true,
      templatesEnabled: true,
      enablePandocConversions: true,
      enablePandocImports: true,
    })
  })

  afterEach(function () {
    window.metaAttributesCache.set('ol-splitTestVariants', prevVariants)
    window.metaAttributesCache.set('ol-ExposedSettings', prevExposedSettings)
  })

  it('renders welcome page correctly', function () {
    render(<WelcomeMessage />)

    screen.getByText('Welcome to Overleaf')
    screen.getByText('Create a new project')
    screen.getByText('Learn LaTeX with a tutorial')
    screen.getByText('Browse templates')
  })

  it('shows correct dropdown when clicking create a new project', function () {
    render(<WelcomeMessage />)

    const button = screen.getByRole('button', {
      name: 'Create a new project',
    })

    fireEvent.click(button)

    screen.getByText('Blank project')
    screen.getByText('Example project')
    screen.getByText('Existing project (.zip)')
    screen.getByText('Import Word document')
    screen.getByText('Import from GitHub')
    // overleaf.com has no use for a guide to importing from itself
    expect(screen.queryByText('Import from Overleaf')).to.not.exist
  })

  it('does not show the import from Word document when the feature is disabled', function () {
    getMeta('ol-ExposedSettings').enablePandocConversions = false
    getMeta('ol-ExposedSettings').enablePandocImports = false
    render(<WelcomeMessage />)

    const button = screen.getByRole('button', {
      name: 'Create a new project',
    })

    fireEvent.click(button)

    screen.getByText('Blank project')
    expect(screen.queryByText('Import Word document')).to.not.exist
  })

  it('offers PDF to LaTeX and PDF to Word only when each is enabled', function () {
    const latex = 'PDF to LaTeX (pilot)'
    const word = 'PDF to Word'
    for (const conversionPilot of [
      undefined,
      { latex: false, word: true },
      { latex: true, word: false },
    ]) {
      Object.assign(getMeta('ol-ExposedSettings'), { conversionPilot })
      const { unmount } = render(<WelcomeMessage />)
      fireEvent.click(
        screen.getByRole('button', { name: 'Create a new project' })
      )
      expect(Boolean(screen.queryByText(latex))).to.equal(
        Boolean(conversionPilot?.latex)
      )
      expect(Boolean(screen.queryByText(word))).to.equal(
        Boolean(conversionPilot?.word)
      )
      unmount()
    }
  })

  it('hides Pandoc document imports when only exports are enabled', function () {
    const prevVariants = window.metaAttributesCache.get('ol-splitTestVariants')
    const settings = getMeta('ol-ExposedSettings')
    const prevWordImport = settings.wordImport
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'import-docx': 'enabled',
      'import-markdown': 'enabled',
    })
    settings.enablePandocConversions = true
    settings.enablePandocImports = false
    settings.wordImport = false
    try {
      render(<WelcomeMessage />)
      fireEvent.click(
        screen.getByRole('button', { name: 'Create a new project' })
      )
      expect(screen.queryByText('Import Word document')).to.not.exist
      expect(screen.queryByText('Import Markdown file')).to.not.exist
    } finally {
      window.metaAttributesCache.set('ol-splitTestVariants', prevVariants)
      settings.wordImport = prevWordImport
    }
  })

  it('show the correct dropdown menu for affiliated users', function () {
    window.metaAttributesCache.set('ol-portalTemplates', [
      {
        name: 'Affiliation 1',
        url: '/edu/test-new-template',
      },
    ])

    render(<WelcomeMessage />)

    const button = screen.getByRole('button', {
      name: 'Create a new project',
    })

    fireEvent.click(button)
    // static menu
    screen.getByText('Blank project')
    screen.getByText('Example project')
    screen.getByText('Existing project (.zip)')
    screen.getByText('Import from GitHub')

    // static text for institution templates
    screen.getByText('Institution Templates')

    // dynamic menu based on portalTemplates
    const affiliationTemplate = screen.getByRole('menuitem', {
      name: 'Affiliation 1',
    })

    expect(affiliationTemplate.getAttribute('href')).to.equal(
      '/edu/test-new-template#templates'
    )
  })

  it('shows correct dropdown when clicking create a new project with a portal template', function () {
    render(<WelcomeMessage />)

    const button = screen.getByRole('button', {
      name: 'Create a new project',
    })

    fireEvent.click(button)

    screen.getByText('Blank project')
    screen.getByText('Example project')
    screen.getByText('Existing project (.zip)')
    screen.getByText('Import from GitHub')
  })

  it('shows correct link for latex tutorial menu', function () {
    render(<WelcomeMessage />)

    const link = screen.getByRole('link', {
      name: 'Learn LaTeX with a tutorial',
    })

    expect(link.getAttribute('href')).to.equal(
      '/learn/latex/Learn_LaTeX_in_30_minutes'
    )
  })

  it('shows correct link for browse templates menu', function () {
    render(<WelcomeMessage />)

    const link = screen.getByRole('link', {
      name: 'Browse templates',
    })

    expect(link.getAttribute('href')).to.equal('/templates')
  })

  describe('when not in SaaS', function () {
    beforeEach(function () {
      getMeta('ol-ExposedSettings').isOverleaf = false
    })

    it('renders welcome page correctly', function () {
      render(<WelcomeMessage />)

      screen.getByText('Welcome to Overleaf')
      screen.getByText('Create a new project')
      screen.getByText('Learn LaTeX with a tutorial')
      screen.getByText('Browse templates')
    })

    it("doesn't display github in the dropdown when clicking create a new project", function () {
      render(<WelcomeMessage />)

      const button = screen.getByRole('button', {
        name: 'Create a new project',
      })

      fireEvent.click(button)

      screen.getByText('Blank project')
      screen.getByText('Example project')
      screen.getByText('Existing project (.zip)')
      expect(screen.queryByText('Import from GitHub')).to.not.exist
    })

    it('offers to import from Overleaf in the create a new project dropdown', function () {
      render(
        <UserSettingsProvider>
          <WelcomeMessage />
        </UserSettingsProvider>
      )

      const button = screen.getByRole('button', {
        name: 'Create a new project',
      })
      fireEvent.click(button)
      fireEvent.click(screen.getByText('Import from Overleaf'))

      expect(button.getAttribute('aria-expanded')).to.equal('false')
      expect(
        screen.queryByRole('menu')?.classList.contains('show')
      ).to.not.equal(true)
      screen.getByRole('heading', { name: 'Import projects from Overleaf' })

      fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
      expect(screen.queryByRole('dialog')).to.be.null
      expect(document.activeElement).to.equal(button)
    })

    it('does not render the tutorial link when the learn wiki is not configured', function () {
      getMeta('ol-ExposedSettings').wikiEnabled = false
      render(<WelcomeMessage />)

      expect(screen.queryByText('Learn LaTeX with a tutorial')).to.not.exist
    })

    it('does not render the templates link when templates are not configured', function () {
      getMeta('ol-ExposedSettings').templatesEnabled = false
      render(<WelcomeMessage />)

      expect(screen.queryByText('Browse templates')).to.not.exist
    })
  })
})
