import { expect } from 'chai'
import { useState } from 'react'
import sinon from 'sinon'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import i18n from 'i18next'
import EventEmitter from '@/utils/EventEmitter'
import { debugConsole } from '@/utils/debugging'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import {
  CommandRegistryProvider,
  useCommandRegistry,
} from '@/features/ide-react/context/command-registry-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { LayoutContext } from '@/shared/context/layout-context'
import { ProjectContext } from '@/shared/context/project-context'
import AccessiblePdfController, {
  INSERT_ACCESSIBLE_PDF_COMMAND,
} from '../../frontend/js/components/accessible-pdf-controller'
import { DOCUMENT_METADATA_LINE } from '../../frontend/js/document-metadata'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'

// New labels come from translation keys; look them up through i18n so the
// tests hold whether or not en.json has the English text yet
const t = (key: string) => i18n.t(key)

const MAIN =
  '\\documentclass{article}\n\\begin{document}\nHi\n\\end{document}\n'
const CHAPTER = '\\section{Results}\nText\n'

// Stands in for a DocumentContainer: the editor attaches to it once the
// document's state is in the view
class FakeDocument extends EventEmitter {
  cm6?: { view: EditorView }
  // eslint-disable-next-line no-useless-constructor
  constructor(readonly doc_id: string) {
    super()
  }

  attach(view: EditorView) {
    this.cm6 = { view }
    this.trigger('cm6:attach')
  }
}

function makeView(doc: string) {
  return new EditorView({ state: EditorState.create({ doc }) })
}

function RunCommand() {
  const { registry } = useCommandRegistry()
  const command = registry.get(INSERT_ACCESSIBLE_PDF_COMMAND)
  if (!command) return null
  return (
    <button type="button" onClick={() => command.handler?.({})}>
      {command.menuLabel}
    </button>
  )
}

function mount({
  view,
  openDoc,
  rootDocId,
  openDocWithId,
}: {
  view: EditorView
  openDoc: FakeDocument
  rootDocId?: string
  openDocWithId: (
    docId: string,
    options: unknown,
    setDocument: (doc: FakeDocument) => void
  ) => Promise<unknown>
}) {
  function Providers() {
    const [currentDocument, setCurrentDocument] = useState(openDoc)
    return (
      <PermissionsContext.Provider
        value={
          {
            read: true,
            write: true,
            trackedWrite: true,
          } as never
        }
      >
        <LayoutContext.Provider value={{ view: 'editor' } as never}>
          <ProjectContext.Provider value={{ project: { rootDocId } } as never}>
            <EditorManagerContext.Provider
              value={
                {
                  openDocWithId: (docId: string, options: unknown) =>
                    openDocWithId(docId, options, setCurrentDocument),
                } as never
              }
            >
              <EditorOpenDocContext.Provider
                value={
                  {
                    currentDocumentId: currentDocument.doc_id,
                    currentDocument,
                  } as never
                }
              >
                <CodeMirrorViewContext.Provider value={view}>
                  <CommandRegistryProvider>
                    <RunCommand />
                    <AccessiblePdfController />
                  </CommandRegistryProvider>
                </CodeMirrorViewContext.Provider>
              </EditorOpenDocContext.Provider>
            </EditorManagerContext.Provider>
          </ProjectContext.Provider>
        </LayoutContext.Provider>
      </PermissionsContext.Provider>
    )
  }
  return render(<Providers />)
}

async function chooseAdd() {
  fireEvent.click(
    await screen.findByRole('button', { name: t('accessible_pdf') })
  )
  fireEvent.click(
    await screen.findByRole('button', { name: t('accessible_pdf_add') })
  )
}

describe('<AccessiblePdfController />', function () {
  const views: EditorView[] = []
  const view = (doc: string) => {
    const created = makeView(doc)
    views.push(created)
    return created
  }

  const addedRangeMethods: ('getClientRects' | 'getBoundingClientRect')[] = []

  before(function () {
    // jsdom has no layout; the editor measures text when it scrolls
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
    const rangePrototype = window.Range.prototype as Partial<Range>
    for (const method of addedRangeMethods.splice(0)) {
      delete rangePrototype[method]
    }
  })

  beforeEach(function () {
    resetMeta()
  })

  afterEach(function () {
    cleanup()
    views.splice(0).forEach(created => created.destroy())
  })

  it('adds the line to the open main document', async function () {
    const mainView = view(MAIN)
    const openDocWithId = sinon.stub().resolves(undefined)
    mount({
      view: mainView,
      openDoc: new FakeDocument('main'),
      rootDocId: 'main',
      openDocWithId,
    })
    await chooseAdd()
    expect(mainView.state.doc.toString()).to.equal(
      `${DOCUMENT_METADATA_LINE}\n${MAIN}`
    )
    expect(openDocWithId).not.to.have.been.called
    await waitFor(() => expect(screen.queryByRole('dialog')).to.be.null)
  })

  it('opens the main document and adds the line there when another file is open', async function () {
    const chapterView = view(CHAPTER)
    const mainView = view(MAIN)
    const main = new FakeDocument('main')
    const openDocWithId = sinon.spy(
      async (
        docId: string,
        options: unknown,
        setDocument: (doc: FakeDocument) => void
      ) => {
        setDocument(main)
        return { _id: docId }
      }
    )
    mount({
      view: chapterView,
      openDoc: new FakeDocument('chapter'),
      rootDocId: 'main',
      openDocWithId,
    })
    await chooseAdd()
    await waitFor(() => expect(openDocWithId).to.have.been.calledOnce)
    expect(openDocWithId.firstCall.args[0]).to.equal('main')
    expect(openDocWithId.firstCall.args[1]).to.deep.equal({ gotoLine: 1 })

    // nothing happens until the editor shows the main document
    expect(mainView.state.doc.toString()).to.equal(MAIN)
    act(() => main.attach(mainView))
    await waitFor(() =>
      expect(mainView.state.doc.toString()).to.equal(
        `${DOCUMENT_METADATA_LINE}\n${MAIN}`
      )
    )
    expect(chapterView.state.doc.toString()).to.equal(CHAPTER)
    await waitFor(() => expect(screen.queryByRole('dialog')).to.be.null)

    // attaching again does not add a second line
    act(() => main.attach(mainView))
    await new Promise(resolve => window.setTimeout(resolve, 10))
    expect(mainView.state.doc.toString()).to.equal(
      `${DOCUMENT_METADATA_LINE}\n${MAIN}`
    )
  })

  it('says so and changes nothing when the line is already there', async function () {
    const text = `${DOCUMENT_METADATA_LINE}\n${MAIN}`
    const mainView = view(text)
    mount({
      view: mainView,
      openDoc: new FakeDocument('main'),
      rootDocId: 'main',
      openDocWithId: sinon.stub().resolves(undefined),
    })
    await chooseAdd()
    expect(await screen.findByText(t('accessible_pdf_already_present'))).to
      .exist
    expect(mainView.state.doc.toString()).to.equal(text)
  })

  it('without a main document, only changes an open file that has \\documentclass', async function () {
    const chapterView = view(CHAPTER)
    mount({
      view: chapterView,
      openDoc: new FakeDocument('chapter'),
      rootDocId: undefined,
      openDocWithId: sinon.stub().resolves(undefined),
    })
    await chooseAdd()
    expect(await screen.findByText(t('accessible_pdf_no_documentclass'))).to
      .exist
    expect(chapterView.state.doc.toString()).to.equal(CHAPTER)
  })

  it('reports a main document that cannot be opened', async function () {
    const logError = sinon.stub(debugConsole, 'error')
    try {
      const chapterView = view(CHAPTER)
      mount({
        view: chapterView,
        openDoc: new FakeDocument('chapter'),
        rootDocId: 'main',
        openDocWithId: sinon.stub().resolves(undefined),
      })
      await chooseAdd()
      expect(await screen.findByText(t('accessible_pdf_failed'))).to.exist
      expect(chapterView.state.doc.toString()).to.equal(CHAPTER)
      expect(logError).to.have.been.calledOnce
    } finally {
      logError.restore()
    }
  })
})
