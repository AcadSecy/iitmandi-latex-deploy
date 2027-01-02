import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { FC, PropsWithChildren } from 'react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { EditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { EditorViewContext } from '@/features/ide-react/context/editor-view-context'
import StudyNotesModal from '../../frontend/js/components/study-notes-modal'
import StudyNotesController from '../../frontend/js/components/study-notes-controller'

const MAIN = `\\documentclass{article}
\\begin{document}
\\input{lectures/lecture-01}
\\end{document}
`
const LECTURE = `\\section{Groups}
\\begin{definition}[Group]A \\emph{group} is a set.\\end{definition}
\\begin{example}Not a \\textbf{ring}.\\end{example}
\\[ E = mc^2 \\]
`
const files: Record<string, string> = {}

const rootFolder = () => [
  {
    _id: 'root-folder-id',
    name: 'rootFolder',
    docs: [{ _id: 'main-id', name: 'main.tex' }],
    folders:
      'lectures/lecture-01.tex' in files
        ? [
            {
              _id: 'lectures-id',
              name: 'lectures',
              docs: [{ _id: 'one-id', name: 'lecture-01.tex' }],
              folders: [],
              fileRefs: [],
            },
          ]
        : [],
    fileRefs: [],
  },
]

describe('<StudyNotesModal/>', function () {
  let view: EditorView

  beforeEach(function () {
    resetMeta()
    for (const path in files) delete files[path]
    Object.assign(files, {
      'main.tex': MAIN,
      'lectures/lecture-01.tex': LECTURE,
    })
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocPaths')
      .callsFake(() => Object.keys(files))
    sinon
      .stub(ProjectSnapshot.prototype, 'getDocContents')
      .callsFake(path => files[path] ?? null)
    fetchMock.post('glob:*/project/*/upload?*', {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post('glob:*/project/*/doc/new-id/rename', 204)
    fetchMock.post('glob:*/project/*/folder', { _id: 'made-id' })
  })
  afterEach(function () {
    cleanup()
    view?.destroy()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = () => {
    view = new EditorView({
      state: EditorState.create({
        doc: files['main.tex'] ?? '',
        extensions: [history()],
      }),
    })
    const Around: FC<PropsWithChildren> = ({ children }) => (
      <EditorViewContext.Provider value={{ view, setView: () => {} }}>
        <EditorOpenDocContext.Provider
          value={
            {
              currentDocumentId: 'main-id',
              currentDocument: {
                doc_id: 'main-id',
                getSnapshot: () => view.state.doc.toString(),
              },
            } as any
          }
        >
          {children}
        </EditorOpenDocContext.Provider>
      </EditorViewContext.Provider>
    )
    renderWithEditorContext(
      <Around>
        <StudyNotesModal onClose={() => {}} />
      </Around>,
      { rootFolder: rootFolder(), rootDocId: 'main-id' } as any
    )
  }
  const press = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole('button', { name }))
  const fill = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const uploads = () =>
    Promise.all(
      fetchMock.callHistory.calls(/\/upload/).map(async ({ url, options }) => {
        const form = options.body as unknown as FormData
        const file = (form.get('qqfile') ?? form.get('file')) as File
        const text = await new Promise<string>(resolve => {
          const reader = new window.FileReader()
          reader.onload = () => resolve(reader.result as string)
          reader.readAsText(file)
        })
        return { url, text }
      })
    )
  const names = () =>
    fetchMock.callHistory
      .calls(/\/rename/)
      .map(({ options }) => JSON.parse(options.body as string).name)

  it('adds the next lecture and one line that one undo takes back', async function () {
    show()
    await screen.findByLabelText('Title of the lecture')
    fill('Title of the lecture', 'Rings & fields')
    fill('Date', '2027-01-05')
    press('Add lecture 2')
    await screen.findByRole('heading', {
      name: 'lectures/lecture-02.tex is ready',
    })
    const [{ url, text }] = await uploads()
    expect(url).to.include('folder_id=lectures-id')
    expect(names()).to.deep.equal(['lecture-02.tex'])
    expect(text).to.include('\\section{Rings \\& fields}')
    expect(view.state.doc.toString()).to.equal(
      MAIN.replace('01}', '01}\n\\input{lectures/lecture-02}')
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('finds the place again when somebody typed meanwhile', async function () {
    show()
    await screen.findByLabelText('Title of the lecture')
    view.dispatch({
      changes: { from: MAIN.indexOf('\\input'), insert: 'New words.\n\n' },
    })
    press('Add lecture 2')
    await screen.findByRole('heading', { name: /is ready/ })
    expect(view.state.doc.toString()).to.include(
      'New words.\n\n\\input{lectures/lecture-01}\n\\input{lectures/lecture-02}\n\\end'
    )
  })

  it('refuses a number that is there and an open formula', async function () {
    show()
    await screen.findByLabelText('Number')
    const button = () =>
      screen.getByRole('button', { name: /^Add lecture/ }) as HTMLButtonElement
    expect(button().disabled).to.equal(false)
    fill('Number', '1')
    screen.getByText(
      'lectures/lecture-01.tex is there already. Choose another number.'
    )
    expect(button().disabled).to.equal(true)
    fill('Number', '3')
    fill('Title of the lecture', 'The $x^{2$ rule')
    screen.getByText(/is open\. Close it first/)
    expect(button().disabled).to.equal(true)
    expect(fetchMock.callHistory.calls(/\/upload/)).to.have.length(0)
  })

  it('begins a course in a new folder when there is none', async function () {
    for (const path in files) delete files[path]
    show()
    fireEvent.change(await screen.findByLabelText('Name of the course'), {
      target: { value: 'Algebra' },
    })
    press('Begin the course')
    await screen.findByRole('heading', { name: 'course.tex is ready' })
    expect(names()).to.deep.equal(['lecture-01.tex', 'course.tex'])
    const [lecture, course] = await uploads()
    expect(lecture.url).to.include('folder_id=made-id')
    expect(course.text).to.include('\\input{lectures/lecture-01}')
  })

  it('makes notes with blanks from the chosen words', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('tab', { name: 'Notes with blanks' })
    )
    screen.getByText('2 blanks')
    press(/^Bold and italic words/)
    screen.getByText('1 blank')
    press('Make main-blanks.tex')
    await screen.findByRole('heading', { name: 'main-blanks.tex is ready' })
    const [{ text }] = await uploads()
    expect(text).to.include(
      '\\begin{definition}[\\blank{1}{Group}]A \\blank{1}{\\emph{group}} is'
    )
    expect(text).to.include('a \\textbf{ring}')
    expect(text).to.include('\\item Group')
    // the notes themselves stay
    expect(view.state.doc.toString()).to.equal(MAIN)
  })

  it('makes a crib sheet, and reminds of the rules', async function () {
    show()
    fireEvent.click(await screen.findByRole('tab', { name: 'Crib sheet' }))
    screen.getByText(/^Check the rules of your exam first/)
    fireEvent.click(screen.getByRole('checkbox', { name: /^Group\b.*set/ }))
    fill('Columns', '3')
    press('Make crib-sheet.tex')
    await screen.findByRole('heading', { name: 'crib-sheet.tex is ready' })
    const [{ text }] = await uploads()
    expect(text).to.include('\\begin{multicols*}{3}')
    expect(text).to.include('\\cribformula{E = mc^2}')
    expect(text).not.to.include('is a set')
  })

  it('does not take a sheet that it made for the notes', async function () {
    files['crib-sheet.tex'] =
      '\\documentclass{article}\\newcommand{\\cribformula}[1]{}\\begin{document}\\[ a = b \\]\\end{document}'
    show()
    fireEvent.click(await screen.findByRole('tab', { name: 'Crib sheet' }))
    expect(screen.queryByText('a = b')).to.equal(null)
  })

  it('moves between its parts with the arrow keys', async function () {
    show()
    const tab = await screen.findByRole('tab', { name: 'New lecture' })
    fireEvent.keyDown(tab, { key: 'ArrowRight' })
    expect(document.activeElement).to.equal(
      screen.getByRole('tab', { name: 'Notes with blanks', selected: true })
    )
  })

  it('says what is missing when there is nothing to show', async function () {
    files['lectures/lecture-01.tex'] = 'Words.'
    show()
    fireEvent.click(
      await screen.findByRole('tab', { name: 'Notes with blanks' })
    )
    screen.getByText(/^There is nothing to leave out yet/)
    fireEvent.click(screen.getByRole('tab', { name: 'Crib sheet' }))
    screen.getByText(/^There are no formulas, definitions or theorems/)
  })

  it('is offered to those who may write only', async function () {
    function Names() {
      const { registry } = useCommandRegistry()
      return <p>{[...registry.keys()].join(' ')}</p>
    }
    const render = (permissionsLevel: string) =>
      renderWithEditorContext(
        <>
          <StudyNotesController />
          <Names />
        </>,
        { permissionsLevel } as any
      )
    render('readOnly')
    expect(screen.queryByText(/study-notes/)).to.equal(null)
    cleanup()
    render('owner')
    await waitFor(() => screen.getByText(/study-notes/))
  })
})
