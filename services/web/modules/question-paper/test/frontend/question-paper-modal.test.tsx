import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import QuestionPaperModal from '../../frontend/js/components/question-paper-modal'
import { writePaper } from '../../frontend/js/write-paper'
import { readPaper } from '../../frontend/js/read-paper'
import { questionsOf } from '../../frontend/js/paper'
import { samplePaper } from './sample-paper'

const ROOT = '5e74f1a7ce17ae0041dfd056'

describe('<QuestionPaperModal/>', function () {
  let text: string
  let onAdded: sinon.SinonStub
  let onClose: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    onAdded = sinon.stub()
    onClose = sinon.stub()
  })
  afterEach(function () {
    cleanup()
    localStorage.clear()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  const show = (start: string, canAddFile = true) => {
    text = start
    return renderWithEditorContext(
      <QuestionPaperModal
        editor={{
          text: () => text,
          replace: (before, after) => {
            if (text !== before) return false
            text = after
            return true
          },
        }}
        canAddFile={canAddFile}
        onAdded={onAdded}
        onClose={onClose}
      />,
      {
        rootFolder: [
          {
            _id: 'root-folder-id',
            name: 'rootFolder',
            docs: [
              { _id: ROOT, name: 'main.tex' },
              { _id: 'x', name: 'question-paper.tex' },
            ],
            folders: [],
            fileRefs: [],
          },
        ],
        rootDocId: ROOT,
      } as any
    )
  }
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const add = (name: string) =>
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Add to the paper' })).getByRole(
        'button',
        { name }
      )
    )
  const press = (name: string | RegExp) =>
    fireEvent.click(screen.getByRole('button', { name }))

  it('makes a paper in an empty file', function () {
    show('')
    type('Course', 'EE 201 & more')
    add('Multiple choice')
    type('Question', 'Half of 50% is')
    type('Option A', '25%')
    type('Option B', '$\\frac12$')
    type('Option C', '1')
    type('Option D', 'None of the above')
    expect(screen.getAllByText('Tick the right option')).to.have.length(1)
    fireEvent.click(screen.getByLabelText('Option A is right'))
    expect(screen.queryByText('Tick the right option')).to.equal(null)
    press('Write into this file')
    expect(text).to.include('\\newcommand{\\papercourse}{EE 201 \\& more}')
    expect(text).to.include('  \\CorrectChoice 25\\%\n  \\choice $\\frac12$')
    expect(onClose.calledOnce).to.equal(true)
  })

  it('shows the paper as it will be, with the solutions when asked', function () {
    show('')
    add('Fill in the blank')
    type('Question', 'It is [[New Delhi]].')
    type('Solution', 'Since 1931')
    const sheet = screen.getByRole('region', { name: 'The paper' })
    expect(sheet.textContent).to.include('It is')
    expect(sheet.textContent).not.to.include('New Delhi')
    fireEvent.click(screen.getByLabelText('With solutions'))
    expect(sheet.textContent).to.include('New Delhi')
    expect(sheet.textContent).to.include('Since 1931')
  })

  it('changes a paper that is there', function () {
    const { code } = writePaper(samplePaper({ versions: 2 }))
    show(code)
    press(/Question 1\. The SI unit/)
    type('Question', 'The unit of force is')
    press('Change this paper')
    expect(text).to.equal(code.replace('The SI unit of', 'The unit of'))
  })

  it('writes nothing when somebody changed the file meanwhile', function () {
    const { code } = writePaper(samplePaper())
    show(code)
    press(/Question 1\. The SI unit/)
    type('Question', 'x')
    text = `${code}% mine`
    press('Change this paper')
    expect(text).to.equal(`${code}% mine`)
    screen.getByText(/^Somebody changed this file/)
    expect(onClose.called).to.equal(false)
  })

  it('leads to the field that cannot be written', function () {
    show('')
    add('Question')
    type('Question', 'costs $5')
    press('Write into this file')
    expect(text).to.equal('')
    screen.getByText(/^A \$ sign has no partner/)
  })

  it('keeps the draft in this browser until the paper is written', function () {
    const first = show('')
    add('Question')
    type('Question', 'Something long')
    first.unmount()
    const second = show('')
    screen.getByText('Your unfinished paper is back.')
    expect(
      screen.getAllByRole('button', { name: /Something long/ })
    ).to.have.length(1)
    press('Write into this file')
    second.unmount()
    show('')
    expect(screen.queryByText('Your unfinished paper is back.')).to.equal(null)
  })

  it('starts again without the draft', function () {
    const first = show('')
    add('Question')
    type('Question', 'Something long')
    first.unmount()
    show('')
    press('Start again')
    expect(screen.queryByRole('button', { name: /Something long/ })).to.equal(
      null
    )
  })

  it('moves and removes questions, and brings one back', function () {
    const { code } = writePaper(samplePaper())
    show(code)
    const order = () =>
      questionsOf(readPaper(text)!.paper).map(({ text }) => text.slice(0, 7))
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Question 1' }), {
      key: 'ArrowDown',
    })
    press(/Question 3\. The set/)
    press('Remove: Question 3')
    press('Bring it back')
    press('Move down: Question 3')
    press('Change this paper')
    expect(order().slice(0, 4)).to.deep.equal([
      'Which v',
      'The SI ',
      '[0, 1) ',
      'The set',
    ])
  })

  it('makes versions with their keys', function () {
    show(writePaper(samplePaper()).code)
    press(/^Versions and answer key/)
    fireEvent.click(document.getElementById('question-paper-versions-4')!)
    const key = document.querySelector('.question-paper-keys')!
    expect(key.querySelectorAll('dt')).to.have.length(4)
    fireEvent.click(document.getElementById('question-paper-printed-C')!)
    press('Change this paper')
    expect(text).to.include('\\newcommand{\\paperversion}{C}')
    expect(text).to.include('\\begin{mixedquestions}{B = ')
  })

  it('makes a new file beside a text, and never replaces one', async function () {
    fetchMock.post('glob:*/project/*/upload?*', {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post('glob:*/project/*/doc/new-id/rename', 204)
    show(
      '\\documentclass{article}\n\\begin{document}\nMy report\n\\end{document}'
    )
    add('True or false')
    type('Question', 'Yes?')
    press('Make question-paper-2.tex')
    await waitFor(() =>
      expect(onAdded.firstCall?.args).to.deep.equal(['question-paper-2.tex'])
    )
    const [upload] = fetchMock.callHistory.calls(/\/upload/)
    const form = upload.options.body as unknown as FormData
    expect(form.get('noOverwrite')).to.equal('true')
    const name = atob(String(form.get('name')))
    expect(name).to.match(/^question-paper-[a-z0-9]{10,}\.tex$/)
    expect(text).to.include('My report')
  })

  it('says when no file can be added', async function () {
    fetchMock.post('glob:*/project/*/upload?*', 500)
    show('text')
    add('Question')
    type('Question', 'x')
    press('Make question-paper-2.tex')
    await screen.findByText(/^The file could not be added/)
    cleanup()
    show('text', false)
    expect(
      (
        screen.getByRole('button', {
          name: 'Make question-paper-2.tex',
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('warns about lines that it does not know', function () {
    show(
      writePaper(samplePaper()).code.replace(
        '\\end{questions}',
        '\\end{questions}\nGood luck to all!'
      )
    )
    screen.getByText(/^These lines were added by hand/)
    screen.getByText('Good luck to all!')
  })
})
