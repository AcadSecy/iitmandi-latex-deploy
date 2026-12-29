import { FC, PropsWithChildren } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { PROJECT_ID } from '../../../../test/frontend/helpers/editor-providers'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import {
  OLDropdown,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import ArxivDownloadMenuItem from '../../frontend/js/components/arxiv-download-menu-item'
import ArxivDownloadCommand from '../../frontend/js/components/arxiv-download-command'
import {
  arxivDownloadUrl,
  findCompiledLists,
} from '../../frontend/js/arxiv-download'

const BUILD = '18f2a3b4c5d-1a2b3c4d5e6f7a8b'
const MENU_ITEM = { name: 'Download for arXiv (.zip)' }
const NO_BBL = /arXiv does not run BibTeX or Biber/

function outputFile(path: string, build = BUILD) {
  return {
    path,
    build,
    type: path.split('.').pop()!,
    url: `/project/${PROJECT_ID}/build/${build}/output/${path}?clsiserverid=clsi-1&editorId=e1`,
    downloadURL: '',
  }
}

const pdfFile = { path: 'output.pdf', build: BUILD }
const withBbl = {
  top: [outputFile('output.bbl')],
  other: [outputFile('output.log')],
}
const withoutBbl = { top: [], other: [outputFile('output.log')] }

function compileProviders(value: Record<string, any>) {
  const context = {
    lastCompileOptions: { rootResourcePath: 'main.tex' },
    ...value,
  } as any
  const DetachCompileProvider: FC<PropsWithChildren> = ({ children }) => (
    <DetachCompileContext.Provider value={context}>
      {children}
    </DetachCompileContext.Provider>
  )
  return { projectId: PROJECT_ID, providers: { DetachCompileProvider } }
}

function renderMenuItem(value: Record<string, any>) {
  renderWithEditorContext(
    <OLDropdown show>
      <OLDropdownMenu>
        <ArxivDownloadMenuItem />
      </OLDropdownMenu>
    </OLDropdown>,
    compileProviders(value)
  )
}

describe('arXiv download', function () {
  beforeEach(function () {
    this.open = sinon.stub(window, 'open')
  })

  afterEach(function () {
    this.open.restore()
  })

  it('downloads with the .bbl of the latest successful compile', function () {
    renderMenuItem({ pdfFile, fileList: withBbl })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    expect(this.open).to.have.been.calledOnceWith(
      `/project/${PROJECT_ID}/download/arxiv?buildId=${BUILD}&clsiserverid=clsi-1&rootDocId=_root_doc_id`,
      '_blank'
    )
  })

  it('says there is no .bbl and offers the sources alone', async function () {
    renderMenuItem({ pdfFile, fileList: withoutBbl })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    await screen.findByText(NO_BBL)
    expect(this.open).not.to.have.been.called
    fireEvent.click(
      screen.getByRole('button', { name: 'Download without .bbl' })
    )
    expect(this.open).to.have.been.calledOnceWith(
      `/project/${PROJECT_ID}/download/arxiv`,
      '_blank'
    )
  })

  it('adds an index or a glossary although there is no .bbl', async function () {
    renderMenuItem({
      pdfFile,
      fileList: { top: [], other: [outputFile('output.gls')] },
    })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    await screen.findByText(NO_BBL)
    fireEvent.click(
      screen.getByRole('button', { name: 'Download without .bbl' })
    )
    expect(this.open).to.have.been.calledOnceWith(
      `/project/${PROJECT_ID}/download/arxiv?buildId=${BUILD}&clsiserverid=clsi-1&rootDocId=_root_doc_id`,
      '_blank'
    )
  })

  it('adds a custom glossary although there is no .bbl', async function () {
    renderMenuItem({
      pdfFile,
      fileList: {
        top: [],
        other: [outputFile('output.not'), outputFile('output.stdout')],
      },
    })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    await screen.findByText(NO_BBL)
    fireEvent.click(
      screen.getByRole('button', { name: 'Download without .bbl' })
    )
    expect(this.open).to.have.been.calledOnceWith(
      `/project/${PROJECT_ID}/download/arxiv?buildId=${BUILD}&clsiserverid=clsi-1&rootDocId=_root_doc_id`,
      '_blank'
    )
  })

  it('does not take the .bbl of a compile that failed', async function () {
    // the latest compile failed; the PDF is from an earlier one
    renderMenuItem({
      pdfFile,
      fileList: { top: [outputFile('output.bbl', 'aaa-bbb')], other: [] },
    })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    await screen.findByText(NO_BBL)
    expect(this.open).not.to.have.been.called
  })

  it('does not take the .bbl of a single-chapter compile', async function () {
    renderMenuItem({
      pdfFile,
      fileList: withBbl,
      lastCompileOptions: {
        rootResourcePath: 'main.tex',
        includeOnly: 'chapters/intro',
      },
    })
    fireEvent.click(screen.getByRole('menuitem', MENU_ITEM))

    await screen.findByText(NO_BBL)
    expect(this.open).not.to.have.been.called
    fireEvent.click(
      screen.getByRole('button', { name: 'Download without .bbl' })
    )
    expect(this.open).to.have.been.calledOnceWith(
      `/project/${PROJECT_ID}/download/arxiv`,
      '_blank'
    )
  })

  it('offers the download as a command', async function () {
    let command: any
    const Probe = () => {
      command = useCommandRegistry().registry.get('download-for-arxiv')
      return null
    }
    renderWithEditorContext(
      <>
        <ArxivDownloadCommand />
        <Probe />
      </>,
      compileProviders({ pdfFile, fileList: withBbl })
    )

    await waitFor(() => expect(command).to.exist)
    expect(command.label).to.equal(MENU_ITEM.name)
    command.handler({ location: 'menu-bar' })
    expect(this.open).to.have.been.calledOnce
  })

  describe('findCompiledLists', function () {
    const paths = (...args: Parameters<typeof findCompiledLists>) =>
      findCompiledLists(...args).map(file => file.path)

    it('ignores a partial PDF and a missing compile', function () {
      const partial = { ...pdfFile, partial: 'timedout' }
      expect(paths(partial, withBbl)).to.deep.equal([])
      expect(paths(undefined, withBbl)).to.deep.equal([])
      expect(paths(pdfFile, undefined)).to.deep.equal([])
      expect(paths(pdfFile, withBbl)).to.deep.equal(['output.bbl'])
    })

    it('puts the .bbl of the main file first', function () {
      const other = [
        'ch/a.bbl',
        'output.ind',
        'output.bbl',
        'output.aux',
        'output.stdout',
        'output.stderr',
        'output.not',
      ]
      expect(
        paths(pdfFile, { top: [], other: other.map(path => outputFile(path)) })
      ).to.deep.equal(['output.bbl', 'ch/a.bbl', 'output.ind', 'output.not'])
    })
  })

  describe('arxivDownloadUrl', function () {
    it('leaves out what it does not know', function () {
      expect(arxivDownloadUrl('p1', { buildId: 'a-b' })).to.equal(
        '/project/p1/download/arxiv?buildId=a-b'
      )
      expect(arxivDownloadUrl('p1')).to.equal('/project/p1/download/arxiv')
    })
  })
})
