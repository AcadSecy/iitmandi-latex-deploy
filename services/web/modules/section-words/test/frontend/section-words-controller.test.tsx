import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import SectionWordsController from '../../frontend/js/components/section-words-controller'

function OpenButton() {
  const { registry } = useCommandRegistry()
  const command = registry.get('section-words')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open it
    </button>
  ) : null
}

const show = (props = {}) =>
  renderWithEditorContext(
    <>
      <SectionWordsController />
      <OpenButton />
    </>,
    props
  )

describe('<SectionWordsController/>', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  it('counts the main document only when it is opened', async function () {
    const text =
      '\\documentclass{article}\n\\begin{document}\n\\section{Aim}\nThree small words\n\\end{document}'
    const refresh = sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['main.tex'])
    sinon.stub(ProjectSnapshot.prototype, 'getDocContents').returns(text)
    sinon
      .stub(ProjectSnapshot.prototype, 'getBinaryFilePathsWithHash')
      .returns([])
    show()
    const button = await screen.findByRole('button', { name: 'open it' })
    expect(refresh).not.to.have.been.called
    fireEvent.click(button)
    await screen.findByRole('row', { name: /^Aim 3 100%/ })
    expect(refresh).to.have.been.calledOnce
    expect(localStorage.getItem(`section-words:project123`)).to.include(
      'main.tex'
    )
  })

  it('is not there when the server leaves the tool out', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['section-words'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'open it' })).to.equal(null)
  })

  it('is not offered to visitors with a read-only link', async function () {
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByRole('button', { name: 'open it' })).to.equal(null)
  })
})
