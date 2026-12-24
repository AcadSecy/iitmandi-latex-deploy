import { screen, waitFor, within, render } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { SettingsModalProvider } from '@/features/ide-settings/context/settings-modal-context'
import { EditorProviders } from '../../../helpers/editor-providers'
import FontSizeSetting from '@/features/ide-settings/components/appearance-settings/font-size-setting'
import userEvent from '@testing-library/user-event'

describe('<FontSizeSetting />', function () {
  const sizes = ['10', '11', '12', '13', '14', '16', '18', '20', '22', '24']

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('each option is shown and can be selected', async function () {
    render(
      <EditorProviders>
        <SettingsModalProvider>
          <FontSizeSetting />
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

    const select = screen.getByLabelText('Editor font size')

    for (const size of sizes) {
      const option = within(select).getByText(`${size}px`)
      expect(option.getAttribute('value')).to.equal(size)
      await userEvent.selectOptions(select, [option])
      expect(
        saveSettingsMock.callHistory.called('/user/settings', {
          body: { fontSize: Number(size) },
        })
      ).to.be.true
    }
  })

  it('goes back to the saved size and says so when saving fails', async function () {
    const toasts: string[] = []
    const onToast = (event: Event) =>
      toasts.push((event as CustomEvent).detail.key)
    window.addEventListener('ide:show-toast', onToast)
    try {
      render(
        <EditorProviders>
          <SettingsModalProvider>
            <FontSizeSetting />
          </SettingsModalProvider>
        </EditorProviders>
      )
      const select = screen.getByLabelText(
        'Editor font size'
      ) as HTMLSelectElement
      const saved = select.value
      fetchMock.post('express:/user/settings', 500)

      await userEvent.selectOptions(select, ['24'])
      await waitFor(() => expect(toasts).to.deep.equal(['settings:not-saved']))
      expect(select.value).to.equal(saved)
    } finally {
      window.removeEventListener('ide:show-toast', onToast)
    }
  })
})
