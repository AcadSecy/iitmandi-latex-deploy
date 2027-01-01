import { expect } from 'chai'
import sinon from 'sinon'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import i18n from 'i18next'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import WritingGuidePanel from '../../frontend/js/components/writing-guide-panel'

const t = (key: string) => i18n.t(key as never) as string
const DOC =
  '\\documentclass[journal]{IEEEtran}\n\\begin{document}\n' +
  '\\section{Introduction}\nOne.\n\\section{Results}\nTwo.\n\\end{document}\n'

describe('<WritingGuidePanel/>', function () {
  let view: EditorView
  let onClose: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    localStorage.clear()
    onClose = sinon.stub()
    view = new EditorView({
      state: EditorState.create({
        doc: DOC,
        selection: { anchor: DOC.indexOf('Two.') + 4 },
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
  })
  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
    localStorage.clear()
  })

  const show = (editor: EditorView | null = view) =>
    renderWithEditorContext(
      <WritingGuidePanel
        opened={1}
        view={editor}
        path="main.tex"
        onClose={onClose}
      />
    )
  const part = (key: string) =>
    screen.getByRole('button', { name: new RegExp(t(key)) })

  it('opens at the part where the cursor is, for the kind of text', function () {
    show()
    expect(part('writing_guide_results').getAttribute('aria-current')).to.equal(
      'true'
    )
    screen.getByText(t('writing_guide_results_what'))
    screen.getByText(t('writing_guide_results_paper'))
    fireEvent.click(part('writing_guide_introduction'))
    screen.getByText(t('writing_guide_introduction_ask_1'))
  })

  it('goes to the cursor again, and keeps the kind that was chosen', function () {
    show()
    fireEvent.change(screen.getByLabelText(t('writing_guide_kind')), {
      target: { value: 'lab' },
    })
    screen.getByText(t('writing_guide_results_lab'))
    view.dispatch({ selection: { anchor: DOC.indexOf('One.') } })
    fireEvent.click(
      screen.getByRole('button', { name: t('writing_guide_go_here') })
    )
    screen.getByText(t('writing_guide_introduction_lab'))
  })

  it('writes a phrase at the cursor as one change', function () {
    show()
    fireEvent.click(
      screen.getByRole('tab', { name: t('writing_guide_tab_phrases') })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Figure 1 shows …' }))
    expect(view.state.doc.toString()).to.equal(
      DOC.replace('Two.', 'Two. Figure~\\ref{fig:} shows ')
    )
    expect(view.state.sliceDoc(0, view.state.selection.main.head)).to.match(
      /\\ref\{fig:$/
    )
    undo(view)
    expect(view.state.doc.toString()).to.equal(DOC)
  })

  it('searches the phrases', function () {
    show()
    fireEvent.click(
      screen.getByRole('tab', { name: t('writing_guide_tab_phrases') })
    )
    const field = screen.getByRole('searchbox')
    fireEvent.change(field, { target: { value: 'reason is' } })
    screen.getByRole('button', { name: 'A possible reason is that …' })
    expect(screen.queryByRole('button', { name: 'Figure 1 shows …' })).to.equal(
      null
    )
    fireEvent.change(field, { target: { value: 'zebra' } })
    screen.getByText(t('writing_guide_no_phrase'))
  })

  it('offers no phrases without a file to write in', function () {
    show(null)
    fireEvent.click(
      screen.getByRole('tab', { name: t('writing_guide_tab_phrases') })
    )
    screen.getByText(t('writing_guide_phrases_no_file'))
    expect(
      (
        screen.getByRole('button', {
          name: 'In summary, …',
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('closes with Escape, and has the focus when it opens', async function () {
    show()
    const heading = screen.getByRole('heading', {
      name: t('writing_guide_title'),
    })
    await waitFor(() => expect(document.activeElement).to.equal(heading))
    fireEvent.keyDown(heading, { key: 'Escape' })
    expect(onClose).to.have.been.calledOnce
  })
})
