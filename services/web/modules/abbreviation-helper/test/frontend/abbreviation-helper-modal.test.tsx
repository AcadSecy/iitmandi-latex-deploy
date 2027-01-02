import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { EditorView } from '@codemirror/view'
import { undo } from '@codemirror/commands'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import {
  editorWith,
  renderInProject,
} from '../../../todo-list/test/frontend/project'
import AbbreviationHelperModal from '../../frontend/js/components/abbreviation-helper-modal'
import AbbreviationHelperController from '../../frontend/js/components/abbreviation-helper-controller'

const MAIN = `\\documentclass{article}
\\begin{document}
Here
\\section{Start}
We use GPR in the field. GPR is fast. Magnetic resonance imaging (MRI) is known. MRI helps.
\\[ v = a t \\]
where $v$ is the speed in m/s.
\\end{document}
`

describe('<AbbreviationHelperModal/>', function () {
  let view: EditorView
  let openPlace: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    openPlace = sinon.stub()
    view = editorWith(MAIN, MAIN.indexOf('Here') + 4)
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })
  const show = (main = MAIN) =>
    renderInProject(
      <AbbreviationHelperModal
        load={async () => ({
          files: new Map([['main.tex', main]]),
          root: 'main.tex',
        })}
        openPlace={openPlace}
        onClose={sinon.stub()}
      />,
      { view }
    )
  const text = () => view.state.doc.toString()
  const type = async (label: string, value: string) =>
    fireEvent.change(await screen.findByLabelText(label), { target: { value } })

  it('says what is missing and leads to the place', async function () {
    show()
    await screen.findByText('1 abbreviation to look at')
    screen.getByRole('heading', { name: /^Not explained/ })
    fireEvent.click(screen.getAllByTitle('Open main.tex at line 5')[0])
    expect(openPlace).to.have.been.calledOnce
  })

  it('explains one at its first use, with one Undo', async function () {
    show()
    await type('Meaning of GPR', 'ground penetrating radar')
    fireEvent.click(screen.getByRole('button', { name: 'Explain it there' }))
    await screen.findByText('Every abbreviation is explained')
    expect(text()).to.equal(
      MAIN.replace('GPR', 'ground penetrating radar (GPR)')
    )
    undo(view)
    expect(text()).to.equal(MAIN)
  })

  it('remembers what was typed, and puts the list at the cursor', async function () {
    show()
    await type('Meaning of GPR', 'ground & radar')
    cleanup()
    show()
    expect(
      ((await screen.findByLabelText('Meaning of GPR')) as HTMLInputElement)
        .value
    ).to.equal('ground & radar')
    fireEvent.click(screen.getByRole('button', { name: 'Put at the cursor' }))
    await screen.findByText('The list is in main.tex at your cursor.')
    expect(text()).to.include(
      'Here\n\\section*{List of abbreviations}\n\\addcontentsline{toc}{section}{List of abbreviations}\n\n\\noindent\n\\begin{tabular}{@{}ll@{}}\n  GPR & Ground \\& radar \\\\\n  MRI & Magnetic resonance imaging \\\\\n\\end{tabular}\n\\section{Start}'
    )
    undo(view)
    expect(text()).to.equal(MAIN)
  })

  it('leaves out what is unticked', async function () {
    show()
    fireEvent.click(await screen.findByLabelText('MRI goes into the list'))
    await type('Meaning of GPR', 'radar')
    fireEvent.click(screen.getByText('See the list in LaTeX (1 row)'))
    screen.getByText(/GPR & Radar/)
    expect(screen.queryByText(/MRI & /)).to.equal(null)
  })

  it('asks for symbols and knows what the text says', async function () {
    show()
    fireEvent.click(await screen.findByRole('tab', { name: 'Symbols' }))
    screen.getByText('2 symbols without a meaning')
    expect(
      (screen.getByLabelText('Meaning of v') as HTMLInputElement).value
    ).to.equal('speed')
    await type('Meaning of a', 'acceleration')
    await type('Unit of a', 'm/s2')
    fireEvent.click(screen.getByRole('button', { name: 'Put at the cursor' }))
    await screen.findByText('The list is in main.tex at your cursor.')
    expect(text()).to.include('\\usepackage{booktabs}')
    expect(text()).to.include(
      '  $a$ & Acceleration & $\\mathrm{m/s^{2}}$ \\\\\n  $v$ & Speed & m/s \\\\'
    )
    undo(view)
    expect(text()).to.equal(MAIN)
  })

  it('adds the list as a file of its own, and the line for it', async function () {
    fetchMock.post(/\/upload\?folder_id=root-folder-id/, {
      success: true,
      entity_id: 'new-id',
      entity_type: 'doc',
    })
    fetchMock.post(/\/doc\/new-id\/rename/, 204)
    show()
    fireEvent.click(
      await screen.findByRole('button', { name: 'Add as a new file' })
    )
    await screen.findByText('abbreviations.tex is in your project.')
    screen.getByText('\\input{abbreviations}')
    expect(text()).to.equal(MAIN)
    fireEvent.click(
      screen.getByRole('button', { name: 'Put it at the cursor' })
    )
    await waitFor(() =>
      expect(text()).to.equal(
        MAIN.replace('Here', 'Here\n\\input{abbreviations}')
      )
    )
  })

  it('says so when there is nothing', async function () {
    show('\\documentclass{article}\\begin{document}Hello\\end{document}')
    await screen.findByRole('heading', { name: 'No abbreviations found' })
    fireEvent.click(screen.getByRole('tab', { name: 'Symbols' }))
    screen.getByRole('heading', { name: 'No symbols found' })
  })
})

describe('<AbbreviationHelperController/>', function () {
  afterEach(cleanup)
  function Commands() {
    return <p>{[...useCommandRegistry().registry.keys()].join(' ')}</p>
  }
  const show = (options = {}) =>
    renderWithEditorContext(
      <>
        <AbbreviationHelperController />
        <Commands />
      </>,
      options as any
    )

  it('has a command, but not for visitors with a read-only link', async function () {
    resetMeta()
    show()
    await screen.findByText(/abbreviations/)
    cleanup()
    show({ isRestrictedTokenMember: true })
    expect(screen.queryByText(/abbreviations/)).to.equal(null)
  })
})
