import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { DetachCompileContext } from '@/shared/context/detach-compile-context'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import PageSetupModal from '../../../page-setup/frontend/js/components/page-setup-modal'
import PrintSetupController from '../../../print-setup/frontend/js/components/print-setup-controller'

const DOC =
  '\\documentclass{report} % course\n\\begin{document}\nHi\n\\end{document}\n'

describe('setup undo', function () {
  let view: EditorView
  let showPrintSetup: () => void

  function PrintSetup() {
    const { registry } = useCommandRegistry()
    showPrintSetup = () =>
      (registry.get('print-setup')!.handler as () => void)()
    return <PrintSetupController />
  }

  beforeEach(function () {
    resetMeta()
    sinon.stub(ProjectSnapshot.prototype, 'refresh').resolves()
    view = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [history(), LaTeXLanguage],
      }),
      parent: document.body,
    })
  })

  afterEach(function () {
    cleanup()
    view.destroy()
    sinon.restore()
  })

  for (const tool of ['Page setup', 'Print setup']) {
    it(`undoes ${tool} and leaves a collaborator's comment where it was typed`, async function () {
      const startCompile = sinon.stub()
      renderWithEditorContext(
        <CodeMirrorViewContext.Provider value={view}>
          <CodeMirrorStateContext.Provider value={view.state}>
            <DetachCompileContext.Provider value={{ startCompile } as any}>
              {tool === 'Page setup' ? (
                <PageSetupModal onHide={() => {}} />
              ) : (
                <PrintSetup />
              )}
            </DetachCompileContext.Provider>
          </CodeMirrorStateContext.Provider>
        </CodeMirrorViewContext.Provider>,
        { userSettings: { compileOnOpen: false } }
      )
      if (tool === 'Page setup') {
        fireEvent.change(screen.getByLabelText('Font size'), {
          target: { value: '12pt' },
        })
        fireEvent.click(
          screen.getByRole('button', { name: 'Apply and recompile' })
        )
        expect(view.state.doc.toString()).to.include('\\documentclass[12pt]')
      } else {
        act(showPrintSetup)
        fireEvent.click(await screen.findByRole('radio', { name: /Two sides/ }))
        fireEvent.click(
          screen.getByRole('button', { name: 'Change and recompile' })
        )
        expect(view.state.doc.toString()).to.include('\\documentclass[twoside]')
      }
      sinon.assert.calledOnce(startCompile)

      const from = view.state.doc.toString().indexOf('course') + 'course'.length
      view.dispatch({
        changes: { from, insert: ' notes' },
        annotations: [
          Transaction.remote.of(true),
          Transaction.addToHistory.of(false),
        ],
      })

      expect(undo(view)).to.equal(true)
      expect(view.state.doc.toString()).to.equal(
        DOC.replace('course', 'course notes')
      )
      expect(undo(view)).to.equal(false)
    })
  }
})
