import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { expect } from 'chai'
import { render, screen, fireEvent } from '@testing-library/react'
import {
  OLDropdown,
  OLDropdownHeader,
  OLDropdownItem,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import DefaultNavbar from '@/shared/components/navbar/default-navbar'
import Pagination from '@/shared/components/pagination-cep'
import { ToolbarLogos } from '@/features/ide-react/components/toolbar/logos'
import { IntegrationLinkingWidget } from '@/features/settings/components/linking/integration-widget'
import OLAutocomplete from '@/shared/components/ol/ol-autocomplete'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserProvider } from '@/shared/context/user-context'

const WEB_ROOT = path.resolve(__dirname, '../../../..')
const COLORS_SCSS = path.join(
  WEB_ROOT,
  'frontend/stylesheets/foundations/colors.scss'
)

function readStylesheet(relPath: string) {
  return fs.readFileSync(
    path.join(WEB_ROOT, 'frontend/stylesheets', relPath),
    'utf8'
  )
}

function loadAxeSource() {
  const requireFromAddon = createRequire(
    require.resolve('@storybook/addon-a11y/package.json')
  )
  return fs.readFileSync(
    requireFromAddon.resolve('axe-core/axe.min.js'),
    'utf8'
  )
}

function loadColorTokens() {
  const scss = fs.readFileSync(COLORS_SCSS, 'utf8')
  const map: Record<string, string> = {}
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    map[match[1]] = match[2].trim()
  }
  const resolve = (name: string): string => {
    const val = map[name]
    if (!val) throw new Error(`Unknown color token: ${name}`)
    return val.startsWith('$') ? resolve(val.slice(1)) : val
  }
  return Object.fromEntries(Object.keys(map).map(key => [key, resolve(key)]))
}

function contrastRatio(fgHex: string, bgHex: string) {
  const lum = (hex: string) => {
    const raw = hex.replace('#', '')
    const full =
      raw.length === 3
        ? raw
            .split('')
            .map(ch => ch + ch)
            .join('')
        : raw
    const [r, g, b] = [0, 2, 4].map(i => {
      const c = parseInt(full.slice(i, i + 2), 16) / 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const l1 = lum(fgHex)
  const l2 = lum(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

describe('browser accessibility audit fixes', function () {
  const axeSource = loadAxeSource()

  it('passes axe-core on grouped OLAutocomplete listbox with Hindi, long labels, special characters, expandUp, empty items, and create option', async function () {
    const items = [
      { value: 'doi', label: 'DOI <a&b> "c"', group: 'Common' },
      { value: 'note', label: 'टिप्पणी '.repeat(35).trim(), group: 'अन्य' },
      { value: 'url', label: 'URL [x+y]*?', group: 'अन्य' },
    ]
    const winOpts = {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    }

    for (const expandUp of [false, true]) {
      const created: string[] = []
      const { container, unmount } = render(
        <OLAutocomplete
          label="Add field"
          onChange={v => created.push(v)}
          items={items}
          isOpen
          expandUp={expandUp}
          allowCreate
        />
      )
      const input = screen.getByRole('combobox', { name: 'Add field' })
      expect(input.getAttribute('aria-expanded')).to.equal('true')

      const win = container.ownerDocument.defaultView as Window & {
        eval: (src: string) => void
        axe?: {
          run: (
            node: Node,
            opts: object
          ) => Promise<{ violations: Array<{ id: string }> }>
        }
      }
      if (!win.axe) win.eval(axeSource)

      const groupedResult = await win.axe!.run(container, winOpts)
      expect(
        groupedResult.violations.map(v => v.id),
        `expandUp=${expandUp}: ${JSON.stringify(groupedResult.violations, null, 2)}`
      ).to.deep.equal([])

      fireEvent.change(input, { target: { value: 'u' } })
      expect(container.querySelectorAll('.dropdown-divider')).to.have.length(1)
      expect(container.querySelectorAll('[role="separator"]')).to.have.length(0)

      const createResult = await win.axe!.run(container, winOpts)
      expect(
        createResult.violations.map(v => v.id),
        `expandUp=${expandUp} create: ${JSON.stringify(createResult.violations, null, 2)}`
      ).to.deep.equal([])

      const createOption = screen.getByRole('option', { name: /\+ Create 'u'/ })
      expect(createOption.textContent).to.equal("+ Create 'u'")
      fireEvent.click(createOption)
      expect(created).to.deep.equal(['u'])

      const longHindi = `शोध_${'क'.repeat(180)}<>&"`
      fireEvent.change(input, { target: { value: longHindi } })
      expect(container.querySelectorAll('.dropdown-divider')).to.have.length(0)
      const longResult = await win.axe!.run(container, winOpts)
      expect(
        longResult.violations.map(v => v.id),
        `expandUp=${expandUp} long Hindi: ${JSON.stringify(longResult.violations, null, 2)}`
      ).to.deep.equal([])
      unmount()
    }

    const empty = render(
      <OLAutocomplete
        label="Empty list"
        onChange={() => {}}
        items={[]}
        isOpen
        allowCreate
      />
    )
    fireEvent.change(screen.getByRole('combobox', { name: 'Empty list' }), {
      target: { value: 'हिन्दी' },
    })
    expect(
      empty.container.querySelectorAll('.dropdown-divider')
    ).to.have.length(0)
    empty.unmount()
  })

  it('renders OLDropdownHeader as presentation when it is an li inside a menu', function () {
    render(
      <OLDropdown show>
        <OLDropdownMenu>
          <OLDropdownHeader>Section</OLDropdownHeader>
          <li role="none">
            <OLDropdownItem href="/one">One</OLDropdownItem>
          </li>
        </OLDropdownMenu>
      </OLDropdown>
    )

    const header = screen.getByText('Section')
    expect(header.tagName).to.equal('LI')
    expect(header.getAttribute('role')).to.equal('presentation')
  })

  it('exposes expanded state on DefaultNavbar toggle while keeping its default label', function () {
    render(
      <SplitTestProvider>
        <DefaultNavbar
          title="Portal"
          canDisplayAdminMenu={false}
          canDisplayAdminRedirect={false}
          canDisplayProjectUrlLookup={false}
          canDisplaySplitTestMenu={false}
          canDisplaySurveyMenu={false}
          canDisplayScriptLogMenu={false}
          canDisplayInstanceStats={false}
          enableUpgradeButton={false}
          suppressNavbarRight={false}
          suppressNavContentLinks={false}
          showSubscriptionLink={false}
          showSignUpLink={false}
          currentUrl="/learn"
          adminUrl=""
          items={[]}
        />
      </SplitTestProvider>
    )

    const toggle = screen.getByRole('button', { name: 'Toggle navigation' })
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
  })

  it('uses aria-current="page" without aria-label on a bare span in pagination-cep across page limits', function () {
    const single = render(
      <Pagination currentPage={1} totalPages={1} onPageChange={() => {}} />
    )
    expect(single.container.innerHTML).to.equal('')
    single.unmount()

    for (const [currentPage, totalPages] of [
      [1, 2],
      [2, 4],
      [5, 10],
      [4, 4],
      [100000, 100000],
    ]) {
      const { container, unmount } = render(
        <Pagination
          currentPage={currentPage}
          totalPages={totalPages}
          onPageChange={() => {}}
        />
      )
      const current = container.querySelector('[aria-current="page"]')
      expect(current).to.not.equal(null)
      expect(current?.getAttribute('aria-label')).to.equal(null)
      expect(current?.textContent).to.include(String(currentPage))
      unmount()
    }
  })

  it('names the editor toolbar home link directly and hides the empty logo span', function () {
    const { container } = render(<ToolbarLogos />)
    const link = screen.getByRole('link', { name: 'Back to your projects' })
    expect(link.getAttribute('href')).to.equal('/project')
    const logo = container.querySelector('.toolbar-ol-logo')
    expect(logo?.getAttribute('aria-label')).to.equal(null)
    expect(logo?.getAttribute('aria-hidden')).to.equal('true')
  })

  it('renders IntegrationLinkingWidget title as an h3 so headings stay in order under h2', function () {
    render(
      <UserProvider>
        <IntegrationLinkingWidget
          id="demo-integration"
          logo={null}
          title="Demo Integration"
          description="Desc"
          helpPath="/learn"
          hasFeature
          linkPath="/link"
          unlinkPath="/unlink"
          unlinkConfirmationTitle="Unlink"
          unlinkConfirmationText="Sure?"
        />
      </UserProvider>
    )

    const heading = screen.getByRole('heading', {
      level: 3,
      name: 'Demo Integration',
    })
    expect(heading.className).to.include('h4')
  })

  it('adds role="group" to editor toolbar button groups and omits aria-label on editor-switch div', function () {
    const files: Array<[string, string]> = [
      'frontend/js/features/source-editor/components/toolbar/toolbar-items.tsx',
      'frontend/js/features/source-editor/components/toolbar/toolbar-layout.tsx',
      'frontend/js/features/source-editor/components/codemirror-toolbar.tsx',
      'modules/equation-editor/frontend/js/components/equation-editor-toolbar-button.tsx',
      'modules/handwriting-input/frontend/js/components/handwriting-toolbar-button.tsx',
      'modules/iitmandi-logo/frontend/js/components/iitmandi-logo-toolbar-button.tsx',
      'modules/page-setup/frontend/js/components/page-setup-toolbar-button.tsx',
    ].map(rel => [rel, fs.readFileSync(path.join(WEB_ROOT, rel), 'utf8')])

    const editorSwitch = fs.readFileSync(
      path.join(
        WEB_ROOT,
        'frontend/js/features/source-editor/components/editor-switch.tsx'
      ),
      'utf8'
    )

    for (const [name, src] of files) {
      const divTags = src.match(/<div\b[^>]*aria-label=[^>]*>/gs) ?? []
      expect(divTags.length, name).to.be.greaterThan(0)
      for (const tag of divTags) {
        expect(tag, `${name}: ${tag}`).to.match(/role="(group|toolbar)"/)
      }
    }
    expect(editorSwitch).to.not.match(/<div\b[^>]*aria-label=/)
  })

  it('keeps accessible focus rings and contrast tokens in affected stylesheets', function () {
    const tokens = loadColorTokens()
    const navbar = readStylesheet('components/navbar.scss')
    const editorToolbar = readStylesheet('components/editor-toolbar.scss')
    const ideToolbar = readStylesheet('pages/editor/toolbar.scss')
    const projectListDsNav = readStylesheet('pages/project-list-ds-nav.scss')
    const adminUserListDsNav = fs.readFileSync(
      path.join(
        WEB_ROOT,
        'modules/admin-tools/frontend/styles/user-list-ds-nav.scss'
      ),
      'utf8'
    )
    const footer = readStylesheet('components/footer.scss')
    const share = readStylesheet('pages/editor/share.scss')
    const button = readStylesheet('components/button.scss')
    const history = readStylesheet('pages/editor/history.scss')
    const typography = readStylesheet('base/typography.scss')

    const skipFocus = navbar.match(
      /\.skip-to-content\s*\{[\s\S]*?&:focus\s*\{([^}]+)\}/
    )
    expect(skipFocus?.[1]).to.include('color: var(--navbar-link-hover-color);')
    expect(
      contrastRatio(tokens['content-primary'], tokens['bg-light-tertiary'])
    ).to.be.at.least(4.5)
    // CSS --content-primary-dark maps to --neutral-10, not Sass $content-primary-dark ($white).
    expect(
      contrastRatio(tokens['neutral-10'], tokens['brand-60'])
    ).to.be.at.least(4.5)

    expect(ideToolbar).to.match(
      /\.toggle-switch-input:focus-visible\s*\+\s*\.toggle-switch-label\s*\{[^}]*outline:\s*2px solid var\(--focus-ring-color\)/
    )
    expect(editorToolbar).to.match(
      /&:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring-color\)/
    )
    for (const [name, css] of [
      ['project-list-ds-nav.scss', projectListDsNav],
      ['user-list-ds-nav.scss', adminUserListDsNav],
    ]) {
      expect(css, name).to.include('.theme-toggle-legend')
      expect(css, name).to.match(
        /\.theme-toggle-radio\s*\{[\s\S]*?button\s*\{[\s\S]*?&:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring-color\)/
      )
      expect(css, name).to.match(
        /&\[aria-checked='true'\]\s*\{[^}]*background-color:\s*var\(--theme-toggle-selected-background\)/
      )
      expect(css, name).to.not.match(
        /\.theme-toggle-radio\s*\{[^}]*\binput\s*\{/
      )
    }

    expect(footer).to.match(
      /\.language-picker\s+\.dropdown-menu\s*\{[\s\S]*?&\.active\s*\{[^}]*color:\s*var\(--dropdown-text-active\)/
    )
    expect(share).to.match(
      /\.access-token\s*\{[^}]*background-color:\s*var\(--bg-secondary-themed\)/
    )
    expect(share).to.match(
      /\.access-token\s*\{[^}]*color:\s*var\(--content-primary-themed\)/
    )
    expect(share).to.match(
      /code\s*\{[^}]*color:\s*var\(--content-primary-themed\)/
    )
    expect(share).to.match(
      /\.btn-chevron\s*\{[^}]*color:\s*var\(--content-secondary-themed\)/
    )
    expect(share).to.match(
      /\.project-member-warning\s*\{[^}]*color:\s*var\(--content-warning-themed\)/
    )
    expect(share).to.match(
      /\.access-token-wrapper-title\s*\{[^}]*color:\s*var\(--content-primary-themed\)/
    )
    expect(button).to.match(
      /\.copy-button\.copy-button-ghost\s*\{[^}]*\$color:\s*var\(--content-primary-themed\)/
    )
    expect(button).to.match(
      /\.copy-button\.copy-button-ghost\s*\{[^}]*\$hover-background:\s*var\(--bg-tertiary-themed\)/
    )
    expect(history).to.match(
      /\.history-content\s*\{[^}]*color:\s*var\(--content-primary\)/
    )
    expect(typography).to.match(
      /\.text-muted\s*\{[^}]*color:\s*var\(--content-secondary-themed\)\s*!important/
    )

    expect(
      contrastRatio(tokens['content-warning'], tokens['bg-light-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-warning-dark'], tokens['bg-dark-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-primary'], tokens['bg-light-secondary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['neutral-10'], tokens['bg-dark-secondary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-primary'], tokens['bg-light-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-secondary'], tokens['bg-light-primary'])
    ).to.be.at.least(4.5)
    expect(
      contrastRatio(tokens['content-secondary-dark'], tokens['bg-dark-primary'])
    ).to.be.at.least(4.5)
  })
})
