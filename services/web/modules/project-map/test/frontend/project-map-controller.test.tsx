import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import ProjectMapController from '../../frontend/js/components/project-map-controller'
import { readProjectFiles } from '../../frontend/js/project-files'

function OpenButton() {
  const { registry } = useCommandRegistry()
  const command = registry.get('project-map')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open the map
    </button>
  ) : null
}

const show = (props = {}) =>
  renderWithEditorContext(
    <>
      <ProjectMapController />
      <OpenButton />
    </>,
    props
  )

describe('<ProjectMapController/>', function () {
  beforeEach(function () {
    resetMeta()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('has a command that opens the map of the project', async function () {
    const refresh = sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['main.tex'])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .returns('\\documentclass{article}\\begin{document}\\end{document}')
    show()
    const button = await screen.findByRole('button', { name: 'open the map' })
    expect(refresh).not.to.have.been.called
    fireEvent.click(button)
    await screen.findByRole('heading', {
      name: 'Your map grows with your document',
    })
    expect(refresh).to.have.been.calledOnce
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
  })

  it('is not there when the server leaves the tool out', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['project-map'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'open the map' })).to.equal(
      null
    )
  })

  it('is not offered to visitors with a read-only link', async function () {
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByRole('button', { name: 'open the map' })).to.equal(
      null
    )
  })

  it('reads uploaded bibliographies too, but no pictures', async function () {
    const files = await readProjectFiles({
      refresh: async () => {},
      getDocPaths: () => ['main.tex', 'data.csv'],
      getDocContents: (path: string) => `text of ${path}`,
      getBinaryFilePathsWithHash: () => [
        { path: 'refs.bib', hash: '1', size: 10 },
        { path: 'lost.bib', hash: '2', size: 10 },
        { path: 'huge.bib', hash: '3', size: 1e9 },
        { path: 'photo.png', hash: '4', size: 10 },
      ],
      getBinaryFileContents: async (path: string) => {
        if (path === 'lost.bib') throw new Error('gone')
        return `text of ${path}`
      },
    } as unknown as ProjectSnapshot)
    expect([...files]).to.deep.equal([
      ['main.tex', 'text of main.tex'],
      ['refs.bib', 'text of refs.bib'],
    ])
  })
})
