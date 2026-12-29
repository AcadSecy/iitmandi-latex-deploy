import { expect } from 'chai'
import { render, screen, waitFor } from '@testing-library/react'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import fetchMock from 'fetch-mock'
import { EditorProviders } from '../../../helpers/editor-providers'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
  useCodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { ReviewPanelViewContext } from '@/features/review-panel/context/review-panel-view-context'
import { ThreadsProvider } from '@/features/review-panel/context/threads-context'
import {
  RangesActionsContext,
  RangesContext,
  type Ranges,
} from '@/features/review-panel/context/ranges-context'
import { ChangesUsersContext } from '@/shared/context/changes-users-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import {
  addCommentRangesField,
  buildAddNewCommentRangeEffect,
} from '@/features/source-editor/extensions/add-comment'
import type { ThreadId } from '../../../../../types/review-panel/review-panel'
import type { UserId } from '@ol-types/user'

// use-more-comments re-imports useCodeMirrorViewContext via codemirror-editor,
// whose dependency graph pulls in HunspellManager (native ESM worker import).
const codemirrorEditorPath =
  require.resolve('@/features/source-editor/components/codemirror-editor')
const originalCodemirrorEditor = require.cache[codemirrorEditorPath]
require.cache[codemirrorEditorPath] = {
  id: codemirrorEditorPath,
  filename: codemirrorEditorPath,
  loaded: true,
  exports: { useCodeMirrorViewContext },
} as NodeModule
const ReviewPanelCurrentFile =
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@/features/review-panel/components/review-panel-current-file')
    .default as typeof import('@/features/review-panel/components/review-panel-current-file').default
if (originalCodemirrorEditor) {
  require.cache[codemirrorEditorPath] = originalCodemirrorEditor
} else {
  delete require.cache[codemirrorEditorPath]
}

const userId = 'user-1' as UserId
const threadId = 'thread-1' as ThreadId

describe('<ReviewPanelCurrentFile />', function () {
  let view: EditorView

  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    fetchMock.get('glob:*/threads', {
      [threadId]: {
        messages: [
          {
            id: 'msg-1',
            content: 'Line 1 comment',
            timestamp: new Date('2025-01-01T00:00:00.000Z').toISOString(),
            user: { id: userId, first_name: 'Asha', email: 'asha@example.com' },
          },
        ],
      },
    })
  })

  afterEach(function () {
    view?.destroy()
    fetchMock.removeRoutes().clearHistory()
  })

  it('renders a change, comment, and new comment draft at line 1 when top offset is 0', async function () {
    const baseState = EditorState.create({
      doc: 'First line text\nSecond line',
      selection: { anchor: 0, head: 5 },
      extensions: [addCommentRangesField],
    })
    const state = baseState.update({
      effects: buildAddNewCommentRangeEffect(baseState.selection.main),
    }).state

    view = new EditorView({ state })
    // Match Visual mode (.cm-content padding-top: 0) where line 1 sits at top 0.
    view.contentDOM.getBoundingClientRect = () =>
      ({ top: 100, bottom: 300, left: 0, right: 400 }) as DOMRect
    view.coordsAtPos = () => ({ top: 100, bottom: 116, left: 0, right: 0 })
    view.requestMeasure = <T,>(spec?: {
      read(v: EditorView): T
      write?(m: T, v: EditorView): void
    }) => {
      if (!spec) {
        return
      }
      const measured = spec.read(view)
      spec.write?.(measured, view)
    }

    const ranges: Ranges = {
      docId: 'doc-1',
      changes: [
        {
          id: 'change-1',
          op: { p: 0, i: 'First' },
          metadata: {
            user_id: userId,
            ts: new Date('2025-01-01T00:00:00.000Z'),
          },
        },
      ],
      comments: [
        {
          id: 'comment-1',
          op: { p: 0, c: 'First', t: threadId },
          metadata: {
            user_id: userId,
            ts: new Date('2025-01-01T00:00:00.000Z'),
          },
        },
      ],
    }

    const currentDocument = {
      doc_id: 'doc-1',
      isHistoryOT: () => false,
      getSnapshot: () => 'First line text\nSecond line',
      ranges: { comments: ranges.comments, changes: ranges.changes },
      submitOp() {},
      trigger() {},
      hasBufferedOps: () => false,
      on() {},
      off() {},
    }

    const changesUsers = new Map([
      [userId, { id: userId, first_name: 'Asha', email: 'asha@example.com' }],
    ])

    render(
      <EditorProviders
        user={{ id: userId, email: 'asha@example.com' }}
        scope={{
          editor: { sharejs_doc: currentDocument, open_doc_name: 'main.tex' },
        }}
      >
        <CodeMirrorViewContext.Provider value={view}>
          <CodeMirrorStateContext.Provider value={state}>
            <ReviewPanelViewContext.Provider value="cur_file">
              <ChangesUsersContext.Provider value={changesUsers}>
                <PermissionsContext.Provider
                  value={{
                    read: true,
                    comment: true,
                    resolveOwnComments: true,
                    resolveAllComments: true,
                    trackedWrite: true,
                    write: true,
                    admin: false,
                    labelVersion: true,
                  }}
                >
                  <ThreadsProvider>
                    <RangesActionsContext.Provider
                      value={{
                        acceptChanges: async () => {},
                        rejectChanges: async () => {},
                      }}
                    >
                      <RangesContext.Provider value={ranges}>
                        <ReviewPanelCurrentFile />
                      </RangesContext.Provider>
                    </RangesActionsContext.Provider>
                  </ThreadsProvider>
                </PermissionsContext.Provider>
              </ChangesUsersContext.Provider>
            </ReviewPanelViewContext.Provider>
          </CodeMirrorStateContext.Provider>
        </CodeMirrorViewContext.Provider>
      </EditorProviders>
    )

    await waitFor(() => {
      expect(screen.getByText('First')).to.exist
      expect(screen.getByText('Line 1 comment')).to.exist
      expect(screen.getByRole('button', { name: 'Cancel' })).to.exist
    })
  })
})
