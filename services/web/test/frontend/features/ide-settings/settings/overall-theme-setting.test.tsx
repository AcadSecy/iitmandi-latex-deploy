import { screen, within, render } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import type { OverallThemeMeta } from '../../../../../types/project-settings'
import getMeta from '@/utils/meta'
import { EditorProviders } from '../../../helpers/editor-providers'
import { SettingsModalProvider } from '@/features/ide-settings/context/settings-modal-context'
import OverallThemeSetting from '@/features/ide-settings/components/appearance-settings/overall-theme-setting'
import ThemeToggle from '@/features/project-list/components/sidebar/theme-toggle'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'

import userEvent from '@testing-library/user-event'

const IEEE_BRAND_ID = 1234
const OTHER_BRAND_ID = 2234

describe('<OverallThemeSetting />', function () {
  const overallThemes: OverallThemeMeta[] = [
    {
      name: 'Overall Theme 1',
      val: '',
    },
    {
      name: 'Overall Theme 2',
      val: 'light-',
    },
  ]

  beforeEach(function () {
    window.metaAttributesCache.set('ol-overallThemes', overallThemes)
    Object.assign(getMeta('ol-ExposedSettings'), {
      ieeeBrandId: IEEE_BRAND_ID,
    })
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('each option is shown and can be selected', async function () {
    render(
      <EditorProviders>
        <SettingsModalProvider>
          <OverallThemeSetting />
        </SettingsModalProvider>
      </EditorProviders>
    )

    const saveSettingsMock = fetchMock.post(
      'express:/user/settings',
      {
        status: 200,
      },
      { delay: 0 }
    )

    const select = screen.getByLabelText('Overall theme')

    // Reverse order so we test changing to each option
    for (const theme of overallThemes.reverse()) {
      const option = within(select).getByText(theme.name)
      expect(option.getAttribute('value')).to.equal(theme.val)
      await userEvent.selectOptions(select, [option])
      expect(
        saveSettingsMock.callHistory.called('/user/settings', {
          body: { overallTheme: theme.val },
        })
      ).to.be.true
    }
  })
  describe('Branded Project', function () {
    it('should hide overall theme picker for IEEE branded projects', function () {
      window.metaAttributesCache.set('ol-brandVariation', {
        brand_id: IEEE_BRAND_ID,
      })
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )
      const select = screen.queryByText('Overall theme')
      expect(select).to.not.exist
    })

    it('should show overall theme picker for branded projects that are not IEEE', function () {
      window.metaAttributesCache.set('ol-brandVariation', {
        brand_id: OTHER_BRAND_ID,
      })
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )
      const select = screen.getByLabelText('Overall theme')
      expect(select).to.exist
    })

    it('should show overall theme picker for non branded projects', function () {
      window.metaAttributesCache.set('ol-brandVariation', undefined)
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )
      const select = screen.getByLabelText('Overall theme')
      expect(select).to.exist
    })
  })

  describe('editor theme follows overall theme', function () {
    const threeThemes: OverallThemeMeta[] = [
      { name: 'Dark', val: '' },
      { name: 'Light', val: 'light-' },
      { name: 'System', val: 'system' },
    ]

    let previousUserSettings: unknown

    beforeEach(function () {
      previousUserSettings = window.metaAttributesCache.get('ol-userSettings')
      window.metaAttributesCache.set('ol-overallThemes', threeThemes)
      window.metaAttributesCache.set('ol-brandVariation', undefined)
    })

    afterEach(function () {
      if (previousUserSettings === undefined) {
        window.metaAttributesCache.delete('ol-userSettings')
      } else {
        window.metaAttributesCache.set('ol-userSettings', previousUserSettings)
      }
    })

    function postedBodies() {
      return fetchMock.callHistory
        .calls('/user/settings')
        .map(call => JSON.parse(String(call.options.body)))
    }

    it('switches editorTheme when moving System to Dark, Dark to Light, and Light to Dark', async function () {
      fetchMock.post('express:/user/settings', { status: 200 })

      render(
        <EditorProviders
          userSettings={{
            overallTheme: 'system',
            editorTheme: 'textmate',
            editorLightTheme: 'textmate',
            editorDarkTheme: 'overleaf_dark',
          }}
        >
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )

      const select = screen.getByLabelText('Overall theme')

      await userEvent.selectOptions(select, [''])
      expect(postedBodies()).to.deep.equal([
        { overallTheme: '' },
        { editorTheme: 'overleaf_dark' },
      ])

      await userEvent.selectOptions(select, ['light-'])
      expect(postedBodies()).to.deep.equal([
        { overallTheme: '' },
        { editorTheme: 'overleaf_dark' },
        { overallTheme: 'light-' },
        { editorTheme: 'textmate' },
      ])

      await userEvent.selectOptions(select, [''])
      expect(postedBodies()).to.deep.equal([
        { overallTheme: '' },
        { editorTheme: 'overleaf_dark' },
        { overallTheme: 'light-' },
        { editorTheme: 'textmate' },
        { overallTheme: '' },
        { editorTheme: 'overleaf_dark' },
      ])
    })

    it('does not leave the code white in Dark when only the light theme was chosen', async function () {
      fetchMock.post('express:/user/settings', { status: 200 })

      render(
        <EditorProviders
          userSettings={{
            overallTheme: 'system',
            editorTheme: 'textmate',
            editorLightTheme: 'eclipse',
            editorDarkTheme: 'overleaf_dark',
          }}
        >
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )

      await userEvent.selectOptions(screen.getByLabelText('Overall theme'), [
        '',
      ])
      expect(postedBodies()).to.deep.equal([
        { overallTheme: '' },
        { editorTheme: 'overleaf_dark' },
      ])
    })

    it('keeps a custom editorTheme when switching between Dark and Light', async function () {
      fetchMock.post('express:/user/settings', { status: 200 })

      render(
        <EditorProviders
          userSettings={{
            overallTheme: '',
            editorTheme: 'monokai',
            editorLightTheme: 'textmate',
            editorDarkTheme: 'overleaf_dark',
          }}
        >
          <SettingsModalProvider>
            <OverallThemeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )

      const select = screen.getByLabelText('Overall theme')

      await userEvent.selectOptions(select, ['light-'])
      await userEvent.selectOptions(select, [''])
      expect(postedBodies()).to.deep.equal([
        { overallTheme: 'light-' },
        { overallTheme: '' },
      ])
    })

    it('never saves editorTheme as undefined when ThemeToggle has partial settings', async function () {
      fetchMock.post('express:/user/settings', { status: 200 })
      window.metaAttributesCache.set('ol-userSettings', {
        overallTheme: 'light-',
        editorTheme: 'textmate',
        editorLightTheme: 'textmate',
      })

      const { unmount } = render(
        <UserSettingsProvider>
          <ThemeToggle />
        </UserSettingsProvider>
      )

      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }))
      expect(postedBodies()).to.deep.equal([{ overallTheme: '' }])
      unmount()

      fetchMock.clearHistory()
      window.metaAttributesCache.set('ol-userSettings', {
        overallTheme: '',
        editorTheme: 'overleaf_dark',
        editorDarkTheme: 'overleaf_dark',
      })

      const second = render(
        <UserSettingsProvider>
          <ThemeToggle />
        </UserSettingsProvider>
      )

      await userEvent.click(
        screen.getByRole('menuitemradio', { name: 'Light' })
      )
      expect(postedBodies()).to.deep.equal([{ overallTheme: 'light-' }])
      second.unmount()

      fetchMock.clearHistory()
      window.metaAttributesCache.set('ol-userSettings', {
        overallTheme: 'light-',
        editorDarkTheme: 'overleaf_dark',
      })

      render(
        <UserSettingsProvider>
          <ThemeToggle />
        </UserSettingsProvider>
      )

      await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }))
      expect(postedBodies()).to.deep.equal([{ overallTheme: '' }])
    })
  })
})
