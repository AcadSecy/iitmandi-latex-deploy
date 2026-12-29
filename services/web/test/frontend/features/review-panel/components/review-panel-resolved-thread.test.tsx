import { expect } from 'chai'
import { render, screen, waitFor } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import fetchMock from 'fetch-mock'
import { EditorProviders } from '../../../helpers/editor-providers'
import { CodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { ReviewPanelViewContext } from '@/features/review-panel/context/review-panel-view-context'
import { ThreadsProvider } from '@/features/review-panel/context/threads-context'
import { PermissionsContext } from '@/features/ide-react/context/permissions-context'
import { ReviewPanelResolvedThread } from '@/features/review-panel/components/review-panel-resolved-thread'
import type { Permissions } from '@/features/ide-react/types/permissions'
import type { Change, CommentOperation } from '../../../../../types/change'
import type { ThreadId } from '../../../../../types/review-panel/review-panel'
import type { UserId } from '@ol-types/user'

const threadId = 'thread-1' as ThreadId
const authorId = 'author-id' as UserId
const otherId = 'other-id' as UserId

const basePermissions: Permissions = {
  read: true,
  comment: true,
  resolveOwnComments: false,
  resolveAllComments: false,
  trackedWrite: false,
  write: false,
  admin: false,
  labelVersion: false,
}

describe('<ReviewPanelResolvedThread />', function () {
  let view: EditorView

  beforeEach(function () {
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    view = new EditorView()
    fetchMock.get('glob:*/threads', {
      [threadId]: {
        messages: [
          {
            id: 'msg-1',
            content: 'Please check this line',
            timestamp: new Date('2025-01-01T00:00:00.000Z').toISOString(),
            user: {
              id: authorId,
              first_name: 'Asha',
              email: 'asha@example.com',
            },
          },
        ],
        resolved: true,
        resolved_at: new Date('2025-01-02T00:00:00.000Z').toISOString(),
        resolved_by_user: {
          id: authorId,
          first_name: 'Asha',
          email: 'asha@example.com',
        },
      },
    })
  })

  afterEach(function () {
    view.destroy()
    fetchMock.removeRoutes().clearHistory()
  })

  async function renderThread(
    userId: UserId,
    permissions: Permissions,
    options: { metadata?: Change<CommentOperation>['metadata'] } = {
      metadata: {
        user_id: authorId,
        ts: new Date('2025-01-01T00:00:00.000Z'),
      },
    }
  ) {
    const currentDocument = {
      doc_id: 'doc-1',
      isHistoryOT: () => false,
      getSnapshot: () => 'hello',
      ranges: { comments: [], changes: [], removeCommentId() {} },
      submitOp() {},
      trigger() {},
      hasBufferedOps: () => false,
      on() {},
      off() {},
    }
    const comment: Change<CommentOperation> = {
      id: threadId,
      op: { p: 0, c: 'hello', t: threadId },
      ...(options.metadata !== undefined ? { metadata: options.metadata } : {}),
    }

    render(
      <EditorProviders
        user={{ id: userId, email: 'user@example.com' }}
        scope={{
          editor: { sharejs_doc: currentDocument, open_doc_name: 'main.tex' },
        }}
      >
        <CodeMirrorViewContext.Provider value={view}>
          <ReviewPanelViewContext.Provider value="cur_file">
            <ThreadsProvider>
              <PermissionsContext.Provider value={permissions}>
                <ReviewPanelResolvedThread
                  id={threadId}
                  comment={comment}
                  docId="doc-1"
                  docName="main.tex"
                />
              </PermissionsContext.Provider>
            </ThreadsProvider>
          </ReviewPanelViewContext.Provider>
        </CodeMirrorViewContext.Provider>
      </EditorProviders>
    )

    await waitFor(
      () => expect(screen.getByText('Please check this line')).to.exist
    )
  }

  it('hides Re-open from a viewer', async function () {
    await renderThread(otherId, basePermissions)
    expect(screen.queryByRole('button', { name: 'Re-open' })).to.be.null
  })

  it("hides Re-open from a reviewer on someone else's resolved thread", async function () {
    await renderThread(otherId, {
      ...basePermissions,
      resolveOwnComments: true,
      trackedWrite: true,
      labelVersion: true,
    })
    expect(screen.queryByRole('button', { name: 'Re-open' })).to.be.null
  })

  it('shows Re-open to a reviewer on their own resolved thread', async function () {
    await renderThread(authorId, {
      ...basePermissions,
      resolveOwnComments: true,
      trackedWrite: true,
      labelVersion: true,
    })
    expect(screen.getByRole('button', { name: 'Re-open' })).to.exist
  })

  it('shows Re-open and Delete to a reviewer on their own resolved thread without comment metadata', async function () {
    await renderThread(
      authorId,
      {
        ...basePermissions,
        resolveOwnComments: true,
        trackedWrite: true,
        labelVersion: true,
      },
      {}
    )
    expect(screen.getByRole('button', { name: 'Re-open' })).to.exist
    expect(screen.getByRole('button', { name: 'Delete' })).to.exist
  })

  it('shows Re-open and Delete to a reviewer on their own resolved thread when comment metadata has null user_id', async function () {
    await renderThread(
      authorId,
      {
        ...basePermissions,
        resolveOwnComments: true,
        trackedWrite: true,
        labelVersion: true,
      },
      {
        metadata: {
          user_id: null as unknown as UserId,
          ts: new Date('2025-01-01T00:00:00.000Z'),
        },
      }
    )
    expect(screen.getByRole('button', { name: 'Re-open' })).to.exist
    expect(screen.getByRole('button', { name: 'Delete' })).to.exist
  })

  it('goes by the first message, as the server does, when its author has no account any more', async function () {
    fetchMock.removeRoutes()
    fetchMock.get('glob:*/threads', {
      [threadId]: {
        messages: [
          {
            id: 'msg-1',
            content: 'Please check this line',
            timestamp: new Date('2025-01-01T00:00:00.000Z').toISOString(),
            user_id: otherId,
          },
        ],
        resolved: true,
        resolved_at: new Date('2025-01-02T00:00:00.000Z').toISOString(),
        resolved_by_user_id: otherId,
      },
    })
    await renderThread(authorId, {
      ...basePermissions,
      resolveOwnComments: true,
    })
    expect(screen.queryByRole('button', { name: /re-open/i })).to.be.null
    expect(screen.queryByRole('button', { name: /delete/i })).to.be.null
  })

  it('shows Re-open to an editor on any resolved thread', async function () {
    await renderThread(otherId, {
      ...basePermissions,
      resolveOwnComments: true,
      resolveAllComments: true,
      trackedWrite: true,
      write: true,
      labelVersion: true,
    })
    expect(screen.getByRole('button', { name: 'Re-open' })).to.exist
  })
})
