import { expect } from 'chai'
import sinon from 'sinon'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import SubmitCheckModal, {
  type SubmitCheckModalProps,
} from '../../frontend/js/components/submit-check-modal'
import { finishedThesis, project, read, type Project } from './samples'

const LOG = 'This is pdfTeX\nOutput written on output.pdf (84 pages, 1 bytes).'

const ready: SubmitCheckModalProps['compile'] = {
  compiling: false,
  hasPdf: true,
  isPartial: false,
  uncompiled: false,
  stoppedOnFirstError: false,
  rawLog: LOG,
  logEntries: { all: [], errors: [] },
  exists: () => true,
}

const open = project({
  'main.tex':
    '\\documentclass{article}\\title{Rain}\\author{Your Name}\n\\begin{document}\n\\maketitle\n% TODO: add the units\n\\section{Method}\n\\section{Results}\nRain.\n\\end{document}',
})

async function show(
  from: Project | null = open,
  props: Partial<SubmitCheckModalProps> = {}
) {
  const calls = {
    onCompile: sinon.stub(),
    openPlace: sinon.stub(),
    onClose: sinon.stub(),
    load: sinon.stub().callsFake(async () => (from ? await read(from) : null)),
  }
  const element = (more = {}) => (
    <SubmitCheckModal
      projectId="project1"
      compile={ready}
      {...calls}
      {...props}
      {...more}
    />
  )
  const { rerender } = render(element())
  return { ...calls, update: (more: object) => rerender(element(more)) }
}

const title = () => screen.findByRole('heading', { level: 3 })

describe('<SubmitCheckModal/>', function () {
  beforeEach(function () {
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
  })

  it('says that nothing stands in the way of a finished thesis', async function () {
    await show(finishedThesis())
    expect((await title()).textContent).to.equal('Nothing stands in the way')
    screen.getByText('All 12 checks are clear. Good luck!')
    screen.getByText('Meera Thakur')
    screen.getByText('84')
    expect(screen.queryByRole('button', { name: /^Fine as it is/ })).to.equal(
      null
    )
  })

  it('lists what is left and opens the place', async function () {
    const { openPlace } = await show()
    expect((await title()).textContent).to.equal('3 things to look at')
    expect(
      screen.getAllByRole('heading', { level: 4 }).map(h => h.textContent)
    ).to.deep.equal([
      'Text from the template',
      'Notes to yourself',
      'Empty sections',
      'Checked and clear',
    ])
    fireEvent.click(screen.getByTitle('Open main.tex at line 4'))
    expect(openPlace).to.have.been.calledOnceWith(
      { path: 'main.tex', line: 4 },
      3
    )
  })

  it('remembers what is fine as it is, and takes it back', async function () {
    await show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Fine as it is: Method' })
    )
    expect((await title()).textContent).to.equal('2 things to look at')
    cleanup()
    await show()
    expect((await title()).textContent).to.equal('2 things to look at')
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Put back on the list: Method',
        hidden: true,
      })
    )
    expect((await title()).textContent).to.equal('3 things to look at')
    cleanup()
    await show(open, { projectId: 'project2' })
    expect((await title()).textContent).to.equal('3 things to look at')
  })

  it('moves the focus to the next line', async function () {
    await show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Fine as it is: Your Name' })
    )
    expect(document.activeElement?.getAttribute('aria-label')).to.equal(
      'Fine as it is: TODO: add the units'
    )
  })

  it('tells of the progress since the last time', async function () {
    await show()
    await title()
    cleanup()
    const later = project({
      'main.tex': open.files.get('main.tex')!.replace('Your Name', 'Asha Rao'),
    })
    await show(later)
    expect((await title()).textContent).to.equal('2 things to look at')
    screen.getByText('1 fewer than last time.')
  })

  it('checks against the limits and keeps them', async function () {
    await show(finishedThesis())
    await title()
    const input = screen.getByRole('textbox', { name: 'Most pages allowed' })
    fireEvent.change(input, { target: { value: '8x0' } })
    expect((input as HTMLInputElement).value).to.equal('80')
    screen.getByText('The PDF has 84 pages, 4 more than your limit of 80.')
    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'Most words allowed in the abstract',
      }),
      { target: { value: '10' } }
    )
    screen.getByText(/^The abstract has \d+ words/)
    cleanup()
    await show(finishedThesis())
    expect((await title()).textContent).to.equal('2 things to look at')
  })

  it('offers a new PDF when the text is newer, and follows it', async function () {
    const { onCompile, load, update } = await show(finishedThesis(), {
      compile: { ...ready, uncompiled: true },
    })
    expect((await title()).textContent).to.equal('1 thing to look at')
    screen.getByText(/^Your PDF is older than your text/)
    expect(screen.queryByRole('button', { name: /^Fine/ })).to.equal(null)
    fireEvent.click(screen.getByRole('button', { name: 'Recompile' }))
    expect(onCompile).to.have.been.calledOnce
    update({ compile: { ...ready, compiling: true } })
    expect((await title()).textContent).to.equal('Almost there')
    screen.getByText(/^The PDF is being made/)
    update({ compile: { ...ready, logEntries: { all: [], errors: [] } } })
    await waitFor(() => expect(load).to.have.been.calledTwice)
    expect((await title()).textContent).to.equal('Nothing stands in the way')
  })

  it('says when there is no PDF', async function () {
    await show(finishedThesis(), {
      compile: {
        ...ready,
        hasPdf: false,
        rawLog: undefined,
        logEntries: undefined,
      },
    })
    await screen.findByText(/^There is no PDF yet/)
    const waiting = screen
      .getByRole('heading', { name: 'Waiting for a new PDF' })
      .closest('div')!
    within(waiting).getByText('Lines that are too wide')
  })

  it('shows a few of many, and all on request', async function () {
    const many = Array.from({ length: 20 }, (_, i) => `% TODO: note ${i}`)
    await show(
      project({
        'main.tex': `\\documentclass{article}\\begin{document}\n${many.join('\n')}\ntext\\end{document}`,
      })
    )
    await title()
    const notes = () => screen.getAllByText(/^TODO: note/)
    expect(notes()).to.have.length(6)
    fireEvent.click(screen.getByRole('button', { name: 'Show 14 more' }))
    expect(notes()).to.have.length(20)
  })

  it('has words for a project without text or without a main file', async function () {
    await show(
      project({
        'main.tex': '\\documentclass{article}\\begin{document}\\end{document}',
      })
    )
    expect((await title()).textContent).to.equal(
      'There is nothing to check yet'
    )
    cleanup()
    await show(null)
    expect((await title()).textContent).to.equal('There is no main file')
  })

  it('can try again when the project cannot be read', async function () {
    const load = sinon.stub()
    load.onFirstCall().rejects(new Error('offline'))
    load.onSecondCall().resolves(await read(open))
    await show(open, { load })
    await screen.findByText(/^Your document could not be read/)
    fireEvent.click(screen.getAllByRole('button', { name: 'Check again' })[0])
    expect((await title()).textContent).to.equal('3 things to look at')
  })
})
