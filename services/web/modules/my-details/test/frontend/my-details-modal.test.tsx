import { expect } from 'chai'
import sinon from 'sinon'
import { useState } from 'react'
import { Text } from '@codemirror/state'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import MyDetailsModal, {
  type MyDetailsModalProps,
} from '../../frontend/js/components/my-details-modal'

const SHEET = `\\documentclass{article}
\\newcommand{\\studentname}{Your Name}
\\newcommand{\\rollnumber}{B25001}
\\newcommand{\\instructor}{Dr.\\ Instructor Name}
\\begin{document}
\\studentname
\\end{document}
`

describe('<MyDetailsModal/>', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  async function show(
    source = SHEET,
    props: Partial<MyDetailsModalProps> = {},
    files: Record<string, string> = {}
  ) {
    const doc = { text: source, set: (_text: string) => {} }
    const change = sinon.spy(
      (changes: { from: number; to: number; insert: string }[]) => {
        let text = doc.text
        for (const { from, to, insert } of [...changes].reverse()) {
          text = text.slice(0, from) + insert + text.slice(to)
        }
        doc.set(text)
      }
    )
    const openFile = sinon.stub()
    const onClose = sinon.stub()
    function Dialog() {
      const [text, setText] = useState(source)
      doc.set = text => {
        doc.text = text
        setText(text)
      }
      return (
        <MyDetailsModal
          userId="u1"
          accountName="Asha Rao"
          fileName="main.tex"
          text={Text.of(text.split('\n'))}
          cursor={{ from: 0, to: 0 }}
          canWrite
          usesPdfLatex
          readFiles={async () => new Map(Object.entries(files))}
          openFile={openFile}
          currentText={() => doc.text}
          change={change}
          onClose={onClose}
          {...props}
        />
      )
    }
    const screen = render(<Dialog />)
    await act(async () => {})
    const type = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } })
    const box = (name: RegExp) =>
      screen.getByRole('checkbox', { name }) as HTMLInputElement
    return { screen, doc, change, openFile, onClose, type, box }
  }

  it('starts with the name of the account and fills in what is ticked', async function () {
    const { screen, doc, change, onClose, type, box } = await show()
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).to.equal(
      'Asha Rao'
    )
    expect(localStorage).to.have.length(0)
    expect(box(/studentname/).checked).to.equal(true)
    expect(box(/rollnumber/).disabled).to.equal(true)
    screen.getByRole('button', { name: 'Fill in 1 place' })
    type('Roll number', '50%_x')
    type('Supervisor', 'Dr. R. Mehta')
    expect(box(/rollnumber/).checked).to.equal(true)
    screen.getByText('50\\%\\_x')
    // the teacher of a course is for the student to say
    expect(box(/instructor/).checked).to.equal(false)
    fireEvent.click(box(/instructor/))
    fireEvent.click(box(/studentname/))
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 2 places' }))
    expect(change).to.have.been.calledOnce
    expect(doc.text).to.equal(
      SHEET.replace('B25001', '50\\%\\_x').replace(
        'Dr.\\ Instructor Name',
        'Dr.\\ R. Mehta'
      )
    )
    expect(onClose).to.have.been.calledOnce
  })

  it('remembers the details until they are cleared', async function () {
    const first = await show()
    first.type('Name', 'Ravi Meena')
    cleanup()
    const second = await show()
    const name = () => second.screen.getByLabelText('Name') as HTMLInputElement
    expect(name().value).to.equal('Ravi Meena')
    fireEvent.click(second.screen.getByRole('button', { name: 'Clear' }))
    expect(name().value).to.equal('')
    expect(localStorage).to.have.length(0)
    second.screen.getByText('Your details are gone from this browser.')
    expect(
      (
        second.screen.getByRole('button', {
          name: 'Fill in',
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('shows what somebody wrote without a tick', async function () {
    const { screen, doc, box } = await show('\\author{Ravi}')
    expect(box(/author/).checked).to.equal(false)
    screen.getByText(/Already changed by somebody/)
    fireEvent.click(box(/author/))
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 1 place' }))
    expect(doc.text).to.equal('\\author{Asha Rao}')
  })

  it('leads to the detail that is missing', async function () {
    const { screen } = await show()
    fireEvent.click(
      screen.getByRole('button', { name: 'Type Roll number first' })
    )
    expect(document.activeElement).to.equal(
      screen.getByLabelText('Roll number')
    )
  })

  it('refuses when the text has changed', async function () {
    const { screen, change, onClose } = await show(SHEET, {
      currentText: () => SHEET.replace('Your Name', 'Ravi'),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 1 place' }))
    screen.getByText(/Somebody changed the text at the same moment/)
    expect(change).not.to.have.been.called
    expect(onClose).not.to.have.been.called
  })

  it('follows the text while it is open', async function () {
    const { screen, doc } = await show()
    act(() => doc.set(`% new line\n${SHEET.replace('B25001', 'B23001')}`))
    screen.getByText('line 3')
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 1 place' }))
    expect(doc.text).to.include('{Asha Rao}')
  })

  it('offers a detail for the cursor when nothing is to fill in', async function () {
    const source = 'By . \\section{A}'
    const { screen, doc, type } = await show(source, {
      cursor: { from: 3, to: 3 },
    })
    screen.getByText(/Nothing to fill in here/)
    expect(screen.queryByRole('button', { name: /^Fill in/ })).to.equal(null)
    type('Course', 'A & B')
    fireEvent.click(
      screen.getByRole('button', { name: 'Insert Course: A & B' })
    )
    expect(doc.text).to.equal('By A \\& B. \\section{A}')
  })

  it('says when the details are there already', async function () {
    const { screen } = await show('\\author{Asha Rao}')
    screen.getByText('Your details are already in this file.')
  })

  it('also offers that when only an unsure place is left', async function () {
    const { screen, type, box } = await show(
      SHEET.replace('Your Name', 'Asha Rao').replace('B25001', 'B23042')
    )
    type('Roll number', 'B23042')
    type('Supervisor', 'Dr. R. Mehta')
    expect(box(/instructor/).checked).to.equal(false)
    screen.getByRole('button', { name: 'Insert Name: Asha Rao' })
  })

  it('offers to open the other files with places', async function () {
    const { screen, openFile, onClose } = await show(
      '\\author{You}',
      {},
      {
        'main.tex': '\\author{You}',
        'front/title.tex': '\n\\author{Your Name}\n\\enrolment{D00000}',
        'done.tex': '\\author{Asha Rao}',
      }
    )
    screen.getByText('2 places')
    expect(screen.queryByText(/done\.tex/)).to.equal(null)
    // it stays open, since there is more to do
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 1 place' }))
    screen.getByText('Done. Your details are in main.tex.')
    expect(onClose).not.to.have.been.called
    fireEvent.click(
      screen.getByRole('button', { name: 'Open front/title.tex' })
    )
    expect(openFile).to.have.been.calledOnceWith('front/title.tex', 2)
  })

  it('warns about letters that pdfLaTeX cannot print', async function () {
    const { screen, type } = await show()
    expect(screen.queryByText(/pdfLaTeX cannot print/)).to.equal(null)
    type('Name', 'आशा राव')
    screen.getByText(/pdfLaTeX cannot print/)
    cleanup()
    const other = await show(SHEET, { usesPdfLatex: false })
    other.screen.getByText(/need their own font/)
  })

  it('changes nothing for readers', async function () {
    const { screen } = await show(SHEET, { canWrite: false })
    screen.getByText('You can read this file but not change it.')
    expect(
      (
        screen.getByRole('button', {
          name: 'Fill in 1 place',
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('goes on when the storage is full or the files cannot be read', async function () {
    sinon
      .stub(Object.getPrototypeOf(window.localStorage), 'setItem')
      .throws(new Error('full'))
    sinon.stub(console, 'warn')
    const { screen, doc, type } = await show(SHEET, {
      readFiles: async () => {
        throw new Error('offline')
      },
    })
    type('Name', 'Ravi')
    screen.getByText(/Your browser could not keep your details/)
    fireEvent.click(screen.getByRole('button', { name: 'Fill in 1 place' }))
    expect(doc.text).to.include('{Ravi}')
  })

  it('inserts at the live cursor rather than a stale prop', async function () {
    const source = 'PREFIX By . \\section{A}'
    const { screen, doc, type } = await show(source, {
      cursor: { from: 3, to: 3 },
      currentCursor: () => ({ from: 10, to: 10 }),
    })
    type('Course', 'A & B')
    fireEvent.click(
      screen.getByRole('button', { name: 'Insert Course: A & B' })
    )
    expect(doc.text).to.equal('PREFIX By A \\& B. \\section{A}')
  })
})
