import fs from 'node:fs'
import { createRequire } from 'node:module'
import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import { AccountMenuItems } from '@/shared/components/navbar/account-menu-items'
import {
  OLDropdown,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'

function loadAxeSource() {
  const requireFromAddon = createRequire(
    require.resolve('@storybook/addon-a11y/package.json')
  )
  return fs.readFileSync(
    requireFromAddon.resolve('axe-core/axe.min.js'),
    'utf8'
  )
}

describe('<AccountMenuItems />', function () {
  it('links to the Help guide', function () {
    render(
      <OLDropdown show>
        <OLDropdownMenu>
          <AccountMenuItems
            sessionUser={{ email: 'user@example.com' }}
            showSubscriptionLink={false}
          />
        </OLDropdownMenu>
      </OLDropdown>
    )

    const link = screen.getByRole('menuitem', { name: 'Help guide' })
    expect(link.getAttribute('href')).to.equal('/learn')
  })

  it('renders theme toggle choices as menuitemradio buttons inside a group and passes axe-core', async function () {
    const previousThemes = window.metaAttributesCache.get('ol-overallThemes')
    const previousUserSettings =
      window.metaAttributesCache.get('ol-userSettings')
    window.metaAttributesCache.set('ol-overallThemes', [
      { name: 'गहरा', val: '' },
      { name: 'Light', val: 'light-' },
      { name: 'System', val: 'system' },
    ])
    window.metaAttributesCache.set('ol-userSettings', { overallTheme: '' })
    try {
      const { container } = render(
        <SplitTestProvider>
          <UserSettingsProvider>
            <OLDropdown show>
              <OLDropdownMenu>
                <AccountMenuItems
                  sessionUser={{ email: 'user@example.com' }}
                  showSubscriptionLink={false}
                  showThemeToggle
                />
              </OLDropdownMenu>
            </OLDropdown>
          </UserSettingsProvider>
        </SplitTestProvider>
      )

      expect(container.querySelector('fieldset')).to.equal(null)
      expect(screen.getByRole('group', { name: 'Theme' })).to.exist
      expect(
        screen
          .getByRole('menuitemradio', { name: 'गहरा' })
          .getAttribute('aria-checked')
      ).to.equal('true')
      expect(
        screen
          .getByRole('menuitemradio', { name: 'Light' })
          .getAttribute('aria-checked')
      ).to.equal('false')

      const win = container.ownerDocument.defaultView as Window & {
        eval: (src: string) => void
        axe?: {
          run: (
            node: Node,
            opts: object
          ) => Promise<{ violations: Array<{ id: string }> }>
        }
      }
      if (!win.axe) win.eval(loadAxeSource())
      const result = await win.axe!.run(container, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
        },
        rules: {
          'color-contrast': { enabled: false },
          region: { enabled: false },
        },
      })
      expect(
        result.violations.map(v => v.id),
        JSON.stringify(result.violations, null, 2)
      ).to.deep.equal([])
    } finally {
      if (previousThemes === undefined) {
        window.metaAttributesCache.delete('ol-overallThemes')
      } else {
        window.metaAttributesCache.set('ol-overallThemes', previousThemes)
      }
      if (previousUserSettings === undefined) {
        window.metaAttributesCache.delete('ol-userSettings')
      } else {
        window.metaAttributesCache.set('ol-userSettings', previousUserSettings)
      }
    }
  })
})
