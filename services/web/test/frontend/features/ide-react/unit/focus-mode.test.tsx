import { expect } from 'chai'
import { act, fireEvent, render, screen } from '@testing-library/react'
import {
  LayoutProvider,
  useLayoutContext,
} from '@/shared/context/layout-context'
import ChangeLayoutOptions from '@/features/ide-react/components/toolbar/change-layout-options'
import { EditorProviders } from '../../../helpers/editor-providers'
import { resetMeta } from '../../../helpers/reset-meta'

// Focus mode is behind the `focus-mode` flag. These tests use the real
// LayoutProvider, rather than the mock one in EditorProviders.
describe('focus mode with the focus-mode flag', function () {
  function FocusModeState() {
    const { focusMode } = useLayoutContext()
    return <div data-testid="focus-mode">{String(focusMode)}</div>
  }

  function renderWithLayout(children: React.ReactNode) {
    return render(
      <EditorProviders providers={{ LayoutProvider }}>
        {children}
      </EditorProviders>
    )
  }

  function pressFocusModeShortcut() {
    fireEvent.keyDown(window, {
      key: 'M',
      ctrlKey: true,
      metaKey: true,
      shiftKey: true,
    })
  }

  const focusModeState = () => screen.getByTestId('focus-mode').textContent

  beforeEach(function () {
    // earlier tests in the same run may replace the meta defaults
    resetMeta()
    localStorage.clear()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-splitTestVariants', {})
  })

  afterEach(function () {
    localStorage.clear()
    window.metaAttributesCache.delete('ol-splitTestVariants')
  })

  describe('when the flag is enabled', function () {
    beforeEach(function () {
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'focus-mode': 'enabled',
      })
    })

    it('toggles focus mode with the keyboard shortcut and remembers it', function () {
      renderWithLayout(<FocusModeState />)
      expect(focusModeState()).to.equal('false')

      pressFocusModeShortcut()
      expect(focusModeState()).to.equal('true')
      expect(localStorage.getItem('ui.focus-mode')).to.equal('true')

      pressFocusModeShortcut()
      expect(focusModeState()).to.equal('false')
    })

    it('toggles focus mode from the ui.toggle-focus-mode event', function () {
      renderWithLayout(<FocusModeState />)

      act(() => {
        window.dispatchEvent(new CustomEvent('ui.toggle-focus-mode'))
      })
      expect(focusModeState()).to.equal('true')
    })

    it('offers focus mode in the layout options', function () {
      renderWithLayout(
        <>
          <FocusModeState />
          <ChangeLayoutOptions />
        </>
      )

      fireEvent.click(screen.getByRole('menuitem', { name: /Focus mode/ }))
      expect(focusModeState()).to.equal('true')
    })
  })

  describe('when the flag is not enabled', function () {
    it('ignores the keyboard shortcut', function () {
      renderWithLayout(<FocusModeState />)

      pressFocusModeShortcut()
      expect(focusModeState()).to.equal('false')
      expect(localStorage.getItem('ui.focus-mode')).to.be.null
    })

    it('ignores a remembered focus mode', function () {
      localStorage.setItem('ui.focus-mode', 'true')
      renderWithLayout(<FocusModeState />)

      expect(focusModeState()).to.equal('false')
    })

    it('does not offer focus mode in the layout options', function () {
      renderWithLayout(<ChangeLayoutOptions />)

      screen.getByRole('menuitem', { name: /Split view/ })
      expect(screen.queryByRole('menuitem', { name: /Focus mode/ })).to.not
        .exist
    })
  })
})
