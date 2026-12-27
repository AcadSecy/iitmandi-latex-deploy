import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { expect } from 'chai'
import { render, screen, fireEvent } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  OLDropdown,
  OLDropdownHeader,
  OLDropdownItem,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import { MenuBar } from '@/shared/components/menu-bar/menu-bar'
import { MenuBarDropdown } from '@/shared/components/menu-bar/menu-bar-dropdown'
import { MenuBarOption } from '@/shared/components/menu-bar/menu-bar-option'
import { FigureData } from '@/features/source-editor/extensions/figure-modal'
import { filePreview } from '@/features/source-editor/extensions/file-preview'
import { GraphicsWidget } from '@/features/source-editor/extensions/visual/visual-widgets/graphics'
import '@/features/source-editor/extensions/visual/visual'
import { EditableGraphicsWidget } from '@/features/source-editor/extensions/visual/visual-widgets/editable-graphics'
import { EditableInlineGraphicsWidget } from '@/features/source-editor/extensions/visual/visual-widgets/editable-inline-graphics'
import { InlineGraphicsWidget } from '@/features/source-editor/extensions/visual/visual-widgets/inline-graphics'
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

  it('renders MenuBar without role="menubar" so dropdown triggers remain accessible buttons', async function () {
    const { container } = render(
      <MenuBar className="ide-redesign-toolbar-menu-bar" id="toolbar-menu">
        <MenuBarDropdown title="File" id="file">
          <MenuBarOption title="Settings" />
        </MenuBarDropdown>
        <MenuBarDropdown title="View" id="view">
          <MenuBarOption title="Split view" />
        </MenuBarDropdown>
      </MenuBar>
    )

    expect(container.querySelector('[role="menubar"]')).to.equal(null)
    const fileButton = screen.getByRole('button', { name: 'File' })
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
    const opts = {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      },
      rules: {
        'color-contrast': { enabled: false },
        region: { enabled: false },
      },
    }

    const closed = await win.axe!.run(container, opts)
    expect(closed.violations.map(v => v.id)).to.deep.equal([])

    fireEvent.click(fileButton)
    const open = await win.axe!.run(container, opts)
    expect(open.violations.map(v => v.id)).to.deep.equal([])

    // Hindi, special characters, very long unbroken label, and empty MenuBar
    const longLabel = 'ख'.repeat(200)
    const i18n = render(
      <MenuBar className="ide-redesign-toolbar-menu-bar" id="i18n-menu">
        <MenuBarDropdown title='फ़ाइल <a&b> "c"' id="file-hi">
          <MenuBarOption title={longLabel} />
        </MenuBarDropdown>
      </MenuBar>
    )
    expect(i18n.container.querySelector('[role="menubar"]')).to.equal(null)
    fireEvent.click(screen.getByRole('button', { name: 'फ़ाइल <a&b> "c"' }))
    const i18nOut = await win.axe!.run(i18n.container, opts)
    expect(i18nOut.violations.map(v => v.id)).to.deep.equal([])
    i18n.unmount()

    const empty = render(<MenuBar id="empty-menu" />)
    expect(empty.container.querySelector('[role="menubar"]')).to.equal(null)
    const emptyOut = await win.axe!.run(empty.container, opts)
    expect(emptyOut.violations.map(v => v.id)).to.deep.equal([])
    empty.unmount()
  })

  it('gives Visual editor graphics widgets accessible alt text and updates it in place', async function () {
    const makeFigure = (altText?: string, width = 0.5) =>
      new FigureData({
        from: 0,
        to: 10,
        caption: null,
        label: null,
        width,
        altText,
        graphicsCommandArguments: null,
        graphicsCommand: { from: 0, to: 5 },
        file: { from: 6, to: 9, path: 'figures/plot.png' },
      })

    const state = EditorState.create({
      doc: '',
      extensions: [
        filePreview(filePath => {
          if (filePath.startsWith('missing/')) return null
          const extension = filePath.split('.').pop() ?? ''
          return { url: `data:image/png;base64,AA==#${filePath}`, extension }
        }),
      ],
    })
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const view = new EditorView({ state, parent })
    const origFetch = globalThis.fetch
    globalThis.fetch = () => new Promise<Response>(() => {})

    try {
      const raster = new GraphicsWidget(
        'figures/plot.png',
        false,
        makeFigure('  Plot of results  ')
      )
      const rasterDom = raster.toDOM(view)
      const rasterImg =
        rasterDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!
      expect(rasterImg.alt).to.equal('Plot of results')

      parent.appendChild(rasterDom)
      const win = parent.ownerDocument.defaultView as Window & {
        eval: (src: string) => void
        axe?: {
          run: (
            node: Node,
            opts: object
          ) => Promise<{ violations: Array<{ id: string }> }>
        }
      }
      if (!win.axe) win.eval(axeSource)
      const axeOut = await win.axe!.run(rasterDom, {
        runOnly: { type: 'rule', values: ['image-alt'] },
      })
      expect(axeOut.violations.map(v => v.id)).to.deep.equal([])

      // updateDOM fast path updates alt when filePath and width are unchanged
      const updatedRaster = new GraphicsWidget(
        'figures/plot.png',
        false,
        makeFigure('Updated description')
      )
      updatedRaster.updateDOM(rasterDom as HTMLImageElement, view)
      expect(rasterImg.alt).to.equal('Updated description')

      // Whitespace-only alt falls back to filePath
      const blankAlt = new GraphicsWidget(
        'figures/plot.png',
        false,
        makeFigure('   ')
      )
      blankAlt.updateDOM(rasterDom as HTMLImageElement, view)
      expect(rasterImg.alt).to.equal('figures/plot.png')

      // Editable and inline widgets also set and update alt
      const editable = new EditableGraphicsWidget(
        'figures/plot.png',
        false,
        makeFigure('Initial alt')
      )
      const editableDom = editable.toDOM(view)
      const editableImg =
        editableDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!
      expect(editableImg.alt).to.equal('Initial alt')
      new EditableGraphicsWidget(
        'figures/plot.png',
        false,
        makeFigure('Edited alt')
      ).updateDOM(editableDom as HTMLImageElement, view)
      expect(editableImg.alt).to.equal('Edited alt')

      const inlineDom = new InlineGraphicsWidget(
        'inline.png',
        false,
        null
      ).toDOM(view)
      expect(
        inlineDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!.alt
      ).to.equal('inline.png')

      const editableInlineDom = new EditableInlineGraphicsWidget(
        'diagram.svg',
        false,
        null
      ).toDOM(view)
      expect(
        editableInlineDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!
          .alt
      ).to.equal('diagram.svg')

      // PDF canvas exposes role="img" and aria-label and updates in place
      const pdfWidget = new GraphicsWidget(
        'chart.PDF',
        false,
        makeFigure('Bar chart')
      )
      const pdfDom = pdfWidget.toDOM(view)
      const canvas = pdfDom.querySelector('canvas.ol-cm-graphics')!
      expect(canvas.getAttribute('role')).to.equal('img')
      expect(canvas.getAttribute('aria-label')).to.equal('Bar chart')
      parent.appendChild(pdfDom)
      const pdfAxeOut = await win.axe!.run(pdfDom, {
        runOnly: { type: 'rule', values: ['role-img-alt'] },
      })
      expect(pdfAxeOut.violations.map(v => v.id)).to.deep.equal([])
      new GraphicsWidget(
        'chart.PDF',
        false,
        makeFigure('Updated chart')
      ).updateDOM(pdfDom as HTMLImageElement, view)
      expect(canvas.getAttribute('aria-label')).to.equal('Updated chart')
      pdfWidget.destroy()

      // Uppercase SVG, Hindi, special chars, very long alt, empty filePath, missing preview
      const svgUpper = new GraphicsWidget(
        'आकृति.SVG',
        false,
        makeFigure('  चित्र <a&b> "उदाहरण" \\alpha  ')
      ).toDOM(view)
      expect(
        svgUpper.querySelector<HTMLImageElement>('img.ol-cm-graphics')!.alt
      ).to.equal('चित्र <a&b> "उदाहरण" \\alpha')

      const longAlt = 'आ'.repeat(500)
      const longDom = new GraphicsWidget(
        'long.PNG',
        false,
        makeFigure(longAlt)
      ).toDOM(view)
      expect(
        longDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!.alt
      ).to.equal(longAlt)

      const emptyBoth = new GraphicsWidget('', false, makeFigure('')).toDOM(
        view
      )
      expect(emptyBoth.querySelector('.ol-cm-graphics-error')).to.equal(null)
      expect(
        emptyBoth.querySelector<HTMLImageElement>('img.ol-cm-graphics')!.alt
      ).to.equal('')

      const missingWidget = new GraphicsWidget(
        'missing/fig.png',
        false,
        makeFigure('Missing')
      )
      const missingDom = missingWidget.toDOM(view)
      expect(missingDom.querySelector('.ol-cm-graphics-error')).to.not.equal(
        null
      )
      expect(() =>
        new GraphicsWidget(
          'missing/fig.png',
          false,
          makeFigure('Still missing')
        ).updateDOM(missingDom as HTMLImageElement, view)
      ).to.not.throw()

      // Deterministic random updateDOM sequence preserves altText.trim() || filePath
      const pool = [
        undefined,
        '',
        '   \t\n  ',
        'Plot 1',
        'हिन्दी शीर्षक',
        '<script>alert(1)</script> & "x"',
        'x'.repeat(250),
      ]
      let seed = 42
      const nextInt = (max: number) => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed % max
      }
      const seqDom = new GraphicsWidget(
        'figures/seq.png',
        false,
        makeFigure(undefined)
      ).toDOM(view)
      const seqImg =
        seqDom.querySelector<HTMLImageElement>('img.ol-cm-graphics')!
      for (let i = 0; i < 40; i++) {
        const raw = pool[nextInt(pool.length)]
        new GraphicsWidget('figures/seq.png', false, makeFigure(raw)).updateDOM(
          seqDom as HTMLImageElement,
          view
        )
        expect(seqImg.alt).to.equal(raw?.trim() || 'figures/seq.png')
      }
    } finally {
      globalThis.fetch = origFetch
      view.destroy()
      parent.remove()
    }
  })
})
