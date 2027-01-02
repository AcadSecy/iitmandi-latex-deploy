import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { cleanup, render, waitFor } from '@testing-library/react'
import {
  EditorSelection,
  EditorState,
  Extension,
  Transaction,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { indentUnit, LanguageSupport } from '@codemirror/language'
import type { Folder } from '@ol-types/folder'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { figureModalPasteHandler } from '@/features/source-editor/extensions/figure-modal'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { ProjectContext } from '@/shared/context/project-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import {
  readUploadBytes,
  UPLOAD_ENCODING_BASE64,
  UPLOAD_ENCODING_HEADER,
  UPLOAD_METADATA_ENCODING_HEADER,
} from '@/shared/utils/upload-encoding'

const decodeB64 = (value: FormDataEntryValue | null) =>
  Buffer.from(String(value ?? ''), 'base64').toString('utf8')
import {
  extension,
  holdPastePosition,
  insertPastedFigure,
  pendingImagesField,
} from '../../frontend/js/extensions/paste-image'
import PasteImageController from '../../frontend/js/components/paste-image-controller'
import generators from '../../frontend/js/components/paste-image-toasts'
import {
  extension as pasteTableExtension,
  pasteTableOfferField,
} from '../../../paste-table/frontend/js/extensions/paste-table'

const PROJECT_ID = '0123456789abcdef01234567'
const ROOT_ID = 'root-folder-id'
const FIGURES_ID = 'figures-folder-id'
const UPLOAD_URL = `/project/${PROJECT_ID}/upload?folder_id=${FIGURES_ID}`
const NAME = 'pasted-20261212-143005'

const folder = (
  _id: string,
  name: string,
  files: string[] = [],
  folders: Folder[] = []
): Folder => ({
  _id,
  name,
  docs: [],
  fileRefs: files.map(file => ({ _id: `${file}-id`, name: file, hash: '' })),
  folders,
})

const projectTree = (figures: string[] | null = []) =>
  folder(
    ROOT_ID,
    'rootFolder',
    ['main.tex'],
    figures ? [folder(FIGURES_ID, 'figures', figures)] : []
  )

const png = () =>
  new File([new Uint8Array([137, 80, 78, 71])], 'image.png', {
    type: 'image/png',
  })

function paste(view: EditorView, files: File[], text?: string) {
  const types = [
    ...(text === undefined ? [] : ['text/plain']),
    ...(files.length ? ['Files'] : []),
  ]
  const event = new window.Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files,
      types,
      items: [],
      getData: (type: string) => (type === 'text/plain' ? (text ?? '') : ''),
    },
  })
  view.contentDOM.dispatchEvent(event)
  return event
}

const figure = (name: string) =>
  [
    '\\begin{figure}',
    '    \\centering',
    `    \\includegraphics[width=\\linewidth]{figures/${name}.png}`,
    '    \\caption{}',
    `    \\label{fig:${name}}`,
    '\\end{figure}',
  ].join('\n')

describe('paste-image', function () {
  let views: EditorView[]
  let shownToasts: Record<string, any>[]
  let dismissedToasts: string[]
  let figureModalPastes: number
  let clock: sinon.SinonFakeTimers

  const onShow = (event: Event) =>
    shownToasts.push((event as CustomEvent).detail)
  const onDismiss = (event: Event) =>
    dismissedToasts.push((event as CustomEvent).detail.handle)
  const onFigureModalPaste = () => figureModalPastes++

  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-csrfToken', 'csrf-token')
    views = []
    shownToasts = []
    dismissedToasts = []
    figureModalPastes = 0
    window.addEventListener('ide:show-toast', onShow)
    window.addEventListener('ide:dismiss-toast', onDismiss)
    window.addEventListener('figure-modal:paste-image', onFigureModalPaste)
    clock = sinon.useFakeTimers({
      now: new Date(2026, 11, 12, 14, 30, 5),
      toFake: ['Date'],
    })
  })

  afterEach(function () {
    clock.restore()
    cleanup()
    views.forEach(view => view.destroy())
    window.removeEventListener('ide:show-toast', onShow)
    window.removeEventListener('ide:dismiss-toast', onDismiss)
    window.removeEventListener('figure-modal:paste-image', onFigureModalPaste)
    fetchMock.removeRoutes().clearHistory()
  })

  function setup({
    doc = 'Intro\n\nOutro',
    cursor = 6,
    docName = 'main.tex',
    write = true,
    tree = projectTree(),
    extensions = [],
  }: {
    doc?: string
    cursor?: number
    docName?: string
    write?: boolean
    tree?: Folder
    extensions?: Extension
  } = {}) {
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.cursor(cursor),
        extensions: [
          new LanguageSupport(LaTeXLanguage),
          indentUnit.of('    '),
          history(),
          // the existing handler, which opens the figure modal
          figureModalPasteHandler(),
          extension({ docName, showVisual: false }),
          extensions,
        ],
      }),
    })
    views.push(view)
    render(
      <ProjectContext.Provider value={{ projectId: PROJECT_ID } as any}>
        <PermissionsContext.Provider
          value={{ write, trackedWrite: write } as any}
        >
          <FileTreeDataContext.Provider value={{ fileTreeData: tree } as any}>
            <CodeMirrorViewContext.Provider value={view}>
              <PasteImageController />
            </CodeMirrorViewContext.Provider>
          </FileTreeDataContext.Provider>
        </PermissionsContext.Provider>
      </ProjectContext.Provider>
    )
    return view
  }

  it('uploads an image pasted into a .tex file and inserts a figure at the cursor', async function () {
    fetchMock.post(UPLOAD_URL, {
      status: 200,
      body: { success: true, entity_id: 'file-id', entity_type: 'file' },
    })
    const view = setup()

    const event = paste(view, [png()])
    expect(event.defaultPrevented).to.be.true

    await waitFor(() =>
      expect(view.state.doc.toString()).to.equal(
        `Intro\n${figure(NAME)}\nOutro`
      )
    )
    const doc = view.state.doc.toString()
    const cursor = view.state.selection.main.head
    expect(doc.slice(cursor - '\\caption{'.length, cursor + 1)).to.equal(
      '\\caption{}'
    )

    const call = fetchMock.callHistory.lastCall(UPLOAD_URL)!
    const headers = call.options.headers as Record<string, string>
    expect(headers['x-csrf-token'] ?? headers['X-CSRF-TOKEN']).to.equal(
      'csrf-token'
    )
    const body = call.options.body as FormData
    expect(
      headers[UPLOAD_METADATA_ENCODING_HEADER] ??
        headers[UPLOAD_METADATA_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    expect(decodeB64(body.get('name'))).to.equal(`${NAME}.png`)
    expect(body.get('noOverwrite')).to.equal('true')
    const qqfile = body.get('qqfile') as File
    expect(qqfile).to.be.an.instanceof(File)
    expect(decodeB64(qqfile.name)).to.equal(`${NAME}.png`)

    expect(shownToasts.map(toast => toast.key)).to.deep.equal([
      'paste-image:uploading',
    ])
    expect(dismissedToasts).to.deep.equal([shownToasts[0].handle])
    expect(figureModalPastes).to.equal(0)

    // one undo takes the figure out
    undo(view)
    expect(view.state.doc.toString()).to.equal('Intro\n\nOutro')
  })

  it('loads graphicx for the figure, which the same undo takes out', async function () {
    fetchMock.post(UPLOAD_URL, { status: 200, body: { success: true } })
    const before = '\\documentclass{article}\n'
    const body = '\\begin{document}\n\n\\end{document}\n'
    const doc = before + body
    const view = setup({ doc, cursor: doc.indexOf('\n\n') + 1 })

    paste(view, [png()])

    await waitFor(() =>
      expect(view.state.doc.toString()).to.equal(
        `${before}\\usepackage{graphicx}\n${body.replace('\n\n', `\n${figure(NAME)}\n`)}`
      )
    )
    const cursor = view.state.selection.main.head
    expect(view.state.sliceDoc(cursor - 9, cursor)).to.equal('\\caption{')

    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
  })

  it('keeps a collaborator’s edit inside the selected text while the image uploads', function () {
    const view = setup({ doc: 'Intro\nSelected\nOutro' })
    view.dispatch({ selection: { anchor: 6, head: 14 } })
    const id = holdPastePosition(view)

    view.dispatch({
      changes: { from: 9, insert: ' new ' },
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    })
    const edited = view.state.doc.toString()

    expect(insertPastedFigure(view, id, `${NAME}.png`)).to.equal(true)
    expect(view.state.doc.toString()).to.equal(
      `Intro\n${figure(NAME)}\nSel new ected\nOutro`
    )
    expect(undo(view)).to.equal(true)
    expect(view.state.doc.toString()).to.equal(edited)
    expect(undo(view)).to.equal(false)
  })

  it('creates the figures folder, as the file tree does, if there is none', async function () {
    fetchMock.post(`/project/${PROJECT_ID}/folder`, {
      _id: 'new-figures-id',
      name: 'figures',
      docs: [],
      fileRefs: [],
      folders: [],
    })
    fetchMock.post(`/project/${PROJECT_ID}/upload?folder_id=new-figures-id`, {
      status: 200,
      body: { success: true },
    })
    const view = setup({ tree: projectTree(null) })

    paste(view, [png()])

    await waitFor(() =>
      expect(view.state.doc.toString()).to.include(figure(NAME))
    )
    const folderCall = fetchMock.callHistory.lastCall(
      `/project/${PROJECT_ID}/folder`
    )!
    expect(JSON.parse(folderCall.options.body as string)).to.deep.equal({
      parent_folder_id: ROOT_ID,
      name: 'figures',
    })
  })

  it('leaves a text paste, and cells copied with a picture of them, to the text paste', function () {
    const view = setup({ extensions: pasteTableExtension({}) })

    paste(view, [], 'hello')
    expect(view.state.doc.toString()).to.equal('Intro\nhello\nOutro')

    // a spreadsheet puts the cells as text and a picture of them
    paste(view, [png()], 'a\tb\n1\t2\n')
    expect(view.state.doc.toString()).to.include('a\tb\n1\t2\n')
    expect(view.state.field(pasteTableOfferField)).not.to.be.null

    expect(fetchMock.callHistory.called()).to.be.false
    expect(shownToasts).to.deep.equal([])
  })

  it('leaves an image pasted into a file that is not a .tex file to the figure modal', function () {
    const view = setup({ docName: 'refs.bib' })

    paste(view, [png()])

    expect(figureModalPastes).to.equal(1)
    expect(fetchMock.callHistory.called()).to.be.false
    expect(view.state.field(pendingImagesField)).to.deep.equal([])
  })

  it('leaves the paste to the figure modal without write access', function () {
    const view = setup({ write: false })

    paste(view, [png()])

    expect(figureModalPastes).to.equal(1)
    expect(fetchMock.callHistory.called()).to.be.false
    expect(view.state.doc.toString()).to.equal('Intro\n\nOutro')
  })

  it('gives each image a name no file in figures has', async function () {
    const uploaded: string[] = []
    fetchMock.post(UPLOAD_URL, callLog => {
      uploaded.push(decodeB64((callLog.options.body as FormData).get('name')))
      return { status: 200, body: { success: true } }
    })
    const view = setup({ tree: projectTree([`${NAME}.png`]) })

    // two pastes in the same second
    paste(view, [png()])
    paste(view, [png()])

    await waitFor(() => expect(uploaded).to.have.length(2))
    expect(uploaded).to.deep.equal([`${NAME}-2.png`, `${NAME}-3.png`])
    await waitFor(() => {
      const doc = view.state.doc.toString()
      expect(doc).to.include(`\\label{fig:${NAME}-2}`)
      expect(doc).to.include(`\\label{fig:${NAME}-3}`)
    })
  })

  it('shows why an upload failed and leaves the document as it was', async function () {
    fetchMock.post(UPLOAD_URL, {
      status: 422,
      body: { success: false, error: 'storage-quota-exceeded' },
    })
    const view = setup()

    paste(view, [png()])

    await waitFor(() =>
      expect(shownToasts.map(toast => toast.key)).to.deep.equal([
        'paste-image:uploading',
        'paste-image:failed',
      ])
    )
    expect(shownToasts[1].error).to.equal('storage-quota-exceeded')
    expect(dismissedToasts).to.deep.equal([shownToasts[0].handle])
    expect(view.state.doc.toString()).to.equal('Intro\n\nOutro')
    expect(view.state.field(pendingImagesField)).to.deep.equal([])

    // the toast explains it as the file tree does
    const toast = generators
      .find(entry => entry.key === 'paste-image:failed')!
      .generator(shownToasts[1])
    const { container } = render(<>{toast.content}</>)
    expect(container.textContent).to.include('enough storage space')
  })

  it('refuses an image over the upload size limit without uploading it', async function () {
    const view = setup()
    // 5 MB is the limit in the test settings
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', {
      type: 'image/png',
    })

    paste(view, [big])

    await waitFor(() =>
      expect(shownToasts.map(toast => toast.error)).to.include(
        'upload-too-large'
      )
    )
    expect(fetchMock.callHistory.called()).to.be.false
    expect(view.state.doc.toString()).to.equal('Intro\n\nOutro')
  })

  it('base64-encodes a pasted image that would trigger proxy upload rules', async function () {
    fetchMock.post(UPLOAD_URL, {
      status: 200,
      body: { success: true, entity_id: 'file-id', entity_type: 'file' },
    })
    const view = setup()
    const payload = new Uint8Array([
      137,
      80,
      78,
      71,
      ...Buffer.from(`\n--${'x'.repeat(30)}\n`),
    ])
    const riskyPng = new File([payload], 'image.png', { type: 'image/png' })

    paste(view, [riskyPng])

    await waitFor(() =>
      expect(view.state.doc.toString()).to.equal(
        `Intro\n${figure(NAME)}\nOutro`
      )
    )
    const call = fetchMock.callHistory.lastCall(UPLOAD_URL)!
    const headers = call.options.headers as Record<string, string>
    expect(
      headers[UPLOAD_ENCODING_HEADER] ??
        headers[UPLOAD_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    expect(
      headers[UPLOAD_METADATA_ENCODING_HEADER] ??
        headers[UPLOAD_METADATA_ENCODING_HEADER.toLowerCase()]
    ).to.equal(UPLOAD_ENCODING_BASE64)
    const body = call.options.body as FormData
    expect(decodeB64(body.get('name'))).to.equal(`${NAME}.png`)
    expect(body.get('type')).to.equal('image/png')
    const uploaded = body.get('qqfile') as File
    expect(decodeB64(uploaded.name)).to.equal(`${NAME}.png`)
    const encoded = Buffer.from(await readUploadBytes(uploaded)).toString(
      'utf8'
    )
    expect(
      Buffer.compare(Buffer.from(encoded, 'base64'), Buffer.from(payload))
    ).to.equal(0)
  })

  it('keeps pasted figure and graphicx before \\end{document} on one line and isolates undo', function () {
    const doc =
      '\\documentclass{article}\\begin{document}Hello world\\end{document}'
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf('world') },
        extensions: [
          history({ newGroupDelay: 250 }),
          LaTeXLanguage,
          pendingImagesField,
        ],
      }),
    })
    const id = holdPastePosition(view)
    expect(insertPastedFigure(view, id, 'pic.png')).to.equal(true)
    const inserted = view.state.doc.toString()
    expect(inserted.indexOf('\\usepackage{graphicx}')).to.be.lessThan(
      inserted.indexOf('\\begin{document}')
    )
    expect(inserted.indexOf('\\begin{figure}')).to.be.lessThan(
      inserted.indexOf('\\end{document}')
    )
    const pos = view.state.selection.main.to
    view.dispatch({
      changes: { from: pos, to: pos, insert: 'Caption' },
      selection: { anchor: pos + 7 },
      userEvent: 'input.type',
    })
    undo(view)
    expect(view.state.doc.toString()).to.equal(inserted)
    undo(view)
    expect(view.state.doc.toString()).to.equal(doc)
    view.destroy()
  })
})
