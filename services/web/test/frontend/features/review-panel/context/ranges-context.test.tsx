import { expect } from 'chai'
import { cleanup, renderHook, waitFor, act } from '@testing-library/react'
import type { FC, PropsWithChildren } from 'react'
import { EditorView } from '@codemirror/view'
import { EditorProviders } from '../../../helpers/editor-providers'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { ReviewPanelViewContext } from '@/features/review-panel/context/review-panel-view-context'
import {
  RangesProvider,
  useRangesContext,
} from '@/features/review-panel/context/ranges-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'

function makeShareDoc(docId: string, text: string) {
  const listeners = new Map<string, () => void>()
  const doc: any = {
    doc_id: docId,
    isHistoryOT: () => false,
    hasBufferedOps: () => false,
    on(event: string, fn: () => void) {
      listeners.set(event, fn)
    },
    off(event: string) {
      listeners.delete(event)
    },
    emit(event: string) {
      listeners.get(event)?.()
    },
    ranges: {
      changes: [{ id: `change-${docId}`, op: { p: 0, i: text }, metadata: {} }],
      comments: [],
      getDirtyState: () => ({
        change: { added: {}, moved: {}, removed: {} },
        comment: { added: {}, moved: {}, removed: {} },
      }),
      resetDirtyState() {},
      removeChangeIds() {},
    },
  }
  return doc
}

describe('RangesProvider doc switching', function () {
  let view: EditorView | undefined

  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
  })

  afterEach(function () {
    cleanup()
    view?.destroy()
    view = undefined
  })

  it('does not overwrite the new document ranges with a pending throttled update from the previous document', async function () {
    const doc1 = makeShareDoc('doc-1', 'old')
    const doc2 = makeShareDoc('doc-2', 'new')
    view = new EditorView()

    const wrapper: FC<PropsWithChildren> = ({ children }) => (
      <EditorProviders
        scope={{
          editor: { sharejs_doc: doc1, open_doc_name: 'chapter1.tex' },
        }}
      >
        <CodeMirrorViewContext.Provider value={view!}>
          <ReviewPanelViewContext.Provider value="cur_file">
            <RangesProvider>{children}</RangesProvider>
          </ReviewPanelViewContext.Provider>
        </CodeMirrorViewContext.Provider>
      </EditorProviders>
    )

    const { result } = renderHook(
      () => ({
        ranges: useRangesContext(),
        openDoc: useEditorOpenDocContext(),
      }),
      { wrapper }
    )

    await waitFor(() => expect(result.current.ranges?.docId).to.equal('doc-1'))

    // Use the live document instance created by EditorProviders so our emit
    // triggers the listener registered by RangesProvider.
    const liveDoc1 = result.current.openDoc.currentDocument!
    act(() => {
      // First emit fires immediately (leading); second queues trailing (500ms).
      liveDoc1.emit('ranges:dirty.cm6')
      liveDoc1.emit('ranges:dirty.cm6')
    })

    // Switch to doc-2 before the 500ms trailing throttled update runs.
    act(() => {
      result.current.openDoc.setCurrentDocument(doc2)
    })

    await waitFor(() => expect(result.current.ranges?.docId).to.equal('doc-2'))

    // Wait past the 500ms throttle window + setTimeout(0).
    await new Promise(resolve => setTimeout(resolve, 600))

    expect(result.current.ranges?.docId).to.equal('doc-2')
  })

  it('does not overwrite the new history-ot document ranges with a pending throttled update from the previous document', async function () {
    const makeHistoryOTDoc = (docId: string) => {
      const listeners = new Map<string, () => void>()
      return {
        doc_id: docId,
        isHistoryOT: () => true,
        hasBufferedOps: () => false,
        on(event: string, fn: () => void) {
          listeners.set(event, fn)
        },
        off(event: string) {
          listeners.delete(event)
        },
        emit(event: string) {
          listeners.get(event)?.()
        },
        historyOTShareDoc: {
          snapshot: {
            getComments: () => [],
            getTrackedChanges: () => Object.assign([], { asSorted: () => [] }),
            getContent: () => '',
          },
        },
      }
    }

    const doc1 = makeHistoryOTDoc('ot-doc-1')
    const doc2 = makeHistoryOTDoc('ot-doc-2')
    view = new EditorView()

    const wrapper: FC<PropsWithChildren> = ({ children }) => (
      <EditorProviders
        scope={{
          editor: { sharejs_doc: doc1, open_doc_name: 'chapter1.tex' },
        }}
      >
        <CodeMirrorViewContext.Provider value={view!}>
          <ReviewPanelViewContext.Provider value="cur_file">
            <RangesProvider>{children}</RangesProvider>
          </ReviewPanelViewContext.Provider>
        </CodeMirrorViewContext.Provider>
      </EditorProviders>
    )

    const { result } = renderHook(
      () => ({
        ranges: useRangesContext(),
        openDoc: useEditorOpenDocContext(),
      }),
      { wrapper }
    )

    await waitFor(() =>
      expect(result.current.ranges?.docId).to.equal('ot-doc-1')
    )

    const liveDoc1 = result.current.openDoc.currentDocument!
    act(() => {
      liveDoc1.emit('ranges:dirty.ot')
      liveDoc1.emit('ranges:dirty.ot')
    })

    act(() => {
      result.current.openDoc.setCurrentDocument(doc2 as any)
    })

    await waitFor(() =>
      expect(result.current.ranges?.docId).to.equal('ot-doc-2')
    )

    await new Promise(resolve => setTimeout(resolve, 600))

    expect(result.current.ranges?.docId).to.equal('ot-doc-2')
  })
})
