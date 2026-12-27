import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import DocumentDiffViewer from '@/features/history/components/diff-view/document-diff-viewer'
import {
  defaultSettings,
  UserSettingsContext,
} from '@/shared/context/user-settings-context'

describe('<DocumentDiffViewer />', function () {
  it('gives the read-only editor text an accessible name', function () {
    render(
      <UserSettingsContext.Provider
        value={{
          userSettings: defaultSettings,
          setUserSettings: () => {},
        }}
      >
        <DocumentDiffViewer doc="Hello world" highlights={[]} />
      </UserSettingsContext.Provider>
    )

    const textbox = screen.getByRole('textbox', {
      name: 'Document history comparison',
    })
    expect(textbox.getAttribute('aria-readonly')).to.equal('true')
    expect(textbox.getAttribute('tabindex')).to.equal('0')
  })

  it('keeps the accessible name for empty, Hindi, and very long documents', function () {
    for (const content of [
      '',
      'नमस्ते दुनिया — हिंदी पाठ परीक्षण',
      'line\n'.repeat(2000),
    ]) {
      const { unmount } = render(
        <UserSettingsContext.Provider
          value={{
            userSettings: defaultSettings,
            setUserSettings: () => {},
          }}
        >
          <DocumentDiffViewer doc={content} highlights={[]} />
        </UserSettingsContext.Provider>
      )

      const textbox = screen.getByRole('textbox', {
        name: 'Document history comparison',
      })
      expect(textbox.getAttribute('aria-readonly')).to.equal('true')
      unmount()
    }
  })
})
