import { FC, PropsWithChildren } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import type { Folder } from '../../../../types/folder'
import SubmitCheckController from '../../frontend/js/components/submit-check-controller'

const rootFolder = [
  {
    _id: 'root',
    name: 'rootFolder',
    docs: [{ _id: 'doc1', name: 'main.tex' }],
    folders: [],
    fileRefs: [],
  } as unknown as Folder,
]

function OpenButton() {
  const { registry } = useCommandRegistry()
  const command = registry.get('submit-check')
  return command ? (
    <button onClick={() => command.handler?.({ location: 'menu-bar' })}>
      open the check
    </button>
  ) : null
}

const show = (props = {}) => {
  const compile = {
    compiling: false,
    pdfFile: {},
    logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
    rawLog: 'Output written on output.pdf (1 page, 1 bytes).',
    lastCompileOptions: { rootResourcePath: 'main.tex' },
    stoppedOnFirstError: false,
    uncompiled: false,
    startCompile: sinon.stub(),
  }
  const Compile: FC<PropsWithChildren> = ({ children }) => (
    <DetachCompileContext.Provider value={compile as any}>
      {children}
    </DetachCompileContext.Provider>
  )
  const NoLocalCompile: FC<PropsWithChildren> = ({ children }) => (
    <>{children}</>
  )
  return renderWithEditorContext(
    <>
      <SubmitCheckController />
      <OpenButton />
    </>,
    {
      rootFolder,
      providers: {
        DetachCompileProvider: Compile,
        LocalCompileProvider: NoLocalCompile,
      },
      ...props,
    } as any
  )
}

describe('<SubmitCheckController/>', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-ExposedSettings', {
      validRootDocExtensions: ['tex'],
    } as any)
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('reads the project only when it is opened, and leads back from a place', async function () {
    const refresh = sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon.stub(ProjectSnapshot.prototype, 'getDocPaths').returns(['main.tex'])
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .returns(
        '\\documentclass{article}\n\\begin{document}\nHello Your Name\n\\end{document}'
      )
    show()
    const button = await screen.findByRole('button', { name: 'open the check' })
    expect(refresh).not.to.have.been.called
    fireEvent.click(button)
    await screen.findByRole('heading', { name: '1 thing to look at' })
    expect(refresh).to.have.been.calledOnce
    fireEvent.click(screen.getByTitle('Open main.tex at line 3'))
    await waitFor(() => expect(screen.queryByRole('dialog')).to.equal(null))
    fireEvent.click(await screen.findByRole('button', { name: /^Back to the/ }))
    await screen.findByRole('heading', { name: '1 thing to look at' })
    expect(screen.queryByRole('button', { name: /^Back to the/ })).to.equal(
      null
    )
  })

  it('is not there when the server leaves the tool out', function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      editorToolsOff: ['submit-check'],
    } as any)
    show()
    expect(screen.queryByRole('button', { name: 'open the check' })).to.equal(
      null
    )
  })

  it('is not offered to visitors with a read-only link', function () {
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByRole('button', { name: 'open the check' })).to.equal(
      null
    )
  })
})
