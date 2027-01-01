import { expect } from 'chai'
import i18n from 'i18next'
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import LatexPracticeController, {
  LATEX_PRACTICE_COMMAND,
} from '../../frontend/js/components/latex-practice-controller'
import { setMathJaxLoader } from '../../frontend/js/typeset'

describe('LatexPracticeController', function () {
  let registry: ReturnType<typeof useCommandRegistry>['registry']
  function Registry() {
    registry = useCommandRegistry().registry
    return null
  }
  const renderController = () =>
    render(
      <CommandRegistryProvider>
        <LatexPracticeController />
        <Registry />
      </CommandRegistryProvider>
    )

  before(function () {
    setMathJaxLoader(() => new Promise(() => {}))
  })
  after(function () {
    setMathJaxLoader(null)
  })
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    resetMeta()
  })

  it('opens the game with its command', async function () {
    renderController()
    expect(screen.queryByRole('dialog')).to.equal(null)
    const command = registry.get(LATEX_PRACTICE_COMMAND)!
    expect(command.label).to.equal(i18n.t('latex_practice_title'))
    act(() => {
      command.handler!({ location: 'command-palette' })
    })
    await screen.findByText(i18n.t('latex_practice_intro'))
  })

  it('has no command when the server switched the game off', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      editorToolsOff: ['latex-practice'],
    })
    renderController()
    expect(registry.get(LATEX_PRACTICE_COMMAND)).to.be.undefined
  })
})
