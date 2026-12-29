import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { history, undo } from '@codemirror/commands'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  LanguageSupport,
  ensureSyntaxTree,
  indentUnit,
  syntaxTree,
} from '@codemirror/language'
import { SyntaxNode } from '@lezer/common'
import {
  act,
  cleanup,
  configure,
  fireEvent,
  getConfig,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import i18n from 'i18next'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import {
  editFigureDataEffect,
  figureModal,
} from '@/features/source-editor/extensions/figure-modal'
import { parseFigureData } from '@/features/source-editor/utils/tree-operations/environments'
import { filterFiles, filterFolders } from '@/features/source-editor/utils/file'
import { FigureModal } from '@/features/source-editor/components/figure-modal/figure-modal'
import {
  FigureModalProvider,
  FigureModalSource,
  useFigureModalContext,
} from '@/features/source-editor/components/figure-modal/figure-modal-context'
import { FigureModalOtherProjectSource } from '@/features/source-editor/components/figure-modal/file-sources/figure-modal-other-project-source'
import { FigureModalUrlSource } from '@/features/source-editor/components/figure-modal/file-sources/figure-modal-url-source'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { SplitTestProvider } from '@/shared/context/split-test-context'
import { UserSettingsProvider } from '@/shared/context/user-settings-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { ProjectContext } from '@/shared/context/project-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { resetMeta } from '../../../helpers/reset-meta'

const t = (key: string) => i18n.t(key)

const PROJECT_ID = 'proj-current'
const OTHER_PROJECT_ID = 'proj-other'

const nestedFileTree = {
  _id: 'root',
  name: 'rootFolder',
  docs: [],
  fileRefs: [],
  folders: [
    {
      _id: 'dir-figures',
      name: 'figures',
      docs: [],
      fileRefs: [
        { _id: 'img-top', name: 'top.png', hash: 'h1' },
        { _id: 'img-svg', name: 'diagram.svg', hash: 'h2' },
      ],
      folders: [
        {
          _id: 'dir-ch1',
          name: 'ch1',
          docs: [],
          fileRefs: [{ _id: 'img-nested', name: 'nested.png', hash: 'h3' }],
          folders: [
            {
              _id: 'dir-plots',
              name: 'plots',
              docs: [],
              fileRefs: [{ _id: 'img-deep', name: 'deep.png', hash: 'h4' }],
              folders: [],
            },
          ],
        },
      ],
    },
  ],
}

function makeView(doc: string) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.cursor(doc.length),
    extensions: [
      new LanguageSupport(LaTeXLanguage),
      indentUnit.of('    '),
      history(),
      figureModal(),
    ],
  })
  ensureSyntaxTree(state, doc.length, 1000)
  return new EditorView({ state })
}

function wrapProviders(view: EditorView, child: React.ReactNode) {
  return render(
    <ProjectContext.Provider value={{ projectId: PROJECT_ID } as any}>
      <PermissionsContext.Provider
        value={{
          read: true,
          write: true,
          admin: false,
          comment: true,
          resolveOwnComments: false,
          resolveAllComments: false,
          trackedWrite: true,
          labelVersion: false,
        }}
      >
        <FileTreeDataContext.Provider
          value={{
            fileTreeData: nestedFileTree,
            fileCount: 4,
            fileTreeReadOnly: false,
            hasFolders: true,
            selectedEntities: [],
            setSelectedEntities() {},
            dispatchRename() {},
            dispatchMove() {},
            dispatchDelete() {},
            dispatchCreateFolder() {},
            dispatchCreateDoc() {},
            dispatchCreateFile() {},
          }}
        >
          <CodeMirrorViewContext.Provider value={view}>
            <SplitTestProvider>{child}</SplitTestProvider>
          </CodeMirrorViewContext.Provider>
        </FileTreeDataContext.Provider>
      </PermissionsContext.Provider>
    </ProjectContext.Provider>
  )
}

function GetPathProbe({
  onPath,
}: {
  onPath: (fn: (() => Promise<string>) | undefined) => void
}) {
  const { getPath } = useFigureModalContext()
  onPath(getPath)
  return null
}

describe('figure modal paths and package loading', function () {
  let view: EditorView | undefined
  const addedRangeMethods: ('getClientRects' | 'getBoundingClientRect')[] = []
  let asyncUtilTimeout: number

  before(function () {
    asyncUtilTimeout = getConfig().asyncUtilTimeout
    configure({ asyncUtilTimeout: 5000 })
    const rangePrototype = window.Range.prototype as Partial<Range>
    for (const method of ['getClientRects', 'getBoundingClientRect'] as const) {
      if (!rangePrototype[method]) {
        Object.defineProperty(rangePrototype, method, {
          configurable: true,
          value: () =>
            method === 'getClientRects' ? [] : new DOMRect(0, 0, 0, 0),
        })
        addedRangeMethods.push(method)
      }
    }
  })

  after(function () {
    configure({ asyncUtilTimeout })
    const rangePrototype = window.Range.prototype as Partial<Range>
    for (const method of addedRangeMethods.splice(0)) {
      delete rangePrototype[method]
    }
  })

  beforeEach(function () {
    resetMeta()
    Object.assign(window.metaAttributesCache.get('ol-ExposedSettings'), {
      hasLinkedProjectFileFeature: true,
      hasLinkedProjectOutputFileFeature: false,
      hasLinkUrlFeature: true,
    })
    fetchMock.get('/user/projects', {
      projects: [
        { _id: OTHER_PROJECT_ID, name: 'Other project', accessLevel: 'owner' },
      ],
    })
    fetchMock.get(`/project/${OTHER_PROJECT_ID}/entities`, {
      entities: [{ path: '/plot.png' }],
    })
    fetchMock.post(`/project/${PROJECT_ID}/linked_file`, {
      status: 200,
      body: {},
    })
  })

  afterEach(function () {
    cleanup()
    view?.destroy()
    view = undefined
    fetchMock.removeRoutes().clearHistory()
  })

  it('explains that an HTML 403 blocked the picture upload at the network', async function () {
    window.metaAttributesCache.set('ol-csrfToken', 'token')
    let accept = ''
    const xhr = (sinon as any).useFakeXMLHttpRequest()
    xhr.onCreate = (request: any) => {
      setTimeout(function answer() {
        if (request.readyState !== 1 || !request.requestBody) {
          return setTimeout(answer, 5)
        }
        // or the app answers its own refusals with a page, like the network
        accept = request.requestHeaders.Accept
        request.respond(
          403,
          { 'Content-Type': 'text/html' },
          '<p>Forbidden</p>'
        )
      })
    }
    try {
      view = makeView('')
      wrapProviders(
        view,
        <UserSettingsProvider>
          <FigureModal />
        </UserSettingsProvider>
      )
      act(() => {
        window.dispatchEvent(
          new CustomEvent('figure-modal:open', {
            detail: { source: FigureModalSource.FILE_UPLOAD },
          })
        )
      })
      fireEvent.drop(
        await screen.findByRole('button', {
          name: 'select from your computer',
        }),
        {
          dataTransfer: {
            files: [
              new File(['picture'], 'picture.png', { type: 'image/png' }),
            ],
            types: ['Files'],
          },
        }
      )
      await screen.findByText('picture.png')
      fireEvent.click(screen.getByRole('button', { name: 'Insert figure' }))

      await screen.findByText(
        t('upload_blocked_by_network_filter'),
        undefined,
        { timeout: 4000 }
      )
      expect(accept).to.equal('application/json')
      expect(view.state.doc.toString()).to.equal('')
    } finally {
      xhr.restore()
    }
  })

  it('builds single-slash paths for nested folders and files', function () {
    const tree = {
      id: 'root',
      name: 'rootFolder',
      type: 'folder' as const,
      children: [
        {
          id: 'dir-figures',
          name: 'figures',
          type: 'folder' as const,
          children: [
            { id: 'img-top', name: 'top.png', type: 'file' as const },
            {
              id: 'dir-ch1',
              name: 'ch1',
              type: 'folder' as const,
              children: [
                { id: 'img-nested', name: 'nested.png', type: 'file' as const },
                {
                  id: 'dir-plots',
                  name: 'plots',
                  type: 'folder' as const,
                  children: [
                    { id: 'img-deep', name: 'deep.png', type: 'file' as const },
                  ],
                },
              ],
            },
          ],
        },
      ],
    }
    const folders = filterFolders(tree)!
    expect(folders.map(f => `${f.path}${f.name}`).sort()).to.deep.equal([
      'figures',
      'figures/ch1',
      'figures/ch1/plots',
      'rootFolder',
    ])
    const files = filterFiles(tree)!
    expect(files.map(f => `${f.path}${f.name}`).sort()).to.deep.equal([
      'figures/ch1/nested.png',
      'figures/ch1/plots/deep.png',
      'figures/top.png',
    ])
  })

  it('returns the newly picked and renamed file name in a subfolder from another project', async function () {
    view = makeView('')
    let currentGetPath: (() => Promise<string>) | undefined
    wrapProviders(
      view,
      <FigureModalProvider>
        <FigureModalOtherProjectSource />
        <GetPathProbe onPath={fn => (currentGetPath = fn)} />
      </FigureModalProvider>
    )

    fireEvent.click(
      await screen.findByRole('combobox', {
        name: new RegExp(t('folder_location')),
      })
    )
    fireEvent.click(await screen.findByText('figures/ch1'))

    fireEvent.click(
      await screen.findByRole('combobox', { name: t('project_figure_modal') })
    )
    fireEvent.click(await screen.findByText('Other project'))

    const fileBox = await screen.findByRole('combobox', {
      name: t('image_file'),
    })
    await waitFor(() => expect(fileBox.hasAttribute('disabled')).to.be.false)
    fireEvent.click(fileBox)
    fireEvent.click(await screen.findByText('plot.png'))

    expect(currentGetPath).to.be.a('function')
    expect(await currentGetPath!()).to.equal('figures/ch1/plot.png')

    const nameInput = screen.getByLabelText(
      t('file_name_in_this_project_figure_modal')
    )
    fireEvent.change(nameInput, { target: { value: 'renamed.png' } })
    expect(await currentGetPath!()).to.equal('figures/ch1/renamed.png')
  })

  it('returns a single-slash path when linking a URL into a nested folder', async function () {
    view = makeView('')
    let currentGetPath: (() => Promise<string>) | undefined
    wrapProviders(
      view,
      <FigureModalProvider>
        <FigureModalUrlSource />
        <GetPathProbe onPath={fn => (currentGetPath = fn)} />
      </FigureModalProvider>
    )

    fireEvent.change(screen.getByLabelText(t('image_url')), {
      target: { value: 'https://example.com/chart.png' },
    })
    fireEvent.click(
      await screen.findByRole('combobox', {
        name: new RegExp(t('folder_location')),
      })
    )
    fireEvent.click(await screen.findByText('figures/ch1'))

    expect(currentGetPath).to.be.a('function')
    expect(await currentGetPath!()).to.equal('figures/ch1/chart.png')
  })

  it('loads the svg package in the same undo step when replacing a PNG figure with an SVG', async function () {
    const doc = [
      '\\documentclass{article}',
      '\\usepackage{graphicx}',
      '\\begin{document}',
      '\\begin{figure}',
      '\\centering',
      '\\includegraphics[width=0.5\\linewidth]{figures/top.png}',
      '\\end{figure}',
      '\\end{document}',
      '',
    ].join('\n')
    view = makeView(doc)
    let figNode: SyntaxNode | null = null
    syntaxTree(view.state).iterate({
      enter(ref) {
        if (!figNode && ref.type.is('FigureEnvironment')) {
          figNode = ref.node
        }
      },
    })
    const data = parseFigureData(figNode!, view.state)
    expect(data).to.exist
    view.dispatch({ effects: editFigureDataEffect.of(data) })

    wrapProviders(view, <FigureModal />)
    act(() => {
      window.dispatchEvent(new CustomEvent('figure-modal:open-modal'))
    })

    fireEvent.click(
      await screen.findByRole('button', { name: t('remove_or_replace_figure') })
    )
    fireEvent.click(
      await screen.findByRole('button', {
        name: t('replace_from_project_files'),
      })
    )
    fireEvent.click(await screen.findByRole('combobox', { name: 'Image file' }))
    fireEvent.click(await screen.findByText('diagram.svg'))
    fireEvent.click(screen.getByRole('button', { name: t('insert_figure') }))

    await waitFor(() =>
      expect(view!.state.doc.toString()).to.include(
        '\\includesvg[width=0.5\\linewidth]{figures/diagram}'
      )
    )
    expect(view.state.doc.toString()).to.include('\\usepackage{svg}')
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
  })
})
