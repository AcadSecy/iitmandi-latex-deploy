import { FC, PropsWithChildren } from 'react'
import { expect } from 'chai'
import sinon from 'sinon'
import fs from 'fs'
import path from 'path'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { SearchQuery } from '@codemirror/search'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import BibLogParser from '@/ide/log-parser/bib-log-parser'
import ProjectHealthPanel from '../../frontend/js/components/project-health-panel'
import type { Folder } from '../../../../types/folder'

const fixture = (name: string) =>
  fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')

const doc = (name: string) => ({ _id: `doc-${name}`, name })
const folder = (name: string, docs: string[], folders: Folder[] = []): Folder =>
  ({
    _id: `folder-${name}`,
    name,
    docs: docs.map(doc),
    folders,
    fileRefs: [],
  }) as unknown as Folder

// doc/testing/fixtures/project-health-49
const rootFolder = [
  folder(
    'rootFolder',
    ['main.tex', 'main-biblatex.tex'],
    [
      folder('chapters', ['introduction.tex', 'methods.tex', 'results.tex']),
      folder('sections', ['background.tex'], [folder('deep', ['detail.tex'])]),
      folder('refs', ['primary.bib', 'secondary.bib']),
    ]
  ),
]

function bibLogEntries(blg: string) {
  const { errors, warnings } = new BibLogParser(blg, { maxErrors: 100 }).parse()
  return [...errors, ...warnings].map((entry, i) => ({
    ...entry,
    type: 'BibTeX:',
    key: `bib-${i}`,
  }))
}

function renderPanel(compile: Record<string, any>, tree = rootFolder) {
  const syncToEntry = sinon.stub()
  const startCompile = sinon.stub().resolves()
  const value = {
    compiling: false,
    error: undefined,
    fileList: {},
    lastCompileOptions: { rootResourcePath: 'main.tex' },
    logEntries: {
      all: bibLogEntries(fixture('bibtex.blg')),
      errors: [],
      warnings: [],
      typesetting: [],
    },
    rawLog: fixture('bibtex.log'),
    stoppedOnFirstError: false,
    uncompiled: false,
    syncToEntry,
    startCompile,
    ...compile,
  }
  const CompileProvider: FC<PropsWithChildren> = ({ children }) => (
    <DetachCompileContext.Provider value={value as any}>
      {children}
    </DetachCompileContext.Provider>
  )
  // the panel reads only the compile context above, so no compile is run
  const NoLocalCompile: FC<PropsWithChildren> = ({ children }) => (
    <>{children}</>
  )
  renderWithEditorContext(
    <>
      <ProjectHealthPanel />
      <SelectedRailTab />
    </>,
    {
      rootFolder: tree,
      providers: {
        DetachCompileProvider: CompileProvider,
        LocalCompileProvider: NoLocalCompile,
      },
    }
  )
  return { syncToEntry, startCompile }
}

// shows which rail tab is open, as the rail would
function SelectedRailTab() {
  const { selectedTab, isOpen } = useRailContext()
  return <output data-testid="rail-tab">{isOpen ? selectedTab : ''}</output>
}

const section = (name: string) =>
  screen.getByRole('heading', { name: new RegExp(`^${name}`) })
    .parentElement as HTMLElement

describe('<ProjectHealthPanel/>', function () {
  it('groups each problem and lists every location the log reports', async function () {
    renderPanel({})

    await screen.findByText('Checked the whole log of the last compile.')
    screen.getByText(/Nothing here changes your files/)

    const citations = section('Undefined citations')
    within(citations).getByText('missing2020')
    within(citations).getByText(
      'None of the .bib files the document uses has this key.'
    )
    within(citations).getByRole('button', {
      name: 'Open sections/background.tex, line 3',
    })
    within(citations).getByRole('button', {
      name: 'Open chapters/results.tex, line 2',
    })

    const references = section('Undefined references')
    within(references).getByText('sec:nowhere')
    within(references).getByRole('button', {
      name: 'Open sections/deep/detail.tex, line 4',
    })
    within(references).getByText('tab:summary')

    // no location for a duplicate label: the log does not give one
    const labels = section('Labels defined more than once')
    within(labels).getByText('sec:overview')
    within(labels).getByText(
      'The compile log names this label but not the files that define it.'
    )
    expect(
      within(labels).queryAllByRole('button', { name: /^Open / })
    ).to.have.length(0)
    within(labels).getByRole('button', {
      name: 'Search the project for sec:overview',
    })

    const bibKeys = section('Bibliography keys defined more than once')
    within(bibKeys).getByText('shared2019')
    within(bibKeys).getByRole('button', {
      name: 'Open refs/secondary.bib, line 9',
    })
  })

  it('opens a location in the editor through the logs pane navigation', async function () {
    const { syncToEntry } = renderPanel({})

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open sections/deep/detail.tex, line 4',
      })
    )
    expect(syncToEntry).to.have.been.calledOnceWith({
      file: 'sections/deep/detail.tex',
      line: 4,
    })
  })

  it('hands a duplicate label to the project search', async function () {
    renderPanel({})
    // the project search panel's form, which the search waits for
    const form = document.createElement('form')
    form.id = 'full-project-search'
    document.body.appendChild(form)
    const searches: SearchQuery[] = []
    const listener = (event: Event) =>
      searches.push((event as CustomEvent<SearchQuery>).detail)
    window.addEventListener('editor:full-project-search', listener)

    try {
      fireEvent.click(
        await screen.findByRole('button', {
          name: 'Search the project for sec:overview',
        })
      )
      expect(screen.getByTestId('rail-tab').textContent).to.equal(
        'full-project-search'
      )
      await waitFor(() => expect(searches).to.have.length(1))
      expect(searches[0].search).to.equal('sec:overview')
      expect(searches[0].caseSensitive).to.equal(true)
      expect(searches[0].regexp).to.equal(false)
    } finally {
      window.removeEventListener('editor:full-project-search', listener)
      form.remove()
    }
  })

  it('offers no way to edit the project', async function () {
    renderPanel({})
    await screen.findByText('Checked the whole log of the last compile.')
    expect(screen.queryAllByRole('textbox')).to.have.length(0)
    expect(screen.queryAllByRole('checkbox')).to.have.length(0)
    // only locations to open, a search for the duplicate label, and closing
    // the panel
    const locations = screen.getAllByRole('button', { name: /^Open / })
    expect(locations).to.have.length(5)
    screen.getByRole('button', { name: /^Search the project for / })
    screen.getByRole('button', { name: 'Close' })
    expect(screen.getAllByRole('button')).to.have.length(locations.length + 2)
  })

  it('marks the list out of date after an edit, and recompiles on request', async function () {
    const { startCompile } = renderPanel({ uncompiled: true })

    await screen.findByText(/edited the project since this compile/)
    expect(
      screen.queryByText('Checked the whole log of the last compile.')
    ).to.equal(null)
    fireEvent.click(screen.getByRole('button', { name: 'Recompile' }))
    expect(startCompile).to.have.been.calledOnce
  })

  it('says when there is no compile log yet', async function () {
    renderPanel({
      logEntries: undefined,
      rawLog: undefined,
      fileList: undefined,
    })
    await screen.findByText(/No compile log yet/)
    expect(screen.queryByText('Undefined citations')).to.equal(null)
  })

  // Compiler.compile() clears the log entries but keeps the file list when
  // the request fails before the server answers (compiler.ts)
  for (const error of ['error', 'rate-limited']) {
    it(`says there is no log to check after a compile request ends in '${error}'`, async function () {
      const { startCompile } = renderPanel({
        error,
        logEntries: undefined,
        fileList: {},
      })
      await screen.findByText(
        'The last compile did not finish, so there is no log to check.'
      )
      expect(screen.queryByText('Reading the compile log.')).to.equal(null)
      fireEvent.click(screen.getByRole('button', { name: 'Recompile' }))
      expect(startCompile).to.have.been.calledOnce
    })
  }

  it('waits for the log of a compile that failed with errors', async function () {
    renderPanel({ error: 'failure', logEntries: undefined, fileList: {} })
    await screen.findByText('Reading the compile log.')
    expect(screen.queryByRole('button', { name: 'Recompile' })).to.equal(null)
  })

  it('waits while a compile runs', async function () {
    renderPanel({ compiling: true })
    await screen.findByText(/Compiling\. This list updates/)
  })

  it('does not certify a project when the log could not be read', async function () {
    renderPanel({
      rawLog: '',
      logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
    })
    await screen.findByText(
      'Incomplete: this compile does not cover everything.'
    )
    screen.getByText(
      'The compile log could not be read, so nothing could be checked.'
    )
    expect(
      screen.queryByText(/reported no undefined citations or references/)
    ).to.equal(null)
  })

  it('lists the chapters a chapter compile did not typeset', async function () {
    renderPanel({
      rawLog: fixture('chapter-only.log'),
      lastCompileOptions: {
        rootResourcePath: 'main.tex',
        includeOnly: 'chapters/introduction',
      },
    })
    await screen.findByText(
      'Incomplete: this compile does not cover everything.'
    )
    screen.getByText(/Only chapters\/introduction was compiled/)
    screen.getByText('chapters/methods.tex')
    screen.getByText('chapters/results.tex')
  })

  it('names a file outside the project without a link', async function () {
    renderPanel({
      rawLog: [
        'This is pdfTeX',
        '(./main.tex (./generated/table.tex',
        "LaTeX Warning: Reference `tab:x' on page 1 undefined on input line 2.",
        '',
        '))',
      ].join('\n'),
      logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
    })
    await screen.findByText(
      'generated/table.tex, line 2 (not a file in this project)'
    )
    expect(
      screen.queryByRole('button', { name: /generated\/table\.tex/ })
    ).to.equal(null)
  })

  it('opens a file the log names from outside the main document folder', async function () {
    const { syncToEntry } = renderPanel(
      {
        rawLog: fixture('subfolder-main.log'),
        logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
        lastCompileOptions: { rootResourcePath: 'thesis/main.tex' },
      },
      [
        folder(
          'rootFolder',
          [],
          [
            folder('thesis', ['main.tex'], [folder('chapters', ['one.tex'])]),
            folder('shared', ['defs.tex']),
          ]
        ),
      ]
    )

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Open ../shared/defs.tex, line 2',
      })
    )
    expect(syncToEntry).to.have.been.calledOnceWith({
      file: 'shared/defs.tex',
      line: 2,
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Open chapters/one.tex, line 2' })
    )
    expect(syncToEntry).to.have.been.calledWith({
      file: 'thesis/chapters/one.tex',
      line: 2,
    })
  })

  it('says so when the last compile reported nothing', async function () {
    renderPanel({
      rawLog:
        'This is pdfTeX\n(./main.tex [1] )\nOutput written on output.pdf (1 page).\n',
      logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
    })
    await screen.findByText(
      'The last compile reported no undefined citations or references, and no label or bibliography key defined more than once.'
    )
  })
})
