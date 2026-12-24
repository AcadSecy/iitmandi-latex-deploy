import { expect } from 'chai'
import { renderHook, waitFor } from '@testing-library/react'
import type { FC, PropsWithChildren } from 'react'
import { EditorView } from '@codemirror/view'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import { EditorProviders } from '../../../helpers/editor-providers'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { ReviewPanelViewContext } from '@/features/review-panel/context/review-panel-view-context'
import {
  ThreadsProvider,
  useThreadsActionsContext,
} from '@/features/review-panel/context/threads-context'

describe('ThreadsProvider', function () {
  let view: EditorView

  beforeEach(function () {
    view = new EditorView()
    fetchMock.get('glob:*/threads', {})
    fetchMock.post('glob:*/thread/*/messages', 204, { name: 'comment' })
  })

  afterEach(function () {
    view.destroy()
    fetchMock.removeRoutes().clearHistory()
  })

  async function addCommentTo(numberOfComments: number) {
    const currentDocument = {
      doc_id: 'doc-id',
      isHistoryOT: () => false,
      getSnapshot: () => 'Some words',
      ranges: { comments: Array(numberOfComments).fill({}), changes: [] },
      submitOp: sinon.stub(),
      trigger: sinon.stub(),
      hasBufferedOps: () => false,
      on() {},
      off() {},
    }
    const wrapper: FC<PropsWithChildren> = ({ children }) => (
      <EditorProviders
        scope={{
          editor: { sharejs_doc: currentDocument, open_doc_name: 'main.tex' },
        }}
      >
        <CodeMirrorViewContext.Provider value={view}>
          <ReviewPanelViewContext.Provider value="cur_file">
            <ThreadsProvider>{children}</ThreadsProvider>
          </ReviewPanelViewContext.Provider>
        </CodeMirrorViewContext.Provider>
      </EditorProviders>
    )
    const { result } = renderHook(() => useThreadsActionsContext(), { wrapper })
    await waitFor(() => expect(result.current).to.exist)
    const error = await result.current
      .addComment(() => ({ pos: 0, text: 'Some' }), 'A comment')
      .then(() => null)
      .catch(error => error)
    return { currentDocument, error }
  }

  it('adds the last comment that a file can hold', async function () {
    const { currentDocument, error } = await addCommentTo(499)
    expect(error).to.equal(null)
    expect(currentDocument.submitOp).to.have.been.calledOnce
    expect(currentDocument.trigger).not.to.have.been.called
  })

  it('tells the user and sends nothing when the file is full', async function () {
    const { currentDocument, error } = await addCommentTo(500)
    expect(error).to.be.an('error')
    expect(currentDocument.submitOp).not.to.have.been.called
    expect(fetchMock.callHistory.called('comment')).to.be.false
    expect(currentDocument.trigger).to.have.been.calledOnceWith(
      'error',
      'too many comments or tracked changes'
    )
  })
})
