import { expect } from 'chai'
import sinon from 'sinon'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import {
  editorWith,
  renderInProject,
} from '../../../todo-list/test/frontend/project'
import PictureDescriptionsModal from '../../frontend/js/components/picture-descriptions-modal'
import PictureDescriptionsController from '../../frontend/js/components/picture-descriptions-controller'

const MAIN = `\\documentclass{article}
\\begin{document}
\\begin{figure}
  \\includegraphics[width=3cm]{rig}
  \\caption{The rig}
\\end{figure}
\\begin{tikzpicture}[alt={Two boxes}]
  \\node {Camera};
\\end{tikzpicture}
\\end{document}
`

describe('<PictureDescriptionsModal/>', function () {
  let view: EditorView
  let openPlace: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    openPlace = sinon.stub()
    view = editorWith(MAIN)
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
  })
  const show = (options = {}, main = MAIN, makeAccessible?: () => void) =>
    renderInProject(
      <PictureDescriptionsModal
        load={async () => ({
          files: new Map([['main.tex', main]]),
          root: 'main.tex',
        })}
        openPlace={openPlace}
        previewOf={paths =>
          paths.includes('rig.png')
            ? { url: '/rig.png', extension: 'png' }
            : null
        }
        onMakeAccessible={makeAccessible}
        onClose={sinon.stub()}
      />,
      { view },
      options
    )
  const text = () => view.state.doc.toString()
  const field = () =>
    screen.findByLabelText('Description of Figure 1') as Promise<HTMLElement>

  it('shows every picture and what is left', async function () {
    show()
    await screen.findByText('1 picture without a description')
    screen.getByText('1 of 2 done')
    screen.getByText('The rig')
    screen.getByText('Words in it: Camera')
    expect(document.querySelector('img')!.getAttribute('src')).to.equal(
      '/rig.png'
    )
    fireEvent.click(screen.getByTitle('Open main.tex at line 4'))
    expect(openPlace).to.have.been.calledOnce
  })

  it('saves a description, with one Undo', async function () {
    show()
    fireEvent.change(await field(), {
      target: { value: 'A steel tube in\na wet slope, 50% open' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Every picture has a description')
    screen.getByText('Saved in main.tex.')
    expect(text()).to.equal(
      MAIN.replace(
        '[width=3cm]',
        '[width=3cm, alt={A steel tube in a wet slope, 50\\% open}]'
      )
    )
    undo(view)
    expect(text()).to.equal(MAIN)
  })

  it('marks decoration, and takes it back', async function () {
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'It is only decoration' })
    )
    await screen.findByText('Every picture has a description')
    expect(text()).to.include('[width=3cm, artifact]')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await screen.findByText('1 picture without a description')
    expect(text()).to.equal(MAIN)
  })

  it('warns, and refuses LaTeX', async function () {
    show()
    fireEvent.change(await field(), { target: { value: 'The rig' } })
    screen.getByText(/^This says the same as the caption/)
    fireEvent.change(await field(), {
      target: { value: 'The \\emph{rig} in the rain' },
    })
    screen.getByText(/^Plain words only/)
    expect(
      (screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement)
        .disabled
    ).to.equal(true)
  })

  it('refuses when the picture has changed in the meantime', async function () {
    show()
    fireEvent.change(await field(), {
      target: { value: 'A steel tube in a slope' },
    })
    view.dispatch({
      changes: {
        from: MAIN.indexOf('3cm'),
        to: MAIN.indexOf('3cm') + 1,
        insert: '4',
      },
    })
    const now = text()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText(/^main\.tex has changed in the meantime/)
    expect(text()).to.equal(now)
  })

  it('only shows the descriptions to readers', async function () {
    show({ permissionsLevel: 'readOnly' })
    await screen.findByText('Two boxes')
    expect(screen.queryByRole('textbox')).to.equal(null)
  })

  it('offers to make the PDF accessible', async function () {
    const makeAccessible = sinon.stub()
    show({}, MAIN, makeAccessible)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make the PDF accessible' })
    )
    expect(makeAccessible).to.have.been.calledOnce
  })

  it('says so when there is no picture', async function () {
    show({}, '\\documentclass{article}\\begin{document}x\\end{document}')
    await screen.findByRole('heading', { name: 'No pictures yet' })
  })
})

describe('<PictureDescriptionsController/>', function () {
  afterEach(cleanup)
  function Commands() {
    return <p>{[...useCommandRegistry().registry.keys()].join(' ')}</p>
  }
  const show = (options = {}) =>
    renderWithEditorContext(
      <>
        <PictureDescriptionsController />
        <Commands />
      </>,
      options as any
    )

  it('has a command, but not for visitors with a read-only link', async function () {
    resetMeta()
    show()
    await screen.findByText(/picture-descriptions/)
    cleanup()
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByText(/picture-descriptions/)).to.equal(null)
  })
})
