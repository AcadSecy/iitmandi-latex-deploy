import { screen, waitFor, within, render } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import type { SpellCheckLanguage } from '../../../../../types/project-settings'
import {
  EditorProviders,
  projectDefaults,
} from '../../../helpers/editor-providers'
import { SettingsModalProvider } from '@/features/ide-settings/context/settings-modal-context'
import SpellCheckSetting from '@/features/ide-settings/components/editor-settings/spell-check-setting'
import userEvent from '@testing-library/user-event'

describe('<SpellCheckSetting />', function () {
  const languages: SpellCheckLanguage[] = [
    {
      name: 'Lang 1',
      code: 'lang-1',
      dic: 'lang_1',
    },
    {
      name: 'Lang 2',
      code: 'lang-2',
      dic: 'lang_2',
    },
  ]

  beforeEach(function () {
    window.metaAttributesCache.set('ol-languages', languages)
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('each option is shown and can be selected', async function () {
    render(
      <EditorProviders>
        <SettingsModalProvider>
          <SpellCheckSetting />
        </SettingsModalProvider>
      </EditorProviders>
    )

    const saveSettingsMock = fetchMock.post(
      `express:/project/:projectId/settings`,
      {
        status: 200,
      },
      { delay: 0 }
    )
    fetchMock.post('express:/user/settings', { status: 200 }, { delay: 0 })

    const select = screen.getByLabelText('Spellcheck language')

    const optionEmpty = within(select).getByText('Off')
    expect(optionEmpty.getAttribute('value')).to.equal('')
    await userEvent.selectOptions(select, [optionEmpty])
    expect(
      saveSettingsMock.callHistory.called(
        `/project/${projectDefaults._id}/settings`,
        {
          body: { spellCheckLanguage: '' },
        }
      )
    ).to.be.true

    for (const language of languages) {
      const option = within(select).getByText(language.name)
      expect(option.getAttribute('value')).to.equal(language.code)
      await userEvent.selectOptions(select, [option])

      expect(
        saveSettingsMock.callHistory.called(
          `/project/${projectDefaults._id}/settings`,
          {
            body: { spellCheckLanguage: language.code },
          }
        )
      ).to.be.true
    }
  })

  it('does not save the user default and says so when saving the project language is refused', async function () {
    const toasts: string[] = []
    const onToast = (event: Event) =>
      toasts.push((event as CustomEvent).detail.key)
    window.addEventListener('ide:show-toast', onToast)
    try {
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <SpellCheckSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )

      const userSettingsMock = fetchMock.post('express:/user/settings', 200)
      fetchMock.post(`express:/project/:projectId/settings`, 403)

      const select = screen.getByLabelText(
        'Spellcheck language'
      ) as HTMLSelectElement
      await userEvent.selectOptions(select, ['lang-1'])

      await waitFor(() => expect(toasts).to.deep.equal(['settings:not-saved']))
      expect(userSettingsMock.callHistory.called('/user/settings')).to.be.false
    } finally {
      window.removeEventListener('ide:show-toast', onToast)
    }
  })

  it('says so when saving the user default spellcheck language fails', async function () {
    const toasts: string[] = []
    const onToast = (event: Event) =>
      toasts.push((event as CustomEvent).detail.key)
    window.addEventListener('ide:show-toast', onToast)
    try {
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <SpellCheckSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )

      fetchMock.post(`express:/project/:projectId/settings`, 200)
      fetchMock.post('express:/user/settings', 500)

      const select = screen.getByLabelText(
        'Spellcheck language'
      ) as HTMLSelectElement
      await userEvent.selectOptions(select, ['lang-1'])

      await waitFor(() => expect(toasts).to.deep.equal(['settings:not-saved']))
    } finally {
      window.removeEventListener('ide:show-toast', onToast)
    }
  })
})
