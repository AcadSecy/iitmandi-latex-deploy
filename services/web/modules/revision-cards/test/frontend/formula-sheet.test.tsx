import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { readProject } from '../../frontend/js/cards'
import FormulaSheet from '../../frontend/js/components/formula-sheet'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

const notesOf = (body: string) =>
  readProject(
    new Map([
      [
        'main.tex',
        `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}`,
      ],
    ]),
    'main.tex'
  )

describe('formula sheet: the dialog', function () {
  let writeText: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
  })
  afterEach(function () {
    cleanup()
    document.body.replaceChildren()
    sinon.restore()
    Reflect.deleteProperty(navigator, 'clipboard')
  })

  function renderSheet(
    body = '\\section{One}\\[a=1\\]\\[b=2\\]\\section{Two}\\[c=3\\]',
    onAdd?: (code: string) => Promise<string>
  ) {
    const footer = document.createElement('div')
    document.body.append(footer)
    const onShowInNotes = sinon.stub()
    render(
      <FormulaSheet
        notes={notesOf(body)}
        title="Notes"
        footer={footer}
        onAdd={onAdd}
        onShowInNotes={onShowInNotes}
      />
    )
    const click = (key: string) =>
      fireEvent.click(screen.getByRole('button', { name: t(key) }))
    const copied = () => {
      click('formula_sheet_copy')
      return writeText.lastCall.args[0] as string
    }
    return { onShowInNotes, click, copied }
  }

  it('copies the chosen formulas with the chosen look', async function () {
    const { copied, click } = renderSheet()
    expect(copied()).to.include('\\begin{multicols}{2}')
    fireEvent.click(screen.getByRole('checkbox', { name: 'One' }))
    fireEvent.change(screen.getByLabelText(t('formula_sheet_columns')), {
      target: { value: '3' },
    })
    fireEvent.change(screen.getByLabelText(t('formula_sheet_font_size')), {
      target: { value: '9' },
    })
    screen.getByText(t('formula_sheet_chosen', { chosen: 1, count: 3 }))
    await screen.findByText(t('copied'))
    click('copied')
    const code = writeText.lastCall.args[0] as string
    expect(code).to.include('\\begin{multicols}{3}').and.to.include('\\small')
    expect(code).to.include('{c=3}').and.not.to.include('{a=1}')
  })

  it('has nothing to copy when nothing is chosen', function () {
    const { click } = renderSheet()
    click('revision_cards_no_section')
    for (const key of ['formula_sheet_copy', 'formula_sheet_download']) {
      expect(
        (screen.getByRole('button', { name: t(key) }) as HTMLButtonElement)
          .disabled
      ).to.equal(true)
    }
  })

  it('adds the sheet to the project for people who may edit it', async function () {
    renderSheet()
    expect(screen.queryByRole('button', { name: t('formula_sheet_add') })).to.be
      .null
    cleanup()

    const onAdd = sinon.stub().rejects(new Error('offline'))
    const { click, onShowInNotes } = renderSheet('\\[a=1\\]', onAdd)
    click('formula_sheet_add')
    await screen.findByText(t('formula_sheet_failed'))
    onAdd.resolves('formula-sheet.tex')
    click('formula_sheet_add')
    await screen.findByText(
      t('formula_sheet_added', { name: 'formula-sheet.tex' }),
      { exact: false }
    )
    expect(onAdd.lastCall.args[0]).to.include('\\sheetformula{a=1}')
    click('formula_sheet_open')
    expect(onShowInNotes).to.have.been.calledOnceWith('formula-sheet.tex')
  })

  it('opens the place of a formula', function () {
    const { onShowInNotes } = renderSheet()
    fireEvent.click(
      screen.getAllByRole('button', {
        name: t('revision_cards_show_in_notes'),
      })[2]
    )
    expect(onShowInNotes).to.have.been.calledOnceWith('main.tex', 3)
  })

  it('explains itself when there are no formulas', function () {
    renderSheet('only text')
    screen.getByText(t('formula_sheet_none'))
  })
})
