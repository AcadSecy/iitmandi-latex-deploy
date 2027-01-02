import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { history, undo } from '@codemirror/commands'
import { EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { LaTeXLanguage } from '@/features/source-editor/languages/latex/latex-language'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { DocId } from '@ol-types/project-settings'
import { PROJECT_ID } from '../../../../test/frontend/helpers/editor-providers'
import { renderWithEditorContext } from '../../../../test/frontend/helpers/render-with-context'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import IITMandiLogoController, {
  INSERT_LOGO_EVENT,
} from '../../frontend/js/components/iitmandi-logo-controller'

describe('inserting the logo', function () {
  const text =
    '\\documentclass{article}\n\\begin{document}\nHere\n\\end{document}\n'
  let view: EditorView

  function state(doc: string) {
    return EditorState.create({
      doc,
      selection: { anchor: doc.indexOf('Here') + 4 },
      extensions: [LaTeXLanguage, history()],
    })
  }

  function Editor() {
    const { setCurrentDocumentId } = useEditorOpenDocContext()
    useEffect(() => {
      setCurrentDocumentId('first' as DocId)
    }, [setCurrentDocumentId])
    return (
      <CodeMirrorViewContext.Provider value={view}>
        <CodeMirrorStateContext.Provider value={view.state}>
          <IITMandiLogoController />
          <button
            onClick={() => {
              view.setState(state(text))
              setCurrentDocumentId('second' as DocId)
            }}
          >
            Open another file
          </button>
        </CodeMirrorStateContext.Provider>
      </CodeMirrorViewContext.Provider>
    )
  }

  beforeEach(function () {
    resetMeta()
    view = new EditorView({ state: state(text), parent: document.body })
  })

  afterEach(function () {
    cleanup()
    view.destroy()
    fetchMock.removeRoutes().clearHistory()
  })

  for (const switchFile of [false, true]) {
    it(
      switchFile
        ? 'does not insert into a different file opened during the upload'
        : 'uses the current text and undoes only the logo after an edit during the upload',
      async function () {
        const response = Promise.withResolvers<{ fileName: string }>()
        const url = `/project/${PROJECT_ID}/iitmandi-logo`
        fetchMock.post(url, () => response.promise)
        renderWithEditorContext(<Editor />, {
          userSettings: { compileOnOpen: false },
        })
        window.dispatchEvent(new Event(INSERT_LOGO_EVENT))
        expect(fetchMock.callHistory.called(url)).to.equal(true)

        if (switchFile) {
          fireEvent.click(
            screen.getByRole('button', { name: 'Open another file' })
          )
        } else {
          view.dispatch({
            changes: { from: 0, insert: '% Added while uploading\n' },
            annotations: [
              Transaction.remote.of(true),
              Transaction.addToHistory.of(false),
            ],
          })
        }
        const before = view.state.doc.toString()
        await act(async () => {
          response.resolve({ fileName: 'logo.jpg' })
        })

        if (!switchFile) {
          expect(view.state.doc.toString()).to.include('logo.jpg')
          expect(undo(view)).to.equal(true)
        }
        expect(view.state.doc.toString()).to.equal(before)
        expect(undo(view)).to.equal(false)
      }
    )
  }
})
